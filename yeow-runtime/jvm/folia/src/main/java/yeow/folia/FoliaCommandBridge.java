package yeow.folia;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import org.bukkit.Bukkit;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.command.defaults.BukkitCommand;
import org.bukkit.entity.Player;
import yeow.channel.SyncCallbackHelper;
import yeow.profile.instrumentation.CommandMetric;
import yeow.profile.instrumentation.ProfileSink;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Folia 命令桥（实验性）：注册/注销/执行/Tab 补全。
 *
 * 执行与补全发生在**执行者所属 region 线程**；等待 JS 结果期间对执行者目标
 * 进入自旋 pump（与事件桥同机制），路由到该目标的游戏任务由 pump 就地执行。
 */
public class FoliaCommandBridge {
    static final Gson gson = new Gson();
    private static FoliaRuntime runtime;
    private static FoliaScheduler scheduler;
    /**
     * 插件 → 该插件注册的命令**实例**（注销时按身份匹配，不按名字——Bukkit 允许同名命令并存，
     * 按名字匹配会连带摘掉其它插件的同名命令）。
     */
    private static final Map<String, java.util.Set<Command>> pluginCommands = new ConcurrentHashMap<>();
    private static volatile long timeoutMs = 1000;
    /** Tab 补全请求序号（每次请求一个独立等待键，见 tabComplete）。 */
    private static final java.util.concurrent.atomic.AtomicLong tabReqSeq = new java.util.concurrent.atomic.AtomicLong();
    /** 插桩口（Profiler）：补全耗时/超时，供预警引擎与 /yeow profile 使用（与 Paper 对齐）。 */
    private static volatile ProfileSink sink;

    public static void setProfileSink(ProfileSink s) { sink = s; }

    public static void init(FoliaRuntime rt, FoliaScheduler sched) {
        runtime = rt;
        scheduler = sched;
    }

    public static void setTimeoutMs(long ms) { timeoutMs = Math.max(100, ms); }

    public static Object register(JsonObject p) throws Exception {
        var pluginName = p.get("pluginName").getAsString();
        var cmdName = p.get("commandName").getAsString();
        var cbId = p.has("callbackId") ? p.get("callbackId").getAsString() : null;
        var compCbId = p.has("completerCbId") ? p.get("completerCbId").getAsString() : null;
        final String perm;
        final String permDefault;
        if (p.has("permission") && !p.get("permission").isJsonNull()) {
            var po = p.getAsJsonObject("permission");
            perm = po.get("node").getAsString();
            permDefault = po.has("default") && !po.get("default").isJsonNull() ? po.get("default").getAsString() : "op";
        } else {
            perm = null;
            permDefault = "op";
        }

        var map = Bukkit.getCommandMap();
        if (map == null) return false;

        var cmd = new BukkitCommand(cmdName) {
            public boolean execute(CommandSender s, String l, String[] a) {
                // Yeow 生态权限检查：permissionCheck 事件结果优先，无处理时回退 Bukkit hasPermission。
                // 命令不设 Bukkit setPermission（不拦截）--执行时检查，保证 permissionCheck 可拦截。
                if (perm != null && !perm.isEmpty()) {
                    String target = s instanceof Player pl ? pl.getUniqueId().toString() : "CONSOLE";
                    var r = FoliaPermissionBridge.check(target, perm);
                    boolean ok = r != null ? r : s.hasPermission(perm);
                    if (!ok) { s.sendMessage("No permission."); return true; }
                }
                var payload = Map.of("sender", Map.of("name", s.getName(),
                    "uuid", s instanceof Player pl ? pl.getUniqueId().toString() : "CONSOLE",
                    "isPlayer", s instanceof Player),
                    "args", List.of(a), "label", l);
                if (cbId != null && !cbId.isEmpty()) {
                    var pt = runtime.core().getPlugin(pluginName);
                    if (pt != null) pt.postMessage(SyncCallbackHelper.cbMessageObject(cbId, payload));
                }
                return true;
            }

            @Override public java.util.List<String> tabComplete(CommandSender s, String l, String[] a) {
                if (compCbId == null || compCbId.isEmpty()) return super.tabComplete(s, l, a);
                var pt = runtime.core().getPlugin(pluginName);
                if (pt == null) return super.tabComplete(s, l, a);
                // 每次补全请求一个**独立**的等待键（同事件桥的 eventId 手法）：compCbId 是
                // "每条命令一个"的持久 id，以它作 pend 键时并发请求会互相覆盖（先到者永远
                // 等不到 complete，双方一起等到超时，补全结果错位/丢失）。
                var reqId = "tab:" + cmdName + "#" + tabReqSeq.incrementAndGet();
                long t0 = System.nanoTime();
                var pend = SyncCallbackHelper.register(reqId);
                pt.postMessage(SyncCallbackHelper.cbMessageObject(compCbId, Map.of(
                    "sender", Map.of("name", s.getName(),
                        "uuid", s instanceof Player p ? p.getUniqueId().toString() : "CONSOLE",
                        "isPlayer", s instanceof Player),
                    "args", List.of(a),
                    // JS 侧须把该值原样回传到 command.tabComplete 的 callbackId
                    "_reqId", reqId)));
                // 进入补全模式（与通用执行器互斥；与事件/其他补全可并发），只取本插件任务
                SpinPump.spin(scheduler, java.util.Set.of(pluginName), pend::isDone, timeoutMs);
                // 插桩（与 Paper 同口径）：超时也记录（timedOut=true），供 tab.slow / tab.timeout 告警
                long elapsedNs = System.nanoTime() - t0;
                var ps = sink;
                if (ps != null) ps.onCommand(new CommandMetric(pluginName, cmdName, elapsedNs, !pend.isDone()));
                var result = (pend.isDone() && pend.getResult() instanceof java.util.List<?> list)
                    ? list.stream().map(Object::toString).toList() : null;
                SyncCallbackHelper.remove(reqId);
                if (result != null) return result;
                return super.tabComplete(s, l, a);
            }
        };
        cmd.setDescription(p.has("description") ? p.get("description").getAsString() : "");
        cmd.setUsage("/" + cmdName);
        if (p.has("aliases")) {
            var as = new ArrayList<String>();
            for (var e : p.getAsJsonArray("aliases")) as.add(e.getAsString());
            cmd.setAliases(as);
        }
        // 权限节点注册进 Bukkit 权限系统（PermissionDefault 语义：all/op/none）；
        // 默认值记录供 permissionCheck 事件携带（PermissionRegistry 幂等注册）
        if (perm != null && !perm.isEmpty()) {
            FoliaPermissionRegistry.register(perm, permDefault);
        }
        map.register(pluginName.toLowerCase(), cmd);
        // 记录命令**实例**（注销时按身份匹配，见 unregisterAll）
        pluginCommands.computeIfAbsent(pluginName, k -> ConcurrentHashMap.newKeySet()).add(cmd);
        // 注册后立即同步建议树（旧版不会隐式更新派发树；否则客户端 declare_commands 里没有该命令）
        syncCommands();
        return true;
    }

    public static Object unregisterAll(String pluginName) {
        var owned = pluginCommands.remove(pluginName);
        if (owned == null || owned.isEmpty()) return true;
        var map = Bukkit.getCommandMap();
        if (map == null) return true;
        // 按**条目身份**移除（同 Paper 侧）：按名字匹配会连带摘掉其它插件的同名命令。
        yeow.util.OwnedEntries.removeAll(map.getKnownCommands(), owned);
        syncCommands();
        return true;
    }

    /**
     * 把命令同步进服务端的 Brigadier 建议树（客户端的 Tab 补全列表读它）。
     *
     * <p>版本容错（旧版 Folia/Paper 的修复）：较新版本命令表对象自带 {@code syncCommands}，
     * 而旧版只有 **CraftServer** 暴露（且类名位于带版本号的包 {@code org.bukkit.craftbukkit.v1_XX_RX}）。
     * 因此按"服务端实例 → 命令表对象"顺序反射尝试；都失败时**不再静默**，而是告警。
     */
    public static void syncCommands() {
        var serverErr = tryInvoke(Bukkit.getServer(), "syncCommands");
        if (serverErr == null) return;
        var mapErr = tryInvoke(Bukkit.getCommandMap(), "syncCommands");
        if (mapErr == null) return;
        try {
            Bukkit.getLogger().warning("[Yeow] 命令建议树同步失败，客户端 Tab 补全可能看不到插件命令: server="
                + serverErr + ", commandMap=" + mapErr);
        } catch (Throwable ignored) {}
    }

    /** 反射调用无参方法：成功返回 null，失败返回异常（供调用方决定是否告警）。 */
    private static Throwable tryInvoke(Object target, String method) {
        if (target == null) return new IllegalStateException("target is null");
        try {
            var m = target.getClass().getMethod(method);
            m.setAccessible(true);
            m.invoke(target);
            return null;
        } catch (Throwable e) {
            return e;
        }
    }
}
