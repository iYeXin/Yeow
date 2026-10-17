package yeow.folia;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Folia 版 Yeow 生态权限检查桥（**不是事件**——从 {@link FoliaEventBridge} 抽离）。
 *
 * <p>权限检查是**请求/响应**：运行时把 {@code {target, node, permission}} 投给订阅的插件，
 * 在目标 region 上自旋等待其回答 {@code {allowed}}（无回答 = 未处理，调用方回退 Bukkit）。
 *
 * <p>触发面（仅 Yeow 生态内）：{@code player.hasPermission} 任务、Yeow 插件注册命令的执行检查。
 */
public final class FoliaPermissionBridge {

    /** 插件 → 回调集合。 */
    private static final Map<String, Set<String>> subs = new ConcurrentHashMap<>();
    private static final AtomicLong seq = new AtomicLong();

    private FoliaPermissionBridge() {}

    public static void subscribe(String plugin, String cbId) {
        subs.computeIfAbsent(plugin, k -> ConcurrentHashMap.newKeySet()).add(cbId);
    }

    public static void unsubscribe(String plugin) { subs.remove(plugin); }

    public static void unsubscribeAll(String plugin) { subs.remove(plugin); }

    /**
     * 询问所有订阅插件；返回 {@code null} = 无 Yeow 插件处理（调用方回退 Bukkit hasPermission）。
     * 多个插件都回答时以最后一个为准。
     */
    public static Boolean check(String target, String node) {
        if (subs.isEmpty()) return null;
        var active = new HashMap<String, Set<String>>();
        for (var e : subs.entrySet()) {
            if (e.getValue() != null && !e.getValue().isEmpty()) active.put(e.getKey(), e.getValue());
        }
        if (active.isEmpty()) return null;

        int total = 0;
        for (var s : active.values()) total += s.size();
        var latch = new CountDownLatch(total);

        var permObj = new java.util.LinkedHashMap<String, Object>();
        permObj.put("node", node);
        var def = FoliaPermissionRegistry.defaultOf(node);
        if (def != null) permObj.put("default", def);
        var data = Map.of("target", target, "node", node, "permission", permObj);

        var idToKey = new HashMap<String, String>();
        for (var entry : active.entrySet()) {
            var pt = FoliaRuntime.inst().core().getPlugin(entry.getKey());
            if (pt == null) { for (var cb : entry.getValue()) latch.countDown(); continue; }
            for (var cb : entry.getValue()) {
                var checkId = "perm#" + seq.incrementAndGet();
                idToKey.put(entry.getKey() + "\u0000" + cb, checkId);
                yeow.channel.SyncCallbackHelper.register(checkId, latch::countDown);
                var r = new HashMap<>(data);
                r.put("_checkId", checkId);
                try {
                    pt.postMessage(yeow.channel.DownMessage.cb(cb, r));
                } catch (Exception ex) {
                    latch.countDown();
                    yeow.channel.SyncCallbackHelper.remove(checkId);
                }
            }
        }

        // 与事件派发同机制：只取订阅插件的任务（permission.complete 才能执行）；默认 5s 超时
        SpinPump.spin(FoliaRuntime.inst().getScheduler(), active.keySet(),
            () -> latch.getCount() == 0,
            FoliaRuntime.inst().core().config().profileCallbackTimeoutEventMs());

        Boolean result = null;
        for (var entry : active.entrySet()) {
            for (var cb : entry.getValue()) {
                var checkId = idToKey.get(entry.getKey() + "\u0000" + cb);
                var r = yeow.channel.SyncCallbackHelper.waitFor(checkId, 0);
                if (r instanceof Map<?, ?> m && m.get("allowed") instanceof Boolean b) {
                    result = b;
                }
                yeow.channel.SyncCallbackHelper.remove(checkId);
            }
        }
        return result;
    }
}
