package yeow.paper;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import org.bukkit.Bukkit;
import org.bukkit.command.Command;
import org.bukkit.command.CommandMap;
import org.bukkit.command.CommandSender;
import org.bukkit.command.defaults.BukkitCommand;
import org.bukkit.entity.Player;
import yeow.channel.SyncCallbackHelper;
import yeow.profile.instrumentation.CommandMetric;
import yeow.profile.instrumentation.ProfileSink;
import yeow.util.AdaptiveWait;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 命令桥（平台侧）：Bukkit 命令注册/注销/Tab 补全机制的全部实现。
 * 协议层的 command.register / command.dispatch / command.unregisterAll 经
 * {@code yeow.task.CommandTasks} 胶水委托到本类。
 */
public class CommandBridge {
    static final Gson gson = new Gson();
    private final YeowRuntime runtime;
    /**
     * 插件 → 该插件注册的命令**实例**（注销时按身份匹配，不按名字——Bukkit 允许同名命令并存，
     * 按名字匹配会连带摘掉其它插件的同名命令）。
     */
    private final Map<String, java.util.Set<Command>> pluginCommands = new ConcurrentHashMap<>();
    private volatile ProfileSink sink;
    private volatile long timeoutMs = 1000;
    /** Tab 补全请求序号（每次请求一个独立等待键，见 tabComplete）。 */
    private static final java.util.concurrent.atomic.AtomicLong tabReqSeq = new java.util.concurrent.atomic.AtomicLong();

    public CommandBridge(YeowRuntime runtime) {
        this.runtime = runtime;
    }

    public void setProfileSink(ProfileSink s) { sink = s; }
    public void setTimeoutMs(long ms) { timeoutMs = Math.max(100, ms); }

    /**
     * 注册命令（协议 command.register）。
     *
     * @return true 注册成功
     */
    public Object register(JsonObject p) throws Exception {
        var pluginName = p.get("pluginName").getAsString();
        var cmdName = p.get("commandName").getAsString();
        var cbId = p.has("callbackId") ? p.get("callbackId").getAsString() : null;
        var compCbId = p.has("completerCbId") ? p.get("completerCbId").getAsString() : null;
        // permission：对象 { node, default }（default 默认 op）--字符串包装在 JS 侧完成，Java 不做兼容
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

        var map = getBukkitCommandMap();
        if (map == null) return false;

        var cmd = new BukkitCommand(cmdName) {
            public boolean execute(CommandSender s, String l, String[] a) {
                // Yeow 生态权限检查：permissionCheck 事件结果优先，无处理时回退 Bukkit hasPermission。
                // 命令不设 Bukkit setPermission（不拦截）--执行时检查，保证 permissionCheck 可拦截。
                if (perm != null && !perm.isEmpty()) {
                    String target = s instanceof Player pl ? pl.getUniqueId().toString() : "CONSOLE";
                    var r = runtime.getPermissionBridge().check(target, perm);
                    boolean ok = r != null ? r : s.hasPermission(perm);
                    if (!ok) { s.sendMessage("No permission."); return true; }
                }
                var payload = Map.of("sender",Map.of("name",s.getName(),"uuid",s instanceof Player pl?pl.getUniqueId().toString():"CONSOLE","isPlayer",s instanceof Player),"args",List.of(a),"label",l);
                if (cbId != null && !cbId.isEmpty()) {
                    var pt = runtime.getPlugin(pluginName);
                    if (pt != null) pt.postMessage(SyncCallbackHelper.cbMessageObject(cbId, payload));
                }
                return true;
            }

            @Override public java.util.List<String> tabComplete(CommandSender s, String l, String[] a) {
                if (compCbId == null || compCbId.isEmpty()) return super.tabComplete(s, l, a);
                var pt = runtime.getPlugin(pluginName);
                if (pt == null) return super.tabComplete(s, l, a);
                long t0 = System.nanoTime();
                // 每次补全请求一个**独立**的等待键（同事件桥的 eventId 手法）。
                // 补全回调 compCbId 是"每条命令一个"的持久 id：以它作 pend 键时，同一命令的
                // 并发请求（两名玩家同时按 Tab）会互相覆盖——先注册者的 Pending 再也等不到
                // complete，双方都要在主线程上自旋满超时，且补全结果错位/丢失。
                var reqId = "tab:" + cmdName + "#" + tabReqSeq.incrementAndGet();
                var pend = SyncCallbackHelper.register(reqId);
                pt.postMessage(SyncCallbackHelper.cbMessageObject(compCbId, Map.of(
                    "sender", Map.of("name",s.getName(),"uuid",s instanceof Player p?p.getUniqueId().toString():"CONSOLE","isPlayer",s instanceof Player),
                    "args", List.of(a),
                    // JS 侧须把该值原样回传到 command.tabComplete 的 callbackId
                    "_reqId", reqId)));
                long timeout = timeoutMs;
                var deadline = System.nanoTime() + timeout * 1_000_000;
                // 混合等待（100µs 自旋 ↔ 100µs park）：与事件派发同款 pump——等待期间执行主线程
                // 队列任务，保证 command.tabComplete 完成帧能在补全超时前执行；非主线程无法执行
                // 平台 API，drain 返回 false（仍会正常退避，不会空烧 CPU）。
                AdaptiveWait.until(deadline, pend::isDone, () -> {
                    if (!Bukkit.isPrimaryThread()) return false;
                    var rt = YeowRuntime.inst();
                    return rt != null && rt.getScheduler().drainDuringWait();
                });
                long elapsedNs = System.nanoTime() - t0;
                boolean timedOut = !pend.isDone();
                ProfileSink ps = sink;
                if (ps != null) ps.onCommand(new CommandMetric(pluginName, cmdName, elapsedNs, timedOut));
                var result = (pend.isDone() && pend.getResult() instanceof java.util.List<?> list)
                    ? list.stream().map(Object::toString).toList() : null;
                SyncCallbackHelper.remove(reqId);
                if (result != null) return result;
                return super.tabComplete(s, l, a);
            }
        };
        cmd.setDescription(p.has("description") ? p.get("description").getAsString() : "");
        cmd.setUsage("/" + cmdName);
        if (p.has("aliases")) { var as = new ArrayList<String>(); for(var e:p.getAsJsonArray("aliases")) as.add(e.getAsString()); cmd.setAliases(as); }
        // 权限节点注册进 Bukkit 权限系统（传统 Java 插件/权限插件可管理）；
        // 命令本身不设 setPermission--执行时的权限检查在 executor 内（permissionCheck 优先）。
        if (perm != null && !perm.isEmpty()) {
            try {
                runtime.getPermissionRegistry().register(perm, permDefault);
            } catch (Exception ignored) {}
        }
        map.register(pluginName.toLowerCase(), cmd);
        // 记录命令**实例**（注销时按身份匹配，见 unregisterAll）
        pluginCommands.computeIfAbsent(pluginName, k -> ConcurrentHashMap.newKeySet()).add(cmd);
        // 注册后**立即同步建议树**：1.21.x 的命令表会隐式更新派发树，旧版（≤1.20.4）不会，
        // 必须显式 syncCommands()，否则客户端的 declare_commands 里没有该命令 → Tab 补全无响应。
        syncCommands();
        return true;
    }

    public Object unregisterAll(String pluginName) {
        var owned = pluginCommands.remove(pluginName);
        if (owned == null || owned.isEmpty()) return true;
        var map = getBukkitCommandMap();
        if (map == null) return true;
        // 按**条目身份**移除：此前按 `cmd.getName()` 匹配注册表的值，会把其它插件注册的**同名**
        // 命令（SimpleCommandMap 以 `fallbackPrefix:name` 让同名命令并存，裸名键只属于先到者）
        // 一并摘掉，随后 syncCommands() 还会把它从客户端补全列表里抹掉。
        yeow.util.OwnedEntries.removeAll(map.getKnownCommands(), owned);
        syncCommands();
        return true;
    }

    /**
     * 把命令同步进服务端的 Brigadier 建议树（客户端的 Tab 补全列表读它）。
     *
     * <p>版本容错（Paper ≤1.20.4 的修复）：1.21.x 的命令表对象自带 {@code syncCommands}，
     * 而旧版只有 **CraftServer** 暴露该方法（且类名在旧版位于带版本号的包
     * {@code org.bukkit.craftbukkit.v1_XX_RX.CraftServer}）。因此按"服务端实例 → 命令表对象"
     * 顺序反射尝试；两者都失败时**不再静默**，而是告警（否则插件命令不会出现在客户端补全里）。
     */
    public void syncCommands() {
        var serverErr = tryInvoke(Bukkit.getServer(), "syncCommands");
        if (serverErr == null) return;
        var mapErr = tryInvoke(getBukkitCommandMap(), "syncCommands");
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


    public static CommandMap getBukkitCommandMap() {
        try { var f = Bukkit.getServer().getClass().getDeclaredField("commandMap"); f.setAccessible(true); return (CommandMap)f.get(Bukkit.getServer()); }
        catch (Exception ignored) { return null; }
    }
}
