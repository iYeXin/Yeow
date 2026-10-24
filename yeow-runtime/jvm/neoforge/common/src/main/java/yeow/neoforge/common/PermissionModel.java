package yeow.neoforge.common;

import com.google.gson.JsonObject;
import yeow.PluginEntity;
import yeow.channel.DownMessage;
import yeow.channel.SyncCallbackHelper;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;
import java.util.logging.Logger;

/**
 * Yeow 权限模型（**平台中立**；NeoForge 没有权限系统，因此不发明平台策略）。
 *
 * <p>三层，按顺序判定：
 * <ol>
 *   <li><b>权限管理插件</b>：`onPermissionCheck` 订阅者（`permission.subscribeCheck`），
 *       运行时投递 `{target, node, permission}` 并等待 `permission.complete {checkId, allowed}`；</li>
 *   <li><b>节点默认值</b>（没人回答时）：`all` → 允许、`none` → 拒绝、`op` → {@link ServerAccess#isOp}；
 *       未注册的节点按 `op`（与 `registerPermission` 默认一致）；</li>
 *   <li><b>控制台</b>恒允许。</li>
 * </ol>
 */
public final class PermissionModel {
    private static final Logger LOG = Logging.logger();

    private final Map<String, Set<String>> subs = new ConcurrentHashMap<>();
    private final Map<String, String> defaults = new ConcurrentHashMap<>();
    private final AtomicLong seq = new AtomicLong();

    private final Function<String, PluginEntity> plugins;
    private final SchedulerCore scheduler;
    private final ServerAccess server;
    private volatile long timeoutMs = 5000;

    public PermissionModel(Function<String, PluginEntity> plugins, SchedulerCore scheduler, ServerAccess server) {
        this.plugins = plugins;
        this.scheduler = scheduler;
        this.server = server;
    }

    public void setTimeoutMs(long ms) { this.timeoutMs = Math.max(100, ms); }

    // ── 节点注册表 ─────────────────────────────────────────────────

    /** 注册节点默认值（幂等，重复注册只更新默认值）；缺省 {@code op}。 */
    public void register(String node, String def) {
        if (node == null || node.isEmpty()) return;
        defaults.put(node, def == null ? "op" : def);
    }

    public String defaultOf(String node) { return defaults.get(node); }

    /** 默认策略（没有 Yeow 权限管理插件回答时）。 */
    public boolean defaultAllows(String node, String target) {
        if (target == null || "CONSOLE".equals(target)) return true;
        return switch (defaults.getOrDefault(node, "op")) {
            case "all" -> true;
            case "none" -> false;
            default -> isOp(target);
        };
    }

    private boolean isOp(String target) {
        try { return server.isOp(UUID.fromString(target)); }
        catch (Exception e) { return false; }
    }

    // ── 检查器订阅 ─────────────────────────────────────────────────

    public void subscribe(String plugin, String cbId) {
        subs.computeIfAbsent(plugin, k -> ConcurrentHashMap.newKeySet()).add(cbId);
    }

    public void unsubscribe(String plugin) { subs.remove(plugin); }

    public void unsubscribeAll(String plugin) { subs.remove(plugin); }

    /**
     * 询问所有订阅插件；{@code null} = 无 Yeow 插件处理（调用方按默认策略判定）。
     * 多个插件都回答时**以最后一个回答的为准**（与 Paper 一致，不保证顺序）。
     */
    public Boolean check(String target, String node) {
        if (subs.isEmpty()) return null;
        var active = new LinkedHashMap<String, Set<String>>();
        for (var e : subs.entrySet()) {
            if (e.getValue() != null && !e.getValue().isEmpty()) active.put(e.getKey(), e.getValue());
        }
        if (active.isEmpty()) return null;

        int total = 0;
        for (var s : active.values()) total += s.size();
        var latch = new CountDownLatch(total);

        var permObj = new LinkedHashMap<String, Object>();
        permObj.put("node", node);
        // 与 Paper 一致：检查载荷携带节点的默认值（权限管理插件据此做回退决策）
        var def = defaults.get(node);
        if (def != null) permObj.put("default", def);
        var data = Map.of("target", target, "node", node, "permission", permObj);

        var idByCb = new java.util.HashMap<String, String>();
        for (var entry : active.entrySet()) {
            var pt = plugins.apply(entry.getKey());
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
        long deadline = System.nanoTime() + timeoutMs * 1_000_000L;
        while (System.nanoTime() < deadline && latch.getCount() > 0) {
            scheduler.drainDuringWait();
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
        if (result == null) LOG.fine("no permission checker answered for " + node + " — using node default");
        return result;
    }

    /** `permission.complete {checkId, allowed}`：完成等待中的检查（allowed 缺省 = 未处理）。 */
    public void complete(JsonObject p) {
        if (!p.has("checkId") || p.get("checkId").isJsonNull()) return;
        var checkId = p.get("checkId").getAsString();
        var allowed = p.has("allowed") && !p.get("allowed").isJsonNull() ? p.get("allowed").getAsBoolean() : null;
        SyncCallbackHelper.complete(checkId, allowed == null ? Map.of() : Map.of("allowed", allowed));
    }
}
