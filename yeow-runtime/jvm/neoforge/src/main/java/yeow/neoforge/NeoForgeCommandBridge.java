package yeow.neoforge;

import com.google.gson.JsonObject;
import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.brigadier.context.CommandContext;
import com.mojang.brigadier.suggestion.Suggestions;
import com.mojang.brigadier.suggestion.SuggestionsBuilder;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import yeow.AdminCommand;
import yeow.channel.SyncCallbackHelper;
import yeow.profile.instrumentation.CommandMetric;
import yeow.profile.instrumentation.ProfileSink;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * NeoForge 命令桥：`/yeow` 管理命令 + **插件命令注册/执行/Tab 补全**（协议与 Paper 完全一致）。
 *
 * <p>协议（`yeow-api` 的 `registerCommand`）：
 * <ul>
 *   <li>{@code command.register {pluginName, commandName, callbackId, completerCbId?, permission?, description?, aliases?}}</li>
 *   <li>执行 → 投递 {@code {sender:{name,uuid,isPlayer}, args, label}} 给 callbackId；</li>
 *   <li>补全 → 投递 {@code {sender, args, _reqId}} 给 completerCbId；插件回
 *       {@code command.tabComplete {callbackId:_reqId, completions:[...]}}；</li>
 *   <li>{@code command.unregisterAll {pluginName}} / {@code command.dispatch {command}}。</li>
 * </ul>
 *
 * <p>与 Paper 的差异：
 * <ul>
 *   <li>Brigadier 的命令树是**扁平 literal + greedyString 参数**——Yeow 插件自己解析 argv，
 *       不向 Brigadier 注册每个子参数（语义与 Bukkit 的 {@code String[] args} 一致）；</li>
 *   <li>权限：NeoForge 无权限系统，统一走 Yeow 模型 —— 先问 {@code onPermissionCheck} 订阅者，
 *       没人回答就按**节点默认值**（all/op/none）判定（见 {@link NeoForgePermissionBridge}）。</li>
 * </ul>
 */
final class NeoForgeCommandBridge {
    private final YeowNeoForge runtime;
    private final AdminCommand admin;
    /** 插件 → 它注册的命令名（注销时只摘自己那份）。 */
    private final Map<String, Set<String>> pluginCommands = new ConcurrentHashMap<>();
    /** 命令名 → 补全回调（注销时清理）。 */
    private final Map<String, String> completerCallbacks = new ConcurrentHashMap<>();
    private final AtomicLong tabReqSeq = new AtomicLong();

    private volatile ProfileSink sink;
    private volatile long tabTimeoutMs = 1000;

    NeoForgeCommandBridge(YeowNeoForge runtime) {
        this.runtime = runtime;
        this.admin = new AdminCommand(runtime.core(), runtime.host().dataFolder(), runtime::syncCommands);
    }

    void setProfileSink(ProfileSink s) { this.sink = s; }

    void setTimeoutMs(long ms) { this.tabTimeoutMs = Math.max(100, ms); }

    // ── /yeow（管理命令，逻辑在 core 的 AdminCommand）──────────────

    void registerAdmin(CommandDispatcher<CommandSourceStack> dispatcher) {
        dispatcher.register(Commands.literal("yeow")
            .requires(NeoForgeCommandBridge::allowed)
            .executes(ctx -> { admin.execute(sender(ctx.getSource()), new String[0]); return 1; })
            .then(Commands.argument("args", StringArgumentType.greedyString())
                .suggests((ctx, builder) -> {
                    for (var s : admin.complete(sender(ctx.getSource()), currentArgs(ctx))) builder.suggest(s);
                    return builder.buildFuture();
                })
                .executes(ctx -> {
                    admin.execute(sender(ctx.getSource()), currentArgs(ctx));
                    return 1;
                })));
    }

    // ── 插件命令（协议 command.*）──────────────────────────────────

    /** 协议 {@code command.register}：把命令挂到服务端 Brigadier 树（失败返回 false，不假装成功）。 */
    Object register(JsonObject p) {
        var server = YeowNeoForge.server();
        if (server == null) return false;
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
        // 权限节点入 Yeow 注册表（默认值随命令声明）——hasPermission 的默认策略来自这里
        if (perm != null && !perm.isEmpty()) runtime.permissions().register(perm, permDefault);

        var dispatcher = server.getCommands().getDispatcher();
        var names = new ArrayList<String>();
        names.add(name);
        if (p.has("aliases") && p.get("aliases").isJsonArray()) {
            for (var a : p.getAsJsonArray("aliases")) names.add(a.getAsString());
        }

        final String fPerm = perm;
        final String fCb = cbId;
        for (var n : names) {
            if (n == null || n.isEmpty()) continue;
            try {
                var root = Commands.literal(n);
                root.executes(ctx -> execute(ctx, pluginName, n, fCb, fPerm));
                root.then(Commands.argument("args", StringArgumentType.greedyString())
                    .suggests((ctx, b) -> suggest(ctx, b, pluginName, compCbId))
                    .executes(ctx -> execute(ctx, pluginName, n, fCb, fPerm)));
                dispatcher.register(root);
                pluginCommands.computeIfAbsent(pluginName, k -> ConcurrentHashMap.newKeySet()).add(n);
            } catch (Exception e) {
                runtime.host().logger().warning("command register failed for /" + n + ": " + e.getMessage());
                return false;
            }
        }
        if (compCbId != null && !compCbId.isEmpty()) completerCallbacks.put(name, compCbId);
        runtime.syncCommands();
        return true;
    }

    /** 协议 {@code command.unregisterAll {pluginName}}：只摘该插件注册的名字，随后同步建议树。 */
    Object unregisterAll(String pluginName) {
        var owned = pluginCommands.remove(pluginName);
        if (owned != null && !owned.isEmpty()) {
            var server = YeowNeoForge.server();
            if (server != null) {
                var children = server.getCommands().getDispatcher().getRoot().getChildren();
                children.removeIf(n -> owned.contains(n.getName()));
            }
            for (var n : owned) completerCallbacks.remove(n);
        }
        runtime.syncCommands();
        return true;
    }

    /** 协议 {@code command.dispatch {command}}：以控制台身份派发一条命令。 */
    Object dispatch(JsonObject p) {
        var server = YeowNeoForge.server();
        if (server == null) return false;
        var cmd = p.get("command").getAsString();
        server.getCommands().performPrefixedCommand(server.createCommandSourceStack(),
            cmd.startsWith("/") ? cmd.substring(1) : cmd);
        return true;
    }

    /** 协议 {@code command.tabComplete {callbackId, completions}}：完成一次补全等待。 */
    Object tabComplete(JsonObject p) {
        var id = p.get("callbackId").getAsString();
        var list = new ArrayList<String>();
        if (p.has("completions") && p.get("completions").isJsonArray()) {
            for (var e : p.getAsJsonArray("completions")) list.add(e.getAsString());
        }
        SyncCallbackHelper.complete(id, list);
        return true;
    }

    // ── 命令执行 / 补全 ────────────────────────────────────────────

    private int execute(CommandContext<CommandSourceStack> ctx, String pluginName, String label,
                        String cbId, String perm) {
        var src = ctx.getSource();
        if (perm != null && !perm.isEmpty()) {
            var target = src.getPlayer() != null ? src.getPlayer().getUUID().toString() : "CONSOLE";
            var answer = runtime.permissions().check(target, perm);
            if (answer == null) answer = runtime.permissions().defaultAllows(perm, target);
            if (!answer) {
                src.sendFailure(Component.literal("No permission."));
                return 0;
            }
        }
        var pt = runtime.core() != null ? runtime.core().getPlugin(pluginName) : null;
        if (pt == null) return 0;
        if (cbId != null && !cbId.isEmpty()) {
            var payload = new LinkedHashMap<String, Object>();
            payload.put("sender", senderMap(src));
            payload.put("args", List.of(currentArgs(ctx)));
            payload.put("label", label);
            try { pt.postMessage(SyncCallbackHelper.cbMessageObject(cbId, payload)); }
            catch (Exception e) { runtime.host().logger().warning("command dispatch failed: " + e.getMessage()); }
        }
        return 1;
    }

    /** 补全：把请求投给插件的 completer 回调，**有界自旋**等 `command.tabComplete`。 */
    private CompletableFuture<Suggestions> suggest(CommandContext<CommandSourceStack> ctx, SuggestionsBuilder builder,
                                                   String pluginName, String compCbId) {
        if (compCbId == null || compCbId.isEmpty()) return builder.buildFuture();
        var pt = runtime.core() != null ? runtime.core().getPlugin(pluginName) : null;
        if (pt == null) return builder.buildFuture();
        var reqId = "tab:" + pluginName + "#" + tabReqSeq.incrementAndGet();
        var pend = SyncCallbackHelper.register(reqId);
        long t0 = System.nanoTime();
        try {
            var payload = new LinkedHashMap<String, Object>();
            payload.put("sender", senderMap(ctx.getSource()));
            payload.put("args", List.of(currentArgs(ctx)));
            payload.put("_reqId", reqId);
            pt.postMessage(SyncCallbackHelper.cbMessageObject(compCbId, payload));
            long deadline = t0 + tabTimeoutMs * 1_000_000L;
            while (System.nanoTime() < deadline && !pend.isDone()) {
                // 补全在服务端线程执行；完成帧经 task 通道回来，必须就地排空
                runtime.scheduler().drainDuringWait();
                Thread.onSpinWait();
            }
            var elapsed = System.nanoTime() - t0;
            var ps = sink;
            if (ps != null) ps.onCommand(new CommandMetric(pluginName, "tab", elapsed, !pend.isDone()));
            if (pend.getResult() instanceof List<?> list) {
                for (var s : list) builder.suggest(String.valueOf(s));
            }
        } catch (Exception e) {
            runtime.host().logger().warning("tab complete failed: " + e.getMessage());
        } finally {
            SyncCallbackHelper.remove(reqId);
        }
        return builder.buildFuture();
    }

    // ── 辅助 ──────────────────────────────────────────────────────

    static Map<String, Object> senderMap(CommandSourceStack src) {
        var pl = src.getPlayer();
        var m = new LinkedHashMap<String, Object>();
        m.put("name", src.getTextName());
        m.put("uuid", pl != null ? pl.getUUID().toString() : "CONSOLE");
        m.put("isPlayer", pl != null);
        return m;
    }

    static boolean allowed(CommandSourceStack src) {
        return src.permissions().hasPermission(net.minecraft.server.permissions.Permissions.COMMANDS_GAMEMASTER);
    }

    /** 命令参数：greedyString → String[]（没有参数节点时为空数组）。 */
    static String[] currentArgs(CommandContext<CommandSourceStack> ctx) {
        try {
            var raw = StringArgumentType.getString(ctx, "args");
            return raw == null || raw.isBlank() ? new String[0] : raw.trim().split("\\s+");
        } catch (Exception e) {
            return new String[0];
        }
    }

    static AdminCommand.Sender sender(CommandSourceStack src) {
        return new AdminCommand.Sender() {
            @Override public boolean hasPermission(String node) { return allowed(src); }
            @Override public void sendMessage(String msg) {
                src.sendSuccess(() -> Component.literal(msg == null ? "" : msg), false);
            }
        };
    }

    /** 命令树同步：把当前建议树发给在线玩家（原版 `Commands#sendCommands`）。 */
    void sync(MinecraftServer server) {
        if (server == null) return;
        for (ServerPlayer p : server.getPlayerList().getPlayers()) server.getCommands().sendCommands(p);
    }
}
