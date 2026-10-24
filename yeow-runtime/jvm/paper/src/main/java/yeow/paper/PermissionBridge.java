package yeow.paper;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicLong;

import yeow.util.AdaptiveWait;

/**
 * Yeow 生态权限检查桥（**不是事件**——从 {@link EventBridge} 抽离）。
 *
 * <p>权限检查是**请求/响应**：运行时把 {@code {target, node, permission}} 投给订阅的插件，
 * 同步等待其回答 {@code {allowed}}（无回答 = 未处理，调用方回退 Bukkit）。它没有事件对象、
 * 不可取消、也没有"观察者"概念——把它塞进事件桥只会让"事件"这个词承担两种语义。
 *
 * <p>触发面（**仅 Yeow 生态内**）：{@code player.hasPermission} 任务、Yeow 插件注册命令的执行检查。
 * 其他 Java 插件的 hasPermission / 命令执行不经过这里。
 */
public final class PermissionBridge {

    /** 插件 → 回调集合（同一插件可注册多个检查器）。 */
    private final Map<String, Set<String>> subs = new ConcurrentHashMap<>();
    private final AtomicLong seq = new AtomicLong();
    private final YeowRuntime runtime;

    public PermissionBridge(YeowRuntime rt) { this.runtime = rt; }

    public void subscribe(String plugin, String cbId) {
        subs.computeIfAbsent(plugin, k -> ConcurrentHashMap.newKeySet()).add(cbId);
    }

    public void unsubscribe(String plugin) { subs.remove(plugin); }

    public void unsubscribeAll(String plugin) { subs.remove(plugin); }

    /**
     * 询问所有订阅插件；返回 {@code null} = 无 Yeow 插件处理（调用方回退 Bukkit hasPermission）。
     * 多个插件都回答时**以最后一个回答的为准**（不保证顺序）。
     */
    public Boolean check(String target, String node) {
        if (subs.isEmpty()) return null;
        var active = new HashMap<String, Set<String>>();
        for (var e : subs.entrySet()) {
            if (e.getValue() != null && !e.getValue().isEmpty()) active.put(e.getKey(), e.getValue());
        }
        if (active.isEmpty()) return null;

        int total = 0;
        for (var s : active.values()) total += s.size();
        var latch = new CountDownLatch(total);

        // permission 对象（含节点默认值）随请求投递
        var permObj = new java.util.LinkedHashMap<String, Object>();
        permObj.put("node", node);
        var def = runtime != null ? runtime.getPermissionRegistry().defaultOf(node) : null;
        if (def != null) permObj.put("default", def);
        var data = Map.of("target", target, "node", node, "permission", permObj);

        var idToKey = new HashMap<String, String>();
        boolean primary = org.bukkit.Bukkit.isPrimaryThread();
        for (var entry : active.entrySet()) {
            var pt = runtime.getPlugin(entry.getKey());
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

        // 等待回答：混合等待（100µs 自旋 ↔ 100µs park），保证 permission.complete 能被执行（默认 5s）
        long timeoutMs = Math.max(100, runtime.getYeowConfig().profileCallbackTimeoutEventMs());
        var deadline = System.nanoTime() + timeoutMs * 1_000_000;
        AdaptiveWait.until(deadline, () -> latch.getCount() == 0,
            () -> primary && runtime.getScheduler().drainDuringWait());

        Boolean result = null;
        for (var entry : active.entrySet()) {
            for (var cb : entry.getValue()) {
                var checkId = idToKey.get(entry.getKey() + "\u0000" + cb);
                var r = yeow.channel.SyncCallbackHelper.waitFor(checkId, 0);
                if (r instanceof Map<?, ?> m && m.get("allowed") instanceof Boolean b) {
                    result = b; // 最后返回的为准
                }
                yeow.channel.SyncCallbackHelper.remove(checkId);
            }
        }
        return result;
    }
}
