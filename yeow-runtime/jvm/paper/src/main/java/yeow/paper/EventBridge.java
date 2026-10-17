package yeow.paper;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.event.*;
import org.bukkit.event.block.*;
import org.bukkit.event.entity.*;
import org.bukkit.event.inventory.*;
import org.bukkit.event.player.*;
import org.bukkit.event.server.ServerCommandEvent;
import org.bukkit.event.server.ServerListPingEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.util.CachedServerIcon;
import com.destroystokyo.paper.event.server.PaperServerListPingEvent;
import yeow.channel.SyncCallbackHelper;
import yeow.profile.instrumentation.EventMetric;
import yeow.profile.instrumentation.ProfileSink;

import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.logging.Logger;

public class EventBridge implements Listener {
    private static final Logger LOG = Logger.getLogger("Yeow");
    static final Gson gson = new Gson();

    private final YeowRuntime runtime;
    /** 事件类型 → 插件 → 该插件的全部**拦截**回调（可修改事件；桥等待 event.complete）。 */
    private final Map<String, Map<String, Set<String>>> subs = new ConcurrentHashMap<>();
    /** 事件类型 → 插件 → 该插件的全部**观察**回调（只读；桥**不等待**）。 */
    private final Map<String, Map<String, Set<String>>> watchSubs = new ConcurrentHashMap<>();
    /** permissionCheck 订阅：插件 → 回调集合（Yeow 生态权限检查拦截，非 Bukkit 事件）。 */
    private final Map<String, Set<String>> permSubs = new ConcurrentHashMap<>();
    private final java.util.concurrent.atomic.AtomicLong permSeq = new java.util.concurrent.atomic.AtomicLong();
    /** 事件类型 → 是否已注册 Bukkit 监听器（生命周期 = EventBridge，一经注册永久保留）。 */
    private final Map<String, Boolean> reg = new ConcurrentHashMap<>();
    /** 每次 dispatch 的唯一 id 生成器：pend key 用 eventId 而非 cbId--
     *  同一 cbId 并发/连续触发多次事件时（如 serverPing 多连接同时 ping），
     *  register(cbId) 会互相覆盖，先注册的 pend 永不完成 → 间歇性 event.timeout。
     *  每次 dispatch 独立 eventId，事件完成（event.complete）回传 eventId 精确匹配。 */
    private final java.util.concurrent.atomic.AtomicLong dispatchSeq = new java.util.concurrent.atomic.AtomicLong();
    private volatile ProfileSink sink;
    private volatile long timeoutMs = 5000;

    public void setSink(ProfileSink s) { this.sink = s; }
    public void setTimeoutMs(long ms) { this.timeoutMs = Math.max(100, ms); }

    static final Map<String, Class<? extends Event>> EVENTS = new LinkedHashMap<>();
    static {
        EVENTS.put("playerJoin", PlayerJoinEvent.class);
        EVENTS.put("playerQuit", PlayerQuitEvent.class);
        EVENTS.put("playerChat", AsyncPlayerChatEvent.class);
        EVENTS.put("playerMove", PlayerMoveEvent.class);
        EVENTS.put("playerInteract", PlayerInteractEvent.class);
        EVENTS.put("playerCommand", PlayerCommandPreprocessEvent.class);
        EVENTS.put("playerDeath", PlayerDeathEvent.class);
        EVENTS.put("playerRespawn", PlayerRespawnEvent.class);
        EVENTS.put("playerTeleport", PlayerTeleportEvent.class);
        EVENTS.put("playerItemConsume", PlayerItemConsumeEvent.class);
        EVENTS.put("playerDropItem", PlayerDropItemEvent.class);
        EVENTS.put("playerPickupItem", PlayerPickupItemEvent.class);
        EVENTS.put("playerBucketFill", PlayerBucketFillEvent.class);
        EVENTS.put("playerBucketEmpty", PlayerBucketEmptyEvent.class);
        EVENTS.put("playerExpChange", PlayerExpChangeEvent.class);
        EVENTS.put("playerLevelChange", PlayerLevelChangeEvent.class);
        EVENTS.put("playerGameModeChange", PlayerGameModeChangeEvent.class);
        EVENTS.put("playerAdvancementDone", PlayerAdvancementDoneEvent.class);
        EVENTS.put("playerToggleSneak", PlayerToggleSneakEvent.class);
        EVENTS.put("playerToggleFlight", PlayerToggleFlightEvent.class);
        EVENTS.put("foodLevelChange", FoodLevelChangeEvent.class);
        EVENTS.put("entityDamage", EntityDamageEvent.class);
        EVENTS.put("entityDeath", EntityDeathEvent.class);
        EVENTS.put("entitySpawn", EntitySpawnEvent.class);
        EVENTS.put("entityExplode", EntityExplodeEvent.class);
        EVENTS.put("entityRegainHealth", EntityRegainHealthEvent.class);
        EVENTS.put("entityTarget", EntityTargetLivingEntityEvent.class);
        EVENTS.put("projectileLaunch", ProjectileLaunchEvent.class);
        EVENTS.put("projectileHit", ProjectileHitEvent.class);
        EVENTS.put("blockBreak", BlockBreakEvent.class);
        EVENTS.put("blockPlace", BlockPlaceEvent.class);
        EVENTS.put("blockFade", BlockFadeEvent.class);
        EVENTS.put("blockGrow", BlockGrowEvent.class);
        EVENTS.put("blockSpread", BlockSpreadEvent.class);
        EVENTS.put("blockExplode", BlockExplodeEvent.class);
        EVENTS.put("inventoryOpen", InventoryOpenEvent.class);
        EVENTS.put("inventoryClose", InventoryCloseEvent.class);
        EVENTS.put("serverPing", ServerListPingEvent.class);
        EVENTS.put("serverCommand", ServerCommandEvent.class);
        EVENTS.put("inventoryClick", InventoryClickEvent.class);
        EVENTS.put("playerResourcePackStatus", PlayerResourcePackStatusEvent.class);
    }

    public EventBridge(YeowRuntime rt) { this.runtime = rt; }

    /** 注册**拦截**回调：可修改/取消事件；事件桥会等待其 `event.complete`。 */
    public void subscribe(String plugin, String et, String cbId) {
        add(subs, plugin, et, cbId);
        ensureListener(et);
    }

    /** 注册**观察**回调：只读；投递后**不等待**（不生成 eventId、不应用回写）。 */
    public void subscribeWatch(String plugin, String et, String cbId) {
        add(watchSubs, plugin, et, cbId);
        ensureListener(et);
    }

    private static void add(Map<String, Map<String, Set<String>>> table, String plugin, String et, String cbId) {
        table.computeIfAbsent(et, k -> new ConcurrentHashMap<>())
            .computeIfAbsent(plugin, k -> ConcurrentHashMap.newKeySet())
            .add(cbId);
    }

    /** 注册 Bukkit 监听器（每个事件类型一次；幂等）。 */
    private void ensureListener(String et) {
        var c = EVENTS.get(et); if (c == null) { LOG.warning("Unknown event: " + et); return; }
        // 监听器一经注册永久保留（reg 只作去重标记，绝不在 unsubscribe 时移除）--
        // Bukkit 无法注销匿名监听器，若热重载后重新注册会累积多个监听器，
        // callEvent 会串行调用每个监听器（每个都走一遍完整超时等待），
        // 死循环插件场景下 N 个监听器 = N × 5s 阻塞主线程。
        // dispatch() 开头已对空订阅短路，空订阅时监听器零开销。
        if (reg.putIfAbsent(et, true) == null) {
            // 死亡事件合并注册（对齐 Folia 侧）：PlayerDeathEvent 继承 EntityDeathEvent——
            // 部分 Folia 系 build 的事件分发会把纯 EntityDeathEvent（怪物死亡）投递给注册为
            // PlayerDeathEvent 的监听器（PlayerDeath 幽灵触发的**平台侧根因**，见 changelog 2026-08-14）。
            // 合并为一个 EntityDeathEvent 监听器 + instanceof 分流：玩家死亡 → playerDeath，
            // 其他实体 → entityDeath。两个 et 都记入 reg，防重复注册（同一死亡事件双投递）。
            if (et.equals("playerDeath") || et.equals("entityDeath")) {
                reg.put("entityDeath", true);
                reg.put("playerDeath", true);
                Bukkit.getPluginManager().registerEvent(EntityDeathEvent.class, this, EventPriority.NORMAL, (l, e) -> {
                    var ev = (Event) e;
                    dispatch(ev, ev instanceof PlayerDeathEvent ? "playerDeath" : "entityDeath");
                }, runtime);
                return;
            }
            // AsyncPlayerChatEvent fires on a Netty thread - hop to the main thread before dispatching,
            // because dispatch() runs the scheduler tick (Bukkit API must stay on the main thread).
            // ServerListPingEvent 也在 Netty 线程触发，但**必须同步 dispatch（不 hop）**：
            // Paper 的 ping 处理同步等待事件返回后才构建响应--hop 到主线程是异步的，
            // callEvent 立即返回，响应在 dispatch 修改事件字段之前就已构建，mods（motd/icon 等）永远不生效。
            // Netty 线程自旋等待期间不调 pump--event.complete 由主线程的正常 pump（runTaskTimer mainTickPump）执行。
            var async = AsyncPlayerChatEvent.class.isAssignableFrom(c);
            Bukkit.getPluginManager().registerEvent(c, this, EventPriority.NORMAL, (l, e) -> {
                var ev = (Event) e;
                // **兄弟事件守卫**：Bukkit 的 HandlerList 按"声明类"共享——`ProjectileLaunchEvent` /
                // `CreatureSpawnEvent` / `ItemSpawnEvent` 等子类没有各自的 getHandlerList()，整个
                // EntitySpawnEvent 家族共用同一个 HandlerList，为其中一个注册监听器会收到兄弟事件
                //（反之亦然）。这类事件必须在入口按注册类型静默丢弃：否则每个刷怪/掉落物都会走一遍
                // dispatch + 有效性告警。（playerTeleport/playerMove 同理：子类缺 HandlerList 时共享。）
                if (!c.isInstance(ev)) return;
                if (async && !Bukkit.isPrimaryThread()) {
                    try { Bukkit.getScheduler().runTask(runtime, () -> dispatch(ev, et)); }
                    catch (Exception ignored) { dispatch(ev, et); }
                } else {
                    dispatch(ev, et);
                }
            }, runtime);
        }
    }
    public void unsubscribe(String plugin, String et) {
        var s = subs.get(et);
        if (s != null) s.remove(plugin);
        var w = watchSubs.get(et);
        if (w != null) w.remove(plugin);
    }

    public void unsubscribeAll(String plugin) {
        subs.forEach((et, s) -> s.remove(plugin));
        watchSubs.forEach((et, s) -> s.remove(plugin));
        permSubs.remove(plugin);
    }

    public void subscribePermissionCheck(String plugin, String cbId) {
        permSubs.computeIfAbsent(plugin, k -> ConcurrentHashMap.newKeySet()).add(cbId);
    }

    public void unsubscribePermissionCheck(String plugin) {
        permSubs.remove(plugin);
    }

    /**
     * Yeow 生态权限检查：触发 `permissionCheck` 事件--**仅 Yeow 生态内**（
     * `player.hasPermission` 任务与 Yeow 插件注册命令的执行检查）触发；
     * 其他 Java 插件的 hasPermission / 命令执行不会经过此检查。
     *
     * handler 返回 `{ "allowed": <bool> }` 决定结果；不返回视为未处理。
     * 多个 handler 返回结果冲突时**以最后一个返回的为准**（不保证执行顺序）。
     *
     * @return null = 无 Yeow 插件处理（调用方回退 Bukkit hasPermission）；否则为最终结果
     */
    public Boolean checkPermission(String target, String node) {
        if (permSubs.isEmpty()) return null;
        var active = new java.util.HashMap<String, Set<String>>();
        for (var e : permSubs.entrySet()) {
            if (e.getValue() != null && !e.getValue().isEmpty()) active.put(e.getKey(), e.getValue());
        }
        if (active.isEmpty()) return null;
        int total = 0;
        for (var s : active.values()) total += s.size();
        var latch = new CountDownLatch(total);
        // permission 对象（含节点默认值）随事件投递
        var permObj = new java.util.LinkedHashMap<String, Object>();
        permObj.put("node", node);
        var rt = YeowRuntime.inst();
        var def = rt != null ? rt.getPermissionRegistry().defaultOf(node) : null;
        if (def != null) permObj.put("default", def);
        var data = Map.of("target", target, "node", node, "permission", permObj);
        var cbToEvent = new HashMap<String, String>();
        boolean primary = Bukkit.isPrimaryThread();
        for (var entry : active.entrySet()) {
            var pt = runtime.getPlugin(entry.getKey());
            if (pt == null) { for (var cb : entry.getValue()) latch.countDown(); continue; }
            for (var cb : entry.getValue()) {
                var eventId = "perm#" + permSeq.incrementAndGet();
                cbToEvent.put(entry.getKey() + "\u0000" + cb, eventId);
                SyncCallbackHelper.register(eventId, latch::countDown);
                // 事件数据携带 _eventId（_eventId 契约）：JS 侧 event.complete 原样回传精确匹配
                var r = new java.util.HashMap<>(data);
                r.put("_eventId", eventId);
                try {
                    pt.postMessage(eventEnvelope(cb, r));
                } catch (Exception ex) {
                    // 投递失败：完成 latch 并移除 pend，防止注册表泄漏
                    latch.countDown();
                    SyncCallbackHelper.remove(eventId);
                }
            }
        }
        var deadline = System.nanoTime() + timeoutMs * 1_000_000;
        while (System.nanoTime() < deadline && latch.getCount() > 0) {
            // 与事件派发同款无预算排空：等待期间消费调度器队列，保证 permissionCheck
            // 的 event.complete 能在超时前执行。超时遵循普通事件配置（默认 5s）。
            if (primary) runtime.getScheduler().drainDuringWait();
            Thread.onSpinWait();
        }
        Boolean result = null;
        for (var entry : active.entrySet()) {
            for (var cb : entry.getValue()) {
                var eventId = cbToEvent.get(entry.getKey() + "\u0000" + cb);
                var r = SyncCallbackHelper.waitFor(eventId, 0);
                if (r instanceof Map<?,?> m && m.get("allowed") instanceof Boolean b) {
                    result = b; // 最后返回的为准
                }
                SyncCallbackHelper.remove(eventId);
            }
        }
        return result;
    }

    void dispatch(Event ev, String et) {
        // 类型守卫（TODO[ghost] 根因修复）：et 必须与事件实际类型匹配——防止平台分发串扰把
        // 纯 EntityDeathEvent 投进 playerDeath（此前 eventData 强转失败被吞 → 残废载荷
        // {"_cancellable":true} 照常投递 JS = PlayerDeath 幽灵触发）。合并监听器已按
        // instanceof 分流，这里兜底。
        var cls = EVENTS.get(et);
        if (cls != null && !cls.isInstance(ev)) {
            LOG.warning("[EventValidity] Dropped " + et + " dispatch: event class " + ev.getClass().getSimpleName()
                + " mismatch (expected " + cls.getSimpleName() + ")");
            return;
        }
        var intercept = subs.get(et);
        var watch = watchSubs.get(et);
        var active = new java.util.HashMap<String, Set<String>>();
        if (intercept != null) {
            for (var e : intercept.entrySet()) {
                if (e.getValue() != null && !e.getValue().isEmpty()) active.put(e.getKey(), e.getValue());
            }
        }
        var watching = watch != null ? watch : Map.<String, Set<String>>of();
        if (active.isEmpty() && watching.isEmpty()) return;
        var data = eventData(ev, et); if (data == null) return;
        // TODO[ghost] 权宜之计：载荷与事件类型不匹配视为无效事件，Java 侧丢弃（见 validEventData）。
        // 被过滤即告警（含载荷）——幽灵事件的现场记录，供后续根因排查。
        if (!validEventData(et, data)) {
            LOG.warning("[EventValidity] Dropped invalid " + et + " dispatch: " + gson.toJson(data));
            return;
        }

        // **观察者先投递、且不等待**：它们不能修改事件，桥也不必为它们自旋/等 event.complete。
        // （拦截者仍走下面的等待路径）
        if (!watching.isEmpty()) dispatchWatchers(et, watching, data);
        if (active.isEmpty()) return;

        if (runtime.getYeowConfig().concurrentEvents())
            dispatchConcurrent(ev, et, active, data);
        else
            dispatchSerial(ev, et, active, data);
    }

    /** 为一次 dispatch（一个插件的单个回调）生成唯一 pend key。 */
    private String newEventId(String et) {
        return et + "#" + dispatchSeq.incrementAndGet();
    }

    /**
     * Component → Message 对象（协议层可翻译组件载荷）：
     * 可翻译组件 → `{ "key", "args", "text" }`（key 本地化 + text 纯文本兜底，同时传递）；
     * 否则 → `{ "text" }`。null → null。
     *
     * args()/arguments() 通过反射获取——Adventure 4.20+ 将 args() 改为基于
     * ComponentLike.asComponents() 转换（对 TranslationArgument 列表返回空），
     * 实际数据在 arguments() 中；旧版 args() 直接返回 Component 列表。
     * 先尝试 args()（旧版行为），空列表则 fallback arguments()（4.20+）。
     */
    private static java.lang.reflect.Method TC_ARGS, TC_ARGUMENTS;
    private static final net.kyori.adventure.text.serializer.plain.PlainTextComponentSerializer PLAIN = net.kyori.adventure.text.serializer.plain.PlainTextComponentSerializer.plainText();
    static {
        try { TC_ARGS = net.kyori.adventure.text.TranslatableComponent.class.getMethod("args"); } catch (Exception ignored) {}
        try { TC_ARGUMENTS = net.kyori.adventure.text.TranslatableComponent.class.getMethod("arguments"); } catch (Exception ignored) {}
    }

    private static java.util.List<String> resolveArgs(net.kyori.adventure.text.TranslatableComponent tc) {
        // 尝试旧版 args()（返回 List<Component>）
        try {
            if (TC_ARGS != null) {
                var raw = TC_ARGS.invoke(tc);
                if (raw instanceof java.util.List<?> list && !list.isEmpty()) {
                    var out = new java.util.ArrayList<String>();
                    for (var a : list) {
                        if (a instanceof net.kyori.adventure.text.Component comp) out.add(PLAIN.serialize(comp));
                        else if (a != null) out.add(a.toString());
                    }
                    return out;
                }
            }
        } catch (Exception ignored) {}
        // Fallback: 4.20+ arguments()（返回 List<TranslationArgument>）
        try {
            if (TC_ARGUMENTS != null) {
                var raw = TC_ARGUMENTS.invoke(tc);
                if (raw instanceof java.util.List<?> list) {
                    var out = new java.util.ArrayList<String>();
                    for (var a : list) {
                        var val = a instanceof net.kyori.adventure.text.TranslationArgument ta ? ta.value() : a;
                        if (val instanceof net.kyori.adventure.text.Component comp) out.add(PLAIN.serialize(comp));
                        else if (val instanceof net.kyori.adventure.text.ComponentLike cl) out.add(PLAIN.serialize(cl.asComponent()));
                        else if (val != null) out.add(val.toString());
                    }
                    return out;
                }
            }
        } catch (Exception ignored) {}
        return java.util.List.of();
    }

    static Object componentToMessage(net.kyori.adventure.text.Component c) {
        if (c == null) return null;
        var text = TextUtil.toLegacy(c);
        if (c instanceof net.kyori.adventure.text.TranslatableComponent tc) {
            return Map.of("key", tc.key(), "args", resolveArgs(tc), "text", text);
        }
        return Map.of("text", text);
    }

    /** 死亡消息方法（反射）：Bukkit 的 `getDeathMessage()` 返回 String（已格式化文本，翻译 key 丢失）；
     *  Paper 的 `deathMessage()` 返回 Component（可翻译组件）--优先使用后者。 */
    private static java.lang.reflect.Method DEATH_MESSAGE_COMPONENT;
    private static java.lang.reflect.Method DEATH_MESSAGE_STRING;
    static {
        try { DEATH_MESSAGE_COMPONENT = PlayerDeathEvent.class.getMethod("deathMessage"); } catch (Exception ignored) {}
        try { DEATH_MESSAGE_STRING = PlayerDeathEvent.class.getMethod("getDeathMessage"); } catch (Exception ignored) {}
    }

    /** 读取死亡消息为 Component：优先 `deathMessage()`（Component，可翻译 key 完整）；
     *  回退 `getDeathMessage()`（String，按文本解析）。 */
    private static net.kyori.adventure.text.Component deathMessageComponent(PlayerDeathEvent e) {
        try {
            if (DEATH_MESSAGE_COMPONENT != null) {
                var r = DEATH_MESSAGE_COMPONENT.invoke(e);
                if (r instanceof net.kyori.adventure.text.Component c) return c;
            }
            if (DEATH_MESSAGE_STRING != null) {
                var r = DEATH_MESSAGE_STRING.invoke(e);
                if (r != null) return TextUtil.parse(String.valueOf(r));
            }
        } catch (Exception ignored) {}
        return null;
    }

    /** 事件数据副本 + eventId（经 r 传给 JS，event.complete 原样回传匹配 pend）。 */
    private Map<String, Object> withEventId(Map<String, Object> data, String eventId) {
        var d = new java.util.HashMap<String, Object>(data);
        d.put("_eventId", eventId);
        return d;
    }

    /**
     * Java→JS 事件回调消息（含 eventId）：返回原始对象，由 JS 线程编码为二进制
     * （越界/不支持时回退 JSON）。LinkedHashMap 允许 null 值（Map.of 会 NPE）。
     */
    /** 事件/补全回调下行帧：统一为 {@link yeow.channel.DownMessage}（{@code (t,p,r)}）。 */
    private static yeow.channel.DownMessage eventEnvelope(String cb, Object r) {
        return yeow.channel.DownMessage.cb(cb, r);
    }

    private void dispatchSerial(Event ev, String et, Map<String, Set<String>> pluginMap, Map<String,Object> data) {
        for (var entry : pluginMap.entrySet()) {
            var pn = entry.getKey();
            var pt = runtime.getPlugin(pn); if (pt == null) continue;
            for (var cb : entry.getValue()) {
                String eventId = null;
                try {
                    long t0 = System.nanoTime();
                    eventId = newEventId(et);
                    var pend = SyncCallbackHelper.register(eventId);
                    pt.postMessage(eventEnvelope(cb, withEventId(data, eventId)));
                    long timeout = timeoutMs;
                    var deadline = System.nanoTime() + timeout * 1_000_000;
                    boolean primary = Bukkit.isPrimaryThread();
                    while (System.nanoTime() < deadline && !pend.isDone()) {
                        // 仅主线程 dispatch 时消费调度器任务（无预算排空：event.complete 等
                        // 事件完成任务不被 tick 预算饿死--繁忙时 tick 的 HIGH 配额会占满预算，
                        // 导致事件完成任务排不到、事件 5s 超时）；
                        // 非主线程（如 serverPing 的 Netty 线程）纯自旋等待--
                        // 事件完成由主线程的正常 tick 执行，Netty 线程不能执行 Bukkit API。
                        if (primary) runtime.getScheduler().drainDuringWait();
                        Thread.onSpinWait();
                    }
                    long elapsedNs = System.nanoTime() - t0;
                    boolean timedOut = !pend.isDone();
                    ProfileSink s = sink;
                    if (s != null) s.onEvent(new EventMetric(pn, et, elapsedNs, timedOut));
                    if (pend.isDone() && pend.getResult() instanceof Map<?,?> m)
                        applyMods(ev, m);
                } catch (Exception e) { LOG.warning("Event: " + e.getMessage()); }
                finally { if (eventId != null) SyncCallbackHelper.remove(eventId); }
            }
        }
    }

    /**
     * 观察者投递：**只发不等待**——不生成 eventId、不注册 pend、不应用回写（applyMods）。
     * 观察者因此不会让游戏线程自旋，也不会把事件拖到 5s 超时。
     */
    private void dispatchWatchers(String et, Map<String, Set<String>> watchMap, Map<String, Object> data) {
        for (var entry : watchMap.entrySet()) {
            var pt = runtime.getPlugin(entry.getKey());
            if (pt == null) continue;
            for (var cb : entry.getValue()) {
                try {
                    pt.postMessage(yeow.channel.DownMessage.cb(cb, data));
                } catch (Exception e) {
                    LOG.warning("Event watch: " + e.getMessage());
                }
            }
        }
    }

    private void dispatchConcurrent(Event ev, String et, Map<String, Set<String>> pluginMap, Map<String,Object> data) {
        int total = 0;
        for (var set : pluginMap.values()) total += set.size();
        if (total == 0) return;
        var latch = new CountDownLatch(total);
        long t0 = System.nanoTime();
        var startNs = new HashMap<String, Long>();
        // cb → eventId。注意：不同插件的独立 JS 上下文 cbId 各自从 cb_1 计数，
        // 可能同名（如都是 cb_2）--key 必须含插件名，否则跨插件覆盖导致
        // waitFor 错位（误判超时）与 pend 泄漏。
        var cbToDispatch = new HashMap<String, String>();
        for (var entry : pluginMap.entrySet()) {
            var pn = entry.getKey();
            var pt = runtime.getPlugin(pn);
            if (pt == null) { for (var cb : entry.getValue()) latch.countDown(); continue; }
            for (var cb : entry.getValue()) {
                var eventId = newEventId(et);
                cbToDispatch.put(pn + "\u0000" + cb, eventId);
                startNs.put(eventId, System.nanoTime());
                SyncCallbackHelper.register(eventId, latch::countDown);
                try {
                    pt.postMessage(eventEnvelope(cb, withEventId(data, eventId)));
                } catch (Exception ex) {
                    // 投递失败：完成 latch 并移除 pend，防止注册表泄漏
                    latch.countDown();
                    SyncCallbackHelper.remove(eventId);
                }
            }
        }
        long timeout = timeoutMs;
        var deadline = System.nanoTime() + timeout * 1_000_000;
        boolean primary = Bukkit.isPrimaryThread();
        while (System.nanoTime() < deadline && latch.getCount() > 0) {
            // 无预算排空（同 dispatchSerial）：event.complete 不被 tick 预算饿死；
            // 非主线程纯自旋（主线程正常 tick 处理 event.complete）。
            if (primary) runtime.getScheduler().drainDuringWait();
            Thread.onSpinWait();
        }
        long now = System.nanoTime();
        boolean cancelled = false;
        String motd = null, iconBase64 = null;
        Integer maxPlayers = null, numPlayers = null;
        for (var entry : pluginMap.entrySet()) {
            for (var cb : entry.getValue()) {
                var eventId = cbToDispatch.get(entry.getKey() + "\u0000" + cb);
                var r = SyncCallbackHelper.waitFor(eventId, 0);
                if (r instanceof Map<?,?> m) {
                    // 通用事件字段回写（applyMods，与 dispatchSerial 一致的 setter 语义）：
                    // 仅排除并发聚合专用字段（cancelled/motd/icon/maxPlayers/numPlayers）——
                    // 它们由下方聚合逻辑单独处理（cancelled 按"任一取消即取消"、serverPing 按最后写入）。
                    // 修复：并发模式此前不应用 applyMods → deathMessage/joinMessage/聊天 format 等
                    // 字段回写全部静默失效。
                    var mods = new java.util.HashMap<Object, Object>(m);
                    mods.remove("cancelled"); mods.remove("motd"); mods.remove("icon");
                    mods.remove("maxPlayers"); mods.remove("numPlayers");
                    if (!mods.isEmpty()) applyMods(ev, mods);
                    if (Boolean.TRUE.equals(m.get("cancelled")))
                        cancelled = true;
                    if (m.containsKey("motd"))
                        motd = TextUtil.toLegacy(TextUtil.parse(String.valueOf(m.get("motd"))));
                    if (m.containsKey("maxPlayers"))
                        maxPlayers = ((Number) m.get("maxPlayers")).intValue();
                    if (m.containsKey("numPlayers"))
                        numPlayers = ((Number) m.get("numPlayers")).intValue();
                    if (m.containsKey("icon"))
                        iconBase64 = String.valueOf(m.get("icon"));
                }
                long start = startNs.getOrDefault(eventId, t0);
                ProfileSink s = sink;
                if (s != null) s.onEvent(new EventMetric(entry.getKey(), et, now - start, r == null));
                SyncCallbackHelper.remove(eventId);
            }
        }
        if (cancelled && ev instanceof Cancellable c) c.setCancelled(true);
        if (ev instanceof PaperServerListPingEvent p) {
            if (motd != null) p.setMotd(motd);
            if (maxPlayers != null) p.setMaxPlayers(maxPlayers);
            if (numPlayers != null) p.setNumPlayers(numPlayers);
            if (iconBase64 != null) {
                var icon = loadPingIcon(iconBase64);
                if (icon != null) p.setServerIcon(icon);
            }
        }
    }

    @SuppressWarnings("unchecked")
    void applyMods(Event ev, Map<?,?> m) {
        if (m.containsKey("cancelled") && ev instanceof Cancellable c)
            c.setCancelled(Boolean.TRUE.equals(m.get("cancelled")));
        // 玩家事件（常用稳定字段；偏门/无 setter 的字段不回写）
        if (m.containsKey("joinMessage") && ev instanceof PlayerJoinEvent e)
            e.setJoinMessage(str(m.get("joinMessage")));
        if (m.containsKey("quitMessage") && ev instanceof PlayerQuitEvent e)
            e.setQuitMessage(str(m.get("quitMessage")));
        if (m.containsKey("message") && ev instanceof AsyncPlayerChatEvent e)
            e.setMessage(str(m.get("message")));
        if (m.containsKey("format") && ev instanceof AsyncPlayerChatEvent e)
            e.setFormat(str(m.get("format")));
        if (m.containsKey("message") && ev instanceof PlayerCommandPreprocessEvent e)
            e.setMessage(str(m.get("message")));
        // playerTeleport 继承 PlayerMoveEvent——同一分支覆盖两事件的 `to`（from/cause 只读）
        if (m.containsKey("to") && ev instanceof PlayerMoveEvent e) {
            var l = loc(m.get("to"), e.getTo());
            if (l != null) e.setTo(l);
        }
        if (m.containsKey("respawnLocation") && ev instanceof PlayerRespawnEvent e) {
            var l = loc(m.get("respawnLocation"), e.getRespawnLocation());
            if (l != null) e.setRespawnLocation(l);
        }
        // playerDeath 死亡消息回写：Message 对象（{key,args}/{text}）或字符串
        if (m.containsKey("deathMessage") && ev instanceof PlayerDeathEvent d) {
            var dm = m.get("deathMessage");
            if (dm instanceof Map<?, ?> mm) d.deathMessage(TextUtil.parseMessage(gson.toJsonTree(mm)));
            else if (dm != null) d.deathMessage(TextUtil.parse(String.valueOf(dm)));
        }
        if (m.containsKey("newFoodLevel") && ev instanceof FoodLevelChangeEvent e)
            e.setFoodLevel(((Number) m.get("newFoodLevel")).intValue());
        // 实体事件
        if (m.containsKey("damage") && ev instanceof EntityDamageEvent e)
            e.setDamage(((Number) m.get("damage")).doubleValue());
        if (m.containsKey("amount") && ev instanceof EntityRegainHealthEvent e)
            e.setAmount(((Number) m.get("amount")).doubleValue());
        if (m.containsKey("target") && ev instanceof EntityTargetEvent e) {
            var t = m.get("target");
            if (t instanceof String s && !s.isEmpty()) {
                try { e.setTarget(Bukkit.getEntity(java.util.UUID.fromString(s))); }
                catch (Exception ignored) {}
            } else {
                e.setTarget(null); // 清除目标
            }
        }
        // 背包点击（物品锁定/替换）
        if (m.containsKey("clickedItem") && ev instanceof InventoryClickEvent e) {
            var it = item(m.get("clickedItem"), 1);
            if (it != null) e.setCurrentItem(it);
        }
        if (m.containsKey("cursorItem") && ev instanceof InventoryClickEvent e) {
            var it = item(m.get("cursorItem"), 0);
            if (it != null) e.setCursor(it);
        }
        if (ev instanceof PaperServerListPingEvent p) {
            if (m.containsKey("motd"))
                p.setMotd(TextUtil.toLegacy(TextUtil.parse(String.valueOf(m.get("motd")))));
            if (m.containsKey("maxPlayers"))
                p.setMaxPlayers(((Number) m.get("maxPlayers")).intValue());
            if (m.containsKey("numPlayers"))
                p.setNumPlayers(((Number) m.get("numPlayers")).intValue());
            if (m.containsKey("icon")) {
                var icon = loadPingIcon(String.valueOf(m.get("icon")));
                if (icon != null) p.setServerIcon(icon);
            }
        }
    }

    private static String str(Object v) { return v == null ? null : String.valueOf(v); }

    /** 回写 Location：{x,y,z,yaw?,pitch?,world?}；world 缺失时回退事件当前世界。 */
    private static Location loc(Object v, Location fallback) {
        if (!(v instanceof Map<?, ?> mm)) return null;
        try {
            var world = mm.containsKey("world") && mm.get("world") != null
                ? Bukkit.getWorld(String.valueOf(mm.get("world")))
                : (fallback != null ? fallback.getWorld() : null);
            if (world == null) return null;
            double x = ((Number) mm.get("x")).doubleValue();
            double y = ((Number) mm.get("y")).doubleValue();
            double z = ((Number) mm.get("z")).doubleValue();
            float yaw = mm.containsKey("yaw") && mm.get("yaw") != null
                ? ((Number) mm.get("yaw")).floatValue() : (fallback != null ? fallback.getYaw() : 0f);
            float pitch = mm.containsKey("pitch") && mm.get("pitch") != null
                ? ((Number) mm.get("pitch")).floatValue() : (fallback != null ? fallback.getPitch() : 0f);
            return new Location(world, x, y, z, yaw, pitch);
        } catch (Exception e) { return null; }
    }

    /** 回写物品：{type, amount?}（inventoryClick 的 clickedItem/cursorItem 数据形状）。 */
    private static ItemStack item(Object v, int defAmount) {
        if (!(v instanceof Map<?, ?> mm)) return null;
        try {
            var mat = Material.matchMaterial(String.valueOf(mm.get("type")));
            if (mat == null) return null;
            int amount = mm.containsKey("amount") && mm.get("amount") != null
                ? Math.max(0, ((Number) mm.get("amount")).intValue())
                : defAmount;
            return new ItemStack(mat, amount);
        } catch (Exception e) { return null; }
    }

    /** 将 base64 PNG 解码为服务器列表图标（自动缩放至 64×64；失败返回 null，保持原图标）。 */
    static CachedServerIcon loadPingIcon(String base64) {
        try {
            var img = ImageIO.read(new ByteArrayInputStream(Base64.getDecoder().decode(base64)));
            if (img == null) return null;
            if (img.getWidth() != 64 || img.getHeight() != 64) {
                var scaled = new java.awt.image.BufferedImage(64, 64, java.awt.image.BufferedImage.TYPE_INT_ARGB);
                var g = scaled.createGraphics();
                g.setRenderingHint(java.awt.RenderingHints.KEY_INTERPOLATION, java.awt.RenderingHints.VALUE_INTERPOLATION_BILINEAR);
                g.drawImage(img, 0, 0, 64, 64, null);
                g.dispose();
                img = scaled;
            }
            return Bukkit.getServer().loadServerIcon(img);
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * 版本兼容：取 InventoryView 标题。
     *
     * <p>{@code org.bukkit.inventory.InventoryView} 在 1.20.4+ 是接口、更早是类；直接写
     * {@code e.getView().getTitle()} 会编译出 {@code invokeinterface}，旧版抛
     * {@code IncompatibleClassChangeError: Found class org.bukkit.inventory.InventoryView, but interface was expected}
     * （实测 1.18.2 / 1.19.4 / 1.20.4）。这里改为反射调用，避免对 InventoryView 的编译期方法分派。
     */
    private static Object viewTitle(Object view) {
        if (view == null) return null;
        try {
            return view.getClass().getMethod("getTitle").invoke(view);
        } catch (ReflectiveOperationException e) {
            return null;
        }
    }

    Map<String,Object> eventData(Event ev, String type) {
        var m = new HashMap<String,Object>();
        m.put("_cancellable", ev instanceof Cancellable);
        try { switch (type) {
            case "playerJoin":{ var e=(PlayerJoinEvent)ev; putP(m,e.getPlayer()); m.put("joinMessage",e.getJoinMessage()); break; }
            case "playerQuit":{ var e=(PlayerQuitEvent)ev; putP(m,e.getPlayer()); m.put("quitMessage",e.getQuitMessage()); break; }
            case "playerChat":{ var e=(AsyncPlayerChatEvent)ev; putP(m,e.getPlayer()); m.put("message",e.getMessage()); m.put("format",e.getFormat()); break; }
            case "playerMove":{ var e=(PlayerMoveEvent)ev; putP(m,e.getPlayer()); m.put("from",pos(e.getFrom())); m.put("to",pos(e.getTo())); break; }
            case "playerInteract":{ var e=(PlayerInteractEvent)ev; putP(m,e.getPlayer()); m.put("action",e.getAction().name());
                m.put("material",e.getMaterial()!=null?e.getMaterial().getKey().toString():null);
                if(e.getClickedBlock()!=null){var b=e.getClickedBlock();m.put("block",Map.of("x",b.getX(),"y",b.getY(),"z",b.getZ(),"type",b.getType().getKey().toString(),"world",b.getWorld().getName()));} break; }
            case "playerCommand":{ var e=(PlayerCommandPreprocessEvent)ev; putP(m,e.getPlayer()); m.put("message",e.getMessage()); break; }
            case "playerDeath":{ var e=(PlayerDeathEvent)ev; putP(m,e.getPlayer());
                // 死亡消息：Message 对象--key/args 可翻译组件（如有）+ text 纯文本兜底，两者同时传递
                m.put("deathMessage", componentToMessage(deathMessageComponent(e)));
                m.put("deathType",e.getDamageSource()!=null?e.getDamageSource().getDamageType().getKey().toString():"UNKNOWN"); break; }
            case "playerRespawn":{ var e=(PlayerRespawnEvent)ev; putP(m,e.getPlayer()); m.put("respawnLocation",pos(e.getRespawnLocation())); break; }
            case "playerDropItem":{ var e=(PlayerDropItemEvent)ev; putP(m,e.getPlayer());
                m.put("itemType",e.getItemDrop().getItemStack().getType().getKey().toString()); m.put("amount",e.getItemDrop().getItemStack().getAmount()); break; }
            case "playerPickupItem":{ var e=(PlayerPickupItemEvent)ev; putP(m,e.getPlayer());
                m.put("itemType",e.getItem().getItemStack().getType().getKey().toString()); m.put("amount",e.getItem().getItemStack().getAmount()); break; }
            case "playerBucketFill":{ var e=(PlayerBucketFillEvent)ev; putP(m,e.getPlayer()); m.put("bucket",e.getBucket().getKey().toString()); break; }
            case "playerBucketEmpty":{ var e=(PlayerBucketEmptyEvent)ev; putP(m,e.getPlayer()); m.put("bucket",e.getBucket().getKey().toString()); break; }
            case "playerExpChange":{ var e=(PlayerExpChangeEvent)ev; putP(m,e.getPlayer()); m.put("amount",e.getAmount()); break; }
            case "playerLevelChange":{ var e=(PlayerLevelChangeEvent)ev; putP(m,e.getPlayer()); m.put("oldLevel",e.getOldLevel()); m.put("newLevel",e.getNewLevel()); break; }
            case "playerGameModeChange":{ var e=(PlayerGameModeChangeEvent)ev; putP(m,e.getPlayer()); m.put("newGameMode",e.getNewGameMode().name().toLowerCase()); break; }
            case "playerAdvancementDone":{ var e=(PlayerAdvancementDoneEvent)ev; putP(m,e.getPlayer()); m.put("advancement",e.getAdvancement().getKey().toString());
                // 进度标题/描述：Paper 的 AdvancementDisplay 提供 Component（title()/description()）--
                // 可翻译组件（{key,args,text}）或纯文本（{text}）
                var disp = e.getAdvancement().getDisplay();
                if (disp != null) {
                    m.put("title", componentToMessage(disp.title()));
                    m.put("description", componentToMessage(disp.description()));
                }
                break; }
            case "playerToggleSneak":{ var e=(PlayerToggleSneakEvent)ev; putP(m,e.getPlayer()); m.put("sneaking",e.isSneaking()); break; }
            case "playerToggleFlight":{ var e=(PlayerToggleFlightEvent)ev; putP(m,e.getPlayer()); m.put("flying",e.isFlying()); break; }
            case "foodLevelChange":{ var e=(FoodLevelChangeEvent)ev; putP(m,(org.bukkit.entity.Player)e.getEntity()); m.put("oldFoodLevel",e.getEntity().getFoodLevel()); m.put("newFoodLevel",e.getFoodLevel()); break; }
            case "entityDamage":{ var e=(EntityDamageEvent)ev; m.put("entity",e.getEntity().getUniqueId().toString()); m.put("damage",e.getDamage());
                m.put("cause",e.getCause().name()); m.put("entityType",e.getEntityType().getKey().toString()); break; }
            case "entityDeath":{ var e=(EntityDeathEvent)ev; m.put("entity",e.getEntity().getUniqueId().toString()); m.put("entityType",e.getEntityType().getKey().toString());
                m.put("entityName",e.getEntity().getName()); break; }
            case "entitySpawn":{ var e=(EntitySpawnEvent)ev; m.put("entity",e.getEntity().getUniqueId().toString()); m.put("entityType",e.getEntityType().getKey().toString());
                var l=e.getLocation(); m.put("x",l.getX());m.put("y",l.getY());m.put("z",l.getZ());m.put("world",l.getWorld().getName()); break; }
            case "projectileLaunch":{ var e=(ProjectileLaunchEvent)ev; m.put("entity",e.getEntity().getUniqueId().toString());
                m.put("projectileType",e.getEntityType().getKey().toString());
                if(e.getEntity().getShooter() instanceof org.bukkit.entity.LivingEntity ls) m.put("shooter",ls.getUniqueId().toString()); break; }
            case "blockBreak":{ var e=(BlockBreakEvent)ev; putP(m,e.getPlayer()); var b=e.getBlock(); m.put("block",b.getType().getKey().toString());
                m.put("x",b.getX());m.put("y",b.getY());m.put("z",b.getZ());m.put("world",b.getWorld().getName()); break; }
            case "blockPlace":{ var e=(BlockPlaceEvent)ev; putP(m,e.getPlayer()); var b=e.getBlock();
                m.put("block",b.getType().getKey().toString()); m.put("blockAgainst",e.getBlockAgainst().getType().getKey().toString());
                m.put("x",b.getX());m.put("y",b.getY());m.put("z",b.getZ());m.put("world",b.getWorld().getName()); break; }
            case "inventoryOpen":{ var e=(InventoryOpenEvent)ev; putP(m,(org.bukkit.entity.Player)e.getPlayer());
                m.put("inventoryType",e.getInventory().getType().name()); m.put("title",viewTitle(e.getView())); break; }
            case "inventoryClose":{ var e=(InventoryCloseEvent)ev; putP(m,(org.bukkit.entity.Player)e.getPlayer());
                m.put("inventoryType",e.getInventory().getType().name());
                var gid = yeow.task.InventoryTasks.byInv.get(e.getInventory());
                if (gid != null) m.put("inventoryId", gid); break; }
            case "serverPing":{ var e=(ServerListPingEvent)ev; m.put("address",e.getAddress().toString());
                m.put("numPlayers",e.getNumPlayers()); m.put("maxPlayers",e.getMaxPlayers()); m.put("motd",e.getMotd()); break; }
            case "playerTeleport":{ var e=(PlayerTeleportEvent)ev; putP(m,e.getPlayer());
                m.put("from",pos(e.getFrom())); m.put("to",pos(e.getTo())); m.put("cause",e.getCause().name()); break; }
            case "playerItemConsume":{ var e=(PlayerItemConsumeEvent)ev; putP(m,e.getPlayer());
                m.put("itemType",e.getItem().getType().getKey().toString()); break; }
            case "entityExplode":{ var e=(EntityExplodeEvent)ev; m.put("entity",e.getEntity().getUniqueId().toString());
                m.put("entityType",e.getEntityType().getKey().toString()); m.put("x",e.getLocation().getX()); m.put("y",e.getLocation().getY()); m.put("z",e.getLocation().getZ());
                m.put("world",e.getLocation().getWorld()!=null?e.getLocation().getWorld().getName():null);
                m.put("blockCount",e.blockList().size()); break; }
            case "entityRegainHealth":{ var e=(EntityRegainHealthEvent)ev; m.put("entity",e.getEntity().getUniqueId().toString());
                m.put("amount",e.getAmount()); m.put("reason",e.getRegainReason().name()); break; }
            case "entityTarget":{ var e=(EntityTargetLivingEntityEvent)ev; m.put("entity",e.getEntity().getUniqueId().toString());
                m.put("target",e.getTarget()!=null?e.getTarget().getUniqueId().toString():null); break; }
            case "projectileHit":{ var e=(ProjectileHitEvent)ev; m.put("entity",e.getEntity().getUniqueId().toString());
                m.put("projectileType",e.getEntityType().getKey().toString());
                m.put("hitEntity",e.getHitEntity()!=null?e.getHitEntity().getUniqueId().toString():null);
                if(e.getHitBlock()!=null){var b=e.getHitBlock();m.put("hitBlock",Map.of("x",b.getX(),"y",b.getY(),"z",b.getZ(),"type",b.getType().getKey().toString(),"world",b.getWorld().getName()));} break; }
            case "blockFade":{ var e=(BlockFadeEvent)ev; var b=e.getBlock(); m.put("block",b.getType().getKey().toString());
                m.put("x",b.getX());m.put("y",b.getY());m.put("z",b.getZ());m.put("world",b.getWorld().getName()); break; }
            case "blockGrow":{ var e=(BlockGrowEvent)ev; var b=e.getBlock(); m.put("block",b.getType().getKey().toString());
                m.put("x",b.getX());m.put("y",b.getY());m.put("z",b.getZ());m.put("world",b.getWorld().getName()); break; }
            case "blockSpread":{ var e=(BlockSpreadEvent)ev; var b=e.getBlock(); m.put("block",b.getType().getKey().toString());
                m.put("x",b.getX());m.put("y",b.getY());m.put("z",b.getZ());m.put("world",b.getWorld().getName()); break; }
            case "blockExplode":{ var e=(BlockExplodeEvent)ev; var b=e.getBlock(); m.put("block",b.getType().getKey().toString());
                m.put("x",b.getX());m.put("y",b.getY());m.put("z",b.getZ());m.put("world",b.getWorld().getName()); break; }
            case "serverCommand":{ var e=(ServerCommandEvent)ev; m.put("command",e.getCommand()); m.put("sender",e.getSender().getName()); break; }
            case "inventoryClick":{
                var e=(InventoryClickEvent)ev;
                putP(m,(org.bukkit.entity.Player)e.getWhoClicked());
                m.put("slot",e.getSlot());
                m.put("hotbarKey",e.getHotbarButton());
                m.put("action",e.getClick().name());
                m.put("inventoryType",e.getInventory().getType().name());
                m.put("isLeftClick",e.isLeftClick());
                m.put("isRightClick",e.isRightClick());
                m.put("isShiftClick",e.isShiftClick());
                var gid = yeow.task.InventoryTasks.byInv.get(e.getInventory());
                if (gid != null) m.put("inventoryId", gid);
                m.put("clickedItem",e.getCurrentItem() != null && e.getCurrentItem().getType() != Material.AIR
                    ? Map.of("type",e.getCurrentItem().getType().getKey().toString(),"amount",e.getCurrentItem().getAmount()) : null);
                m.put("cursorItem",e.getCursor() != null && e.getCursor().getType() != Material.AIR
                    ? Map.of("type",e.getCursor().getType().getKey().toString(),"amount",e.getCursor().getAmount()) : null);
                break;
            }
            case "playerResourcePackStatus":{
                var e=(PlayerResourcePackStatusEvent)ev;
                putP(m,e.getPlayer());
                m.put("status",e.getStatus().name());
                m.put("hash",e.getHash() != null ? e.getHash() : "");
                break;
            }
        }} catch (Exception ex) {
            // **不得静默吞掉**：强转/字段提取失败若被吞，残废载荷（仅 _cancellable）会照常投递
            // 给 JS——即 PlayerDeath 幽灵触发（载荷与事件类型不匹配的根因，见 changelog 2026-08-14）。
            // 改为告警并丢弃本次分发（dispatch 侧 data==null 短路）。
            LOG.warning("[EventValidity] eventData failed for " + type + ": " + ex);
            return null;
        }
        return m;
    }

    private void putP(Map<String,Object> m, org.bukkit.entity.Player p) {
        m.put("player", p != null ? p.getUniqueId().toString() : null);
    }

    // ── TODO[ghost] 无效事件过滤（2026-08-14，见 changelog 标记）──
    // PlayerDeath 幽灵触发根因已定位：平台分发把纯 EntityDeathEvent（怪物死亡）投递给
    // PlayerDeathEvent 监听器 → eventData 强转失败被静默吞掉 → 残废载荷照常投递 JS。
    // 修复：死亡事件合并监听器 + dispatch 类型守卫 + eventData 不再吞异常（见 subscribe/dispatch/eventData）。
    // 本过滤保留为纵深防御：玩家事件必须有合法 player UUID、实体事件必须有合法 entity UUID，
    // 载荷与事件类型不匹配即丢弃；被过滤时告警（含载荷）。
    private static final Set<String> PLAYER_EVENTS = Set.of(
        "playerJoin", "playerQuit", "playerChat", "playerMove", "playerInteract",
        "playerCommand", "playerDeath", "playerRespawn", "playerTeleport",
        "playerItemConsume", "playerDropItem", "playerPickupItem", "playerBucketFill",
        "playerBucketEmpty", "playerExpChange", "playerLevelChange",
        "playerGameModeChange", "foodLevelChange", "blockBreak", "blockPlace",
        "inventoryOpen", "inventoryClose", "playerAdvancementDone",
        "playerToggleSneak", "playerToggleFlight", "inventoryClick",
        "playerResourcePackStatus"
    );
    private static final Set<String> ENTITY_EVENTS = Set.of(
        "entityDeath", "entityDamage", "entitySpawn", "entityExplode",
        "entityRegainHealth", "entityTarget", "projectileLaunch", "projectileHit"
    );
    private static boolean validEventData(String et, Map<String, Object> data) {
        if (PLAYER_EVENTS.contains(et)) return validUuid(data.get("player"));
        if (ENTITY_EVENTS.contains(et)) return validUuid(data.get("entity"));
        return true;
    }
    private static boolean validUuid(Object v) {
        if (!(v instanceof String s) || s.isEmpty()) return false;
        try { UUID.fromString(s); return true; } catch (IllegalArgumentException e) { return false; }
    }
    private Map<String,Object> pos(org.bukkit.Location l) {
        if(l==null) return null;
        var m=new HashMap<String,Object>(); m.put("x",l.getX());m.put("y",l.getY());m.put("z",l.getZ());
        m.put("yaw",(double)l.getYaw());m.put("pitch",(double)l.getPitch());m.put("world",l.getWorld().getName()); return m;
    }
}
