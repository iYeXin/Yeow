package yeow.neoforge.common;

import com.google.gson.JsonObject;
import yeow.AdminCommand;
import yeow.PluginEntity;
import yeow.RuntimeCore;
import yeow.channel.SyncCallbackHelper;
import yeow.profile.instrumentation.CommandMetric;
import yeow.profile.instrumentation.ProfileSink;

import java.io.File;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.logging.Logger;

/**
 * 命令桥（**平台中立**）：协议解析 + 注册表 + 权限判定 + 载荷构造 + 补全等待 + 管理命令。
 *
 * <p>协议与 Paper 完全一致（`yeow-api` 的 `registerCommand`）：
 * <ul>
 *   <li>`command.register {pluginName, commandName, callbackId, completerCbId?, permission?, description?, aliases?}`</li>
 *   <li>执行 → 投递 `{sender:{name,uuid,isPlayer}, args, label}` 给 callbackId</li>
 *   <li>补全 → 投递 `{sender, args, _reqId}` 给 completerCbId；插件回
 *       `command.tabComplete {callbackId:_reqId, completions:[...]}`</li>
 *   <li>`command.unregisterAll {pluginName}` / `command.dispatch {command}`</li>
 * </ul>
 *
 * <p>版本层只需实现 {@link CommandAdapter}（Brigadier 注册/摘除/派发/同步 + sender 映射）。
 */
public final class CommandBridge implements CommandExecutor {
    private static final Logger LOG = Logging.logger();

    private final Function<String, PluginEntity> plugins;
    private final SchedulerCore scheduler;
    private final PermissionModel permissions;
    private final ServerAccess server;
    private final CommandAdapter adapter;
    private final AdminCommand admin;

    /** 插件 → 它注册的命令名（注销时只摘自己那份）。 */
    private final Map<String, Set<String>> pluginCommands = new ConcurrentHashMap<>();
    /** 主命令名 → spec（补全回调按主名索引）。 */
    private final Map<String, CommandSpec> specs = new ConcurrentHashMap<>();
    private final AtomicLong tabReqSeq = new AtomicLong();

    private volatile ProfileSink sink;
    private volatile long tabTimeoutMs = 1000;

    public CommandBridge(RuntimeCore core, File dataFolder, Runnable syncCommands,
                         Function<String, PluginEntity> plugins, SchedulerCore scheduler,
                         PermissionModel permissions, ServerAccess server, CommandAdapter adapter) {
        this.plugins = plugins;
        this.scheduler = scheduler;
        this.permissions = permissions;
        this.server = server;
        this.adapter = adapter;
        this.admin = new AdminCommand(core, dataFolder, syncCommands);
    }

    public void setSink(ProfileSink s) { this.sink = s; }

    public void setTimeoutMs(long ms) { this.tabTimeoutMs = Math.max(100, ms); }

    /** 注册 `/yeow`（逻辑在 core 的 AdminCommand；三个平台共用）。 */
    public void registerAdmin() {
        adapter.registerAdmin(new CommandAdapter.AdminExecutor() {
            @Override public void run(Map<String, Object> sender, String[] args, Consumer<String> out) {
                adminExecute(sender, args, out);
            }
            @Override public List<String> complete(Map<String, Object> sender, String[] args) {
                return admin.complete(senderOf(sender), args);
            }
        });
    }

    private AdminCommand.Sender senderOf(Map<String, Object> sender) {
        return new AdminCommand.Sender() {
            @Override public boolean hasPermission(String node) {
                return isConsole(sender) || server.isOp(uuid(sender));
            }
            @Override public void sendMessage(String msg) { /* 补全阶段不需要输出 */ }
        };
    }

    /** 管理命令执行：把 sender Map + 输出适配成 {@link AdminCommand.Sender}。 */
    void adminExecute(Map<String, Object> sender, String[] args, Consumer<String> out) {
        admin.execute(new AdminCommand.Sender() {
            @Override public boolean hasPermission(String node) {
                return isConsole(sender) || server.isOp(uuid(sender));
            }
            @Override public void sendMessage(String msg) { out.accept(msg == null ? "" : msg); }
        }, args);
    }

    // ── 协议：command.register ─────────────────────────────────────

    public Object register(JsonObject p) {
        var pluginName = p.get("pluginName").getAsString();
        var name = p.get("commandName").getAsString();
        var cbId = p.has("callbackId") ? p.get("callbackId").getAsString() : null;
        var compCbId = p.has("completerCbId") && !p.get("completerCbId").isJsonNull()
            ? p.get("completerCbId").getAsString() : null;

        String perm = null;
        String permDefault = "op";
        if (p.has("permission") && !p.get("permission").isJsonNull()) {
            if (p.get("permission").isJsonObject()) {
                var po = p.getAsJsonObject("permission");
                perm = po.has("node") ? po.get("node").getAsString() : null;
                permDefault = po.has("default") && !po.get("default").isJsonNull() ? po.get("default").getAsString() : "op";
            } else {
                perm = p.get("permission").getAsString();
            }
        }
        // 命令声明的权限节点进注册表 —— hasPermission / 命令执行的默认策略都来自这里
        if (perm != null && !perm.isEmpty()) permissions.register(perm, permDefault);

        var aliases = new ArrayList<String>();
        if (p.has("aliases") && p.get("aliases").isJsonArray()) {
            for (var a : p.getAsJsonArray("aliases")) aliases.add(a.getAsString());
        }
        var spec = new CommandSpec(pluginName, name, List.copyOf(aliases), perm, cbId, compCbId,
            p.has("description") ? p.get("description").getAsString() : "");

        if (!adapter.register(spec, this)) return false;
        specs.put(name, spec);
        pluginCommands.computeIfAbsent(pluginName, k -> ConcurrentHashMap.newKeySet()).addAll(spec.names());
        adapter.sync();
        return true;
    }

    /** 协议 `command.unregisterAll {pluginName}`。 */
    public Object unregisterAll(String pluginName) {
        var owned = pluginCommands.remove(pluginName);
        if (owned != null) {
            for (var n : owned) specs.remove(n);
            adapter.unregisterAll(pluginName);
        }
        adapter.sync();
        return true;
    }

    /** 协议 `command.dispatch {command}`。 */
    public Object dispatch(JsonObject p) {
        return adapter.dispatch(p.get("command").getAsString());
    }

    /** 协议 `command.tabComplete {callbackId, completions}`：完成一次补全等待。 */
    public Object tabComplete(JsonObject p) {
        var id = p.get("callbackId").getAsString();
        var list = new ArrayList<String>();
        if (p.has("completions") && p.get("completions").isJsonArray()) {
            for (var e : p.getAsJsonArray("completions")) list.add(e.getAsString());
        }
        SyncCallbackHelper.complete(id, list);
        return true;
    }

    // ── CommandExecutor（版本层 Brigadier 回调）──────────────────────

    @Override
    public int execute(CommandSpec spec, Map<String, Object> sender, String[] args, String label) {
        if (spec.permission() != null && !spec.permission().isEmpty()) {
            var target = isConsole(sender) ? "CONSOLE" : String.valueOf(sender.get("uuid"));
            var answer = permissions.check(target, spec.permission());
            if (answer == null) answer = permissions.defaultAllows(spec.permission(), target);
            if (!answer) return 0;
        }
        var pt = plugins.apply(spec.plugin());
        if (pt == null) return 0;
        if (spec.callbackId() != null && !spec.callbackId().isEmpty()) {
            var payload = new LinkedHashMap<String, Object>();
            payload.put("sender", sender);
            payload.put("args", List.of(args));
            payload.put("label", label);
            try { pt.postMessage(SyncCallbackHelper.cbMessageObject(spec.callbackId(), payload)); }
            catch (Exception e) { LOG.warning("command dispatch failed: " + e.getMessage()); }
        }
        return 1;
    }

    @Override
    public List<String> complete(CommandSpec spec, Map<String, Object> sender, String[] args) {
        if (spec.completerCbId() == null || spec.completerCbId().isEmpty()) return List.of();
        var pt = plugins.apply(spec.plugin());
        if (pt == null) return List.of();
        var reqId = "tab:" + spec.plugin() + "#" + tabReqSeq.incrementAndGet();
        var pend = SyncCallbackHelper.register(reqId);
        long t0 = System.nanoTime();
        try {
            var payload = new LinkedHashMap<String, Object>();
            payload.put("sender", sender);
            payload.put("args", List.of(args));
            payload.put("_reqId", reqId);
            pt.postMessage(SyncCallbackHelper.cbMessageObject(spec.completerCbId(), payload));
            long deadline = t0 + tabTimeoutMs * 1_000_000L;
            while (System.nanoTime() < deadline && !pend.isDone()) {
                // 补全在服务端线程执行；完成帧经 task 通道回来，必须就地排空
                scheduler.drainDuringWait();
                Thread.onSpinWait();
            }
            var ps = sink;
            if (ps != null) ps.onCommand(new CommandMetric(spec.plugin(), "tab", System.nanoTime() - t0, !pend.isDone()));
            if (pend.getResult() instanceof List<?> list) {
                var out = new ArrayList<String>(list.size());
                for (var s : list) out.add(String.valueOf(s));
                return out;
            }
        } catch (Exception e) {
            LOG.warning("tab complete failed: " + e.getMessage());
        } finally {
            SyncCallbackHelper.remove(reqId);
        }
        return List.of();
    }

    // ── 辅助 ──────────────────────────────────────────────────────

    private static boolean isConsole(Map<String, Object> sender) {
        return sender == null || !Boolean.TRUE.equals(sender.get("isPlayer"));
    }

    private static java.util.UUID uuid(Map<String, Object> sender) {
        try { return java.util.UUID.fromString(String.valueOf(sender.get("uuid"))); }
        catch (Exception e) { return new java.util.UUID(0, 0); }
    }
}
