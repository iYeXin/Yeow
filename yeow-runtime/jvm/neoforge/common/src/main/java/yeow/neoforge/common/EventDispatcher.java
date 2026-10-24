package yeow.neoforge.common;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import yeow.PluginEntity;
import yeow.channel.DownMessage;
import yeow.channel.SyncCallbackHelper;
import yeow.profile.instrumentation.EventMetric;
import yeow.profile.instrumentation.ProfileSink;
import yeow.util.AdaptiveWait;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.logging.Logger;

/**
 * 事件分发（**平台中立**）：订阅表 + eventId + 有界等待 `event.complete` + mods 回写。
 *
 * <p>两种模式（与 Paper 一致）：
 * <ul>
 *   <li><b>拦截</b>（`event.on` / `event.manual`）：投递带 `_eventId` 的回调，桥**等待** JS 完成，
 *       期间 `scheduler.drainDuringWait()` 保证完成帧能被执行；完成后把 mods 交给版本层的
 *       {@code modsApplier} 回写。</li>
 *   <li><b>订阅</b>（`event.subscribe`）：投递后**不等待**、不生成 eventId、不回写。</li>
 * </ul>
 */
public final class EventDispatcher implements EventSink {
    private static final Logger LOG = Logging.logger();
    private static final Gson GSON = new Gson();

    private final Map<String, Map<String, Set<String>>> subs = new ConcurrentHashMap<>();
    private final Map<String, Map<String, Set<String>>> watchSubs = new ConcurrentHashMap<>();
    private final Set<String> registered = ConcurrentHashMap.newKeySet();
    private final AtomicLong dispatchSeq = new AtomicLong();

    private final Function<String, PluginEntity> plugins;
    private final SchedulerCore scheduler;
    private final EventAdapter adapter;
    private volatile ProfileSink sink;
    private volatile long timeoutMs = 5000;

    public EventDispatcher(Function<String, PluginEntity> plugins, SchedulerCore scheduler, EventAdapter adapter) {
        this.plugins = plugins;
        this.scheduler = scheduler;
        this.adapter = adapter;
    }

    public void setSink(ProfileSink s) { this.sink = s; }
    public void setTimeoutMs(long ms) { this.timeoutMs = Math.max(100, ms); }

    // ── 订阅表 ─────────────────────────────────────────────────────

    public void subscribe(String plugin, String et, String cbId) {
        add(subs, plugin, et, cbId);
        adapter.ensureRegistered(et, this);
    }

    public void subscribeWatch(String plugin, String et, String cbId) {
        add(watchSubs, plugin, et, cbId);
        adapter.ensureRegistered(et, this);
    }

    /**
     * `event.unsubscribe`：支持 `{pluginName, eventType}` 与 `{pluginName, callbackId}` 两种形态
     * （规范允许按回调 id 退订；只给 callbackId 时从所有事件里摘掉该回调）。
     */
    public void unsubscribe(String plugin, String et, String callbackId) {
        if (et != null && !et.isEmpty()) {
            remove(subs, plugin, et);
            remove(watchSubs, plugin, et);
            if (callbackId == null || callbackId.isEmpty()) return;
        }
        var cb = callbackId;
        if (cb == null || cb.isEmpty()) return;
        for (var table : java.util.List.of(subs, watchSubs)) {
            for (var e : table.entrySet()) {
                var byPlugin = e.getValue().get(plugin);
                if (byPlugin != null) byPlugin.remove(cb);
            }
        }
    }

    public void unsubscribeAll(String plugin) {
        for (var table : java.util.List.of(subs, watchSubs))
            for (var byPlugin : table.values()) byPlugin.remove(plugin);
    }

    private static void add(Map<String, Map<String, Set<String>>> table, String plugin, String et, String cb) {
        table.computeIfAbsent(et, k -> new ConcurrentHashMap<>())
            .computeIfAbsent(plugin, k -> ConcurrentHashMap.newKeySet())
            .add(cb);
    }

    private static void remove(Map<String, Map<String, Set<String>>> table, String plugin, String et) {
        var byPlugin = table.get(et);
        if (byPlugin != null) byPlugin.remove(plugin);
    }

    /** 供版本层查"该事件是否有人订阅"（某些事件注册有副作用时可先判空）。 */
    public boolean hasSubscribers(String et) {
        return nonEmpty(subs.get(et)) || nonEmpty(watchSubs.get(et));
    }

    private static boolean nonEmpty(Map<String, Set<String>> m) {
        if (m == null) return false;
        for (var s : m.values()) if (s != null && !s.isEmpty()) return true;
        return false;
    }

    // ── 分发 ───────────────────────────────────────────────────────

    @Override
    public void dispatch(String et, Map<String, Object> data, boolean cancellable,
                         Consumer<Map<String, Object>> modsApplier) {
        var payload = new HashMap<String, Object>(data);
        payload.put("_cancellable", cancellable);
        var intercept = subs.get(et);
        var watching = watchSubs.get(et);
        boolean hasIntercept = nonEmpty(intercept);
        boolean hasWatch = nonEmpty(watching);
        if (!hasIntercept && !hasWatch) return;

        if (hasWatch) {
            for (var entry : watching.entrySet()) {
                var pt = plugins.apply(entry.getKey());
                if (pt == null) continue;
                for (var cb : entry.getValue()) {
                    try { pt.postMessage(DownMessage.cb(cb, payload)); }
                    catch (Exception ex) { LOG.warning("event watch " + et + ": " + ex.getMessage()); }
                }
            }
        }
        if (!hasIntercept) return;

        for (var entry : intercept.entrySet()) {
            var pluginName = entry.getKey();
            var pt = plugins.apply(pluginName);
            if (pt == null) continue;
            for (var cb : entry.getValue()) {
                String eventId = et + "#" + dispatchSeq.incrementAndGet();
                var pend = SyncCallbackHelper.register(eventId);
                long t0 = System.nanoTime();
                try {
                    pt.postMessage(DownMessage.cb(cb, withEventId(payload, eventId)));
                    long deadline = t0 + timeoutMs * 1_000_000L;
                    // 混合等待：100µs 自旋（排空到任务就重新计时）↔ 100µs park（醒来先排空，
                    // 排到就回到自旋）。完成帧（event.complete）经 task 通道回到本线程，
                    // 必须就地消费，否则每次事件都要等满超时；handler 慢时把 CPU 让出来。
                    AdaptiveWait.until(deadline, pend::isDone, scheduler::drainDuringWait);
                    long elapsedNs = System.nanoTime() - t0;
                    boolean timedOut = !pend.isDone();
                    var s = sink;
                    if (s != null) s.onEvent(new EventMetric(pluginName, et, elapsedNs, timedOut));
                    if (!timedOut && modsApplier != null && pend.getResult() instanceof Map<?, ?> raw) {
                        @SuppressWarnings("unchecked")
                        var mods = (Map<String, Object>) raw;
                        modsApplier.accept(mods);
                    }
                } catch (Exception ex) {
                    LOG.warning("event " + et + ": " + ex.getMessage());
                } finally {
                    SyncCallbackHelper.remove(eventId);
                }
            }
        }
    }

    /** `event.complete {eventId, mods}`：按 eventId 精确完成等待（重复 complete 幂等）。 */
    public void complete(JsonObject p) {
        var key = p.get("eventId").getAsString();
        var modsJson = p.has("mods") && !p.get("mods").isJsonNull() ? p.get("mods").toString() : "{}";
        // 转成普通 Map（JsonObject 不是 Map，dispatch 侧按 Map 读取回写字段）
        var mods = GSON.fromJson(modsJson, Object.class);
        SyncCallbackHelper.complete(key, mods);
    }

    private static Map<String, Object> withEventId(Map<String, Object> data, String eventId) {
        var d = new HashMap<>(data);
        d.put("_eventId", eventId);
        // 规范：监听模式同时携带同值的顶层 eventId（yeow-api 读 `_eventId`，两者都给以兼容手写插件）
        d.put("eventId", eventId);
        return d;
    }
}

