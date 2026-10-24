package yeow.neoforge;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.level.Level;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.entity.player.PlayerEvent;
import net.neoforged.neoforge.event.level.block.BreakBlockEvent;
import yeow.PluginEntity;
import yeow.channel.DownMessage;
import yeow.channel.SyncCallbackHelper;
import yeow.profile.instrumentation.EventMetric;
import yeow.profile.instrumentation.ProfileSink;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.logging.Logger;

/**
 * NeoForge 事件桥（PoC：3 个事件类型）。
 *
 * <p>语义与 Paper 的 {@code EventBridge} 一致（只做最小子集）：
 * <ul>
 *   <li><b>拦截</b>（{@code event.on} / {@code event.manual}）：投递带 {@code _eventId} 的回调，
 *       桥**等待** JS 发回 {@code event.complete}（最多 {@code callback-timeout-event-ms}），
 *       期间调用 {@code scheduler.drainDuringWait()} 让完成帧能被执行；完成后按 {@code cancelled}
 *       回写（仅 {@code blockBreak} 可取消）。</li>
 *   <li><b>订阅</b>（{@code event.subscribe}）：投递后**不等待**、不生成 eventId、不回写。</li>
 * </ul>
 *
 * <p>与 Paper 的差异：NeoForge 的事件类/字段不同，载荷按 Paper 的**同名字段**拼装
 * （{@code player} 为 uuid 字符串、{@code block} 为注册名、{@code world} 为维度路径），
 * 这样同一份 `yeow-api` 代码无需感知平台。未实现的类型注册即告警并忽略（不静默）。
 */
final class NeoForgeEventBridge {
    private static final Logger LOG = Logger.getLogger("Yeow");
    private static final Gson GSON = new Gson();

    /** et → plugin → callbacks（拦截：等待 complete、可回写）。 */
    private final Map<String, Map<String, Set<String>>> subs = new ConcurrentHashMap<>();
    /** et → plugin → callbacks（观察：只读、不等待）。 */
    private final Map<String, Map<String, Set<String>>> watchSubs = new ConcurrentHashMap<>();
    /** 已注册到 NeoForge 事件总线的类型（每个类型一次）。 */
    private final Set<String> registered = ConcurrentHashMap.newKeySet();
    private final AtomicLong dispatchSeq = new AtomicLong();
    private final YeowNeoForge runtime;

    private volatile ProfileSink sink;
    private volatile long timeoutMs = 5000;

    NeoForgeEventBridge(YeowNeoForge runtime) { this.runtime = runtime; }

    void setSink(ProfileSink s) { this.sink = s; }
    void setTimeoutMs(long ms) { this.timeoutMs = Math.max(100, ms); }

    // ── 注册表 ─────────────────────────────────────────────────────

    void subscribe(String plugin, String et, String cbId) {
        add(subs, plugin, et, cbId);
        register(et);
    }

    void subscribeWatch(String plugin, String et, String cbId) {
        add(watchSubs, plugin, et, cbId);
        register(et);
    }

    void unsubscribe(String plugin, String et) {
        remove(subs, plugin, et);
        remove(watchSubs, plugin, et);
    }

    void unsubscribeAll(String plugin) {
        for (var table : java.util.List.of(subs, watchSubs))
            for (var e : table.values()) e.remove(plugin);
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

    /** 把 Yeow 的事件类型挂到 NeoForge 总线（幂等；类型不支持时告警并回滚标记）。 */
    private void register(String et) {
        if (!registered.add(et)) return;
        switch (et) {
            case "playerJoin" -> NeoForge.EVENT_BUS.addListener(this::onPlayerJoin);
            case "playerQuit" -> NeoForge.EVENT_BUS.addListener(this::onPlayerQuit);
            case "blockBreak" -> NeoForge.EVENT_BUS.addListener(this::onBlockBreak);
            default -> {
                registered.remove(et);
                LOG.warning("event type not supported on neoforge (PoC): " + et);
            }
        }
    }

    // ── NeoForge 事件 → Yeow 载荷 ──────────────────────────────────

    private void onPlayerJoin(PlayerEvent.PlayerLoggedInEvent e) {
        var pl = asPlayer(e.getEntity());
        if (pl == null) return;
        var data = new HashMap<String, Object>();
        data.put("player", pl.getUUID().toString());
        // NeoForge 没有可写的 joinMessage（服务端消息由其他模组/原版负责）——保持形状、置空串
        data.put("joinMessage", "");
        dispatch("playerJoin", data, null);
    }

    private void onPlayerQuit(PlayerEvent.PlayerLoggedOutEvent e) {
        var pl = asPlayer(e.getEntity());
        if (pl == null) return;
        var data = new HashMap<String, Object>();
        data.put("player", pl.getUUID().toString());
        data.put("quitMessage", "");
        dispatch("playerQuit", data, null);
    }

    private void onBlockBreak(BreakBlockEvent e) {
        Player player = e.getPlayer();
        if (player == null) return;
        var pos = e.getPos();
        var level = e.getLevel() instanceof Level l ? l : null;
        var data = new LinkedHashMap<String, Object>();
        data.put("player", player.getUUID().toString());
        data.put("block", BuiltInRegistries.BLOCK.getKey(e.getState().getBlock()).toString());
        data.put("x", pos.getX());
        data.put("y", pos.getY());
        data.put("z", pos.getZ());
        data.put("world", level != null ? NeoForgeTasks.levelName(level) : "unknown");
        dispatch("blockBreak", data, mods -> {
            if (Boolean.TRUE.equals(mods.get("cancelled"))) e.setCanceled(true);
        });
    }

    private static Player asPlayer(Object entity) {
        return entity instanceof Player p ? p : null;
    }

    // ── 投递 ───────────────────────────────────────────────────────

    /**
     * 一次事件分发。{@code modsApplier} 仅在「拦截」路径、且 JS 在超时前 complete 时调用。
     */
    private void dispatch(String et, Map<String, Object> data,
                          java.util.function.Consumer<Map<String, Object>> modsApplier) {
        var intercept = subs.get(et);
        var watching = watchSubs.get(et);
        boolean hasIntercept = intercept != null && !intercept.isEmpty();
        boolean hasWatch = watching != null && !watching.isEmpty();
        if (!hasIntercept && !hasWatch) return;

        // 观察者先投递、不等待
        if (hasWatch) {
            for (var entry : watching.entrySet()) {
                var pt = plugin(entry.getKey());
                if (pt == null) continue;
                for (var cb : entry.getValue()) {
                    try { pt.postMessage(DownMessage.cb(cb, data)); }
                    catch (Exception ex) { LOG.warning("event watch " + et + ": " + ex.getMessage()); }
                }
            }
        }
        if (!hasIntercept) return;

        for (var entry : intercept.entrySet()) {
            var pluginName = entry.getKey();
            var pt = plugin(pluginName);
            if (pt == null) continue;
            for (var cb : entry.getValue()) {
                String eventId = et + "#" + dispatchSeq.incrementAndGet();
                var pend = SyncCallbackHelper.register(eventId);
                long t0 = System.nanoTime();
                try {
                    pt.postMessage(DownMessage.cb(cb, withEventId(data, eventId)));
                    long deadline = t0 + timeoutMs * 1_000_000L;
                    while (System.nanoTime() < deadline && !pend.isDone()) {
                        // 事件完成帧（event.complete）经 task 通道回到本线程 —— 必须就地消费，
                        // 否则每次事件都要等满超时（Paper 同款自旋排空）。
                        runtime.scheduler().drainDuringWait();
                        Thread.onSpinWait();
                    }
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

    /** {@code event.complete}：按 eventId 精确完成等待（重复 complete 幂等）。 */
    void complete(JsonObject p) {
        var key = p.get("eventId").getAsString();
        var modsJson = p.has("mods") && !p.get("mods").isJsonNull() ? p.get("mods").toString() : "{}";
        // 转成普通 Map（JsonObject 不是 Map，dispatch 侧按 Map 读取回写字段）
        var mods = GSON.fromJson(modsJson, Object.class);
        SyncCallbackHelper.complete(key, mods);
    }

    private PluginEntity plugin(String name) {
        return runtime.core() != null ? runtime.core().getPlugin(name) : null;
    }

    private static Map<String, Object> withEventId(Map<String, Object> data, String eventId) {
        var d = new HashMap<>(data);
        d.put("_eventId", eventId);
        return d;
    }
}

