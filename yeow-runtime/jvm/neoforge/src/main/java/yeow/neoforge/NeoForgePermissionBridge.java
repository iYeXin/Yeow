package yeow.neoforge;

import com.google.gson.JsonObject;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.permissions.Permissions;
import yeow.PluginEntity;
import yeow.channel.DownMessage;
import yeow.channel.SyncCallbackHelper;

import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Yeow 生态权限检查桥（**不是事件**；与 Paper/Folia 的 {@code PermissionBridge} 同一协议）。
 *
 * <p>NeoForge **没有权限系统**，因此这里不发明一套：权限一律收拢到 Yeow 自己的模型——
 * 由**权限管理插件**（`yeow-api` 的 `onPermissionCheck`）通过 {@code permission.subscribeCheck}
 * 注册检查器；运行时把 {@code {target, node, permission}} 投给它并等待
 * {@code permission.complete {checkId, allowed}}。没有检查器回答时回退到**OP 等级**
 * （26.1 的 vanilla 权限：{@code permissions().hasPermission(Permissions.COMMANDS_GAMEMASTER)}），
 * 控制台视为拥有全部权限。
 *
 * <p>触发面与 Paper 相同（**仅 Yeow 生态内**）：{@code player.hasPermission} 任务、
 * Yeow 插件注册命令的执行检查。原生模组的权限判定不经过这里。
 */
final class NeoForgePermissionBridge {
    /** 插件 → 回调集合（同一插件可注册多个检查器）。 */
    private final Map<String, Set<String>> subs = new ConcurrentHashMap<>();
    /** 权限节点 → 默认值（all / op / none）；命令声明与 permission.register 都写这里。 */
    private final Map<String, String> defaults = new ConcurrentHashMap<>();
    private final AtomicLong seq = new AtomicLong();
    private final YeowNeoForge runtime;

    NeoForgePermissionBridge(YeowNeoForge runtime) { this.runtime = runtime; }

    /** 注册权限节点（幂等，重复注册只更新默认值）。默认值缺省为 {@code op}。 */
    void register(String node, String def) {
        if (node == null || node.isEmpty()) return;
        defaults.put(node, def == null ? "op" : def);
    }

    String defaultOf(String node) { return defaults.get(node); }

    /**
     * 默认策略（**没有 Yeow 权限管理插件回答时**）：按节点默认值判定；
     * 未注册的节点按 {@code op}（与 `registerPermission` 的默认一致）。控制台恒为允许。
     */
    boolean defaultAllows(String node, String target) {
        if (target == null || "CONSOLE".equals(target)) return true;
        var def = defaults.getOrDefault(node, "op");
        return switch (def) {
            case "all" -> true;
            case "none" -> false;
            default -> isOp(target);
        };
    }

    private boolean isOp(String target) {
        try {
            var server = YeowNeoForge.server();
            if (server == null) return false;
            var pl = server.getPlayerList().getPlayer(java.util.UUID.fromString(target));
            return pl != null && opLevel(pl);
        } catch (Exception e) {
            return false;
        }
    }

    void subscribe(String plugin, String cbId) {
        subs.computeIfAbsent(plugin, k -> ConcurrentHashMap.newKeySet()).add(cbId);
    }

    void unsubscribe(String plugin) { subs.remove(plugin); }

    void unsubscribeAll(String plugin) { subs.remove(plugin); }

    /**
     * 询问所有订阅插件；{@code null} = 无 Yeow 插件处理（调用方回退 OP 判定）。
     * 多个插件都回答时**以最后一个回答的为准**（与 Paper 一致，不保证顺序）。
     */
    Boolean check(String target, String node) {
        if (subs.isEmpty()) return null;
        var active = new ConcurrentHashMap<String, Set<String>>();
        for (var e : subs.entrySet()) {
            if (e.getValue() != null && !e.getValue().isEmpty()) active.put(e.getKey(), e.getValue());
        }
        if (active.isEmpty()) return null;

        int total = 0;
        for (var s : active.values()) total += s.size();
        var latch = new CountDownLatch(total);

        var permObj = new java.util.LinkedHashMap<String, Object>();
        permObj.put("node", node);
        var data = Map.of("target", target, "node", node, "permission", permObj);

        var idByCb = new java.util.HashMap<String, String>();
        for (var entry : active.entrySet()) {
            var pt = runtime.core() != null ? runtime.core().getPlugin(entry.getKey()) : null;
            if (pt == null) { for (var ignored : entry.getValue()) latch.countDown(); continue; }
            for (var cb : entry.getValue()) {
                var checkId = "perm#" + seq.incrementAndGet();
                idByCb.put(entry.getKey() + "\u0000" + cb, checkId);
                SyncCallbackHelper.register(checkId, latch::countDown);
                var payload = new java.util.HashMap<String, Object>(data);
                payload.put("_checkId", checkId);
                try {
                    pt.postMessage(DownMessage.cb(cb, payload));
                } catch (Exception ex) {
                    latch.countDown();
                    SyncCallbackHelper.remove(checkId);
                }
            }
        }

        // 等待回答：与事件派发同款「无预算排空」，保证 permission.complete 能被本线程执行
        long timeoutMs = Math.max(100, runtime.core().config().profileCallbackTimeoutEventMs());
        long deadline = System.nanoTime() + timeoutMs * 1_000_000L;
        while (System.nanoTime() < deadline && latch.getCount() > 0) {
            runtime.scheduler().drainDuringWait();
            Thread.onSpinWait();
        }

        Boolean result = null;
        for (var entry : active.entrySet()) {
            for (var cb : entry.getValue()) {
                var checkId = idByCb.get(entry.getKey() + "\u0000" + cb);
                var r = SyncCallbackHelper.waitFor(checkId, 0);
                if (r instanceof Map<?, ?> m && m.get("allowed") instanceof Boolean b) result = b;
                SyncCallbackHelper.remove(checkId);
            }
        }
        return result;
    }

    /** {@code permission.complete {checkId, allowed}}：完成等待中的检查。 */
    void complete(JsonObject p) {
        if (!p.has("checkId") || p.get("checkId").isJsonNull()) return;
        var checkId = p.get("checkId").getAsString();
        var allowed = p.has("allowed") && !p.get("allowed").isJsonNull() ? p.get("allowed").getAsBoolean() : null;
        SyncCallbackHelper.complete(checkId, allowed == null ? Map.of() : Map.of("allowed", allowed));
    }

    /**
     * 无 Yeow 检查器回答时的回退：控制台 = 允许；玩家 = 26.1 的 OP 级权限
     * （{@code COMMANDS_GAMEMASTER}，等价于旧版 level 2+，正常运营的 OP 都满足）。
     */
    boolean fallback(String target) {
        if (target == null || "CONSOLE".equals(target)) return true;
        try {
            var server = YeowNeoForge.server();
            if (server == null) return false;
            var pl = server.getPlayerList().getPlayer(java.util.UUID.fromString(target));
            if (pl == null) return false;
            return opLevel(pl);
        } catch (Exception e) {
            return false;
        }
    }

    static boolean opLevel(ServerPlayer pl) {
        return pl.permissions().hasPermission(Permissions.COMMANDS_GAMEMASTER);
    }

}


