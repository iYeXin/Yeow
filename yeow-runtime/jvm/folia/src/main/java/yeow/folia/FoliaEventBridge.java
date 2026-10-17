package yeow.folia;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.event.Event;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockExplodeEvent;
import org.bukkit.event.block.BlockFadeEvent;
import org.bukkit.event.block.BlockGrowEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.block.BlockSpreadEvent;
import org.bukkit.event.entity.EntityDamageEvent;
import org.bukkit.event.entity.EntityDeathEvent;
import org.bukkit.event.entity.EntityExplodeEvent;
import org.bukkit.event.entity.EntityRegainHealthEvent;
import org.bukkit.event.entity.EntitySpawnEvent;
import org.bukkit.event.entity.EntityTargetEvent;
import org.bukkit.event.entity.EntityTargetLivingEntityEvent;
import org.bukkit.event.entity.FoodLevelChangeEvent;
import org.bukkit.event.entity.PlayerDeathEvent;
import org.bukkit.event.entity.ProjectileHitEvent;
import org.bukkit.event.entity.ProjectileLaunchEvent;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryCloseEvent;
import org.bukkit.event.inventory.InventoryOpenEvent;
import org.bukkit.event.player.PlayerAdvancementDoneEvent;
import org.bukkit.event.player.PlayerBucketEmptyEvent;
import org.bukkit.event.player.PlayerBucketFillEvent;
import org.bukkit.event.player.AsyncPlayerChatEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerDropItemEvent;
import org.bukkit.event.player.PlayerExpChangeEvent;
import org.bukkit.event.player.PlayerGameModeChangeEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.player.PlayerItemConsumeEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerLevelChangeEvent;
import org.bukkit.event.player.PlayerMoveEvent;
import org.bukkit.event.player.PlayerPickupItemEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerResourcePackStatusEvent;
import org.bukkit.event.player.PlayerRespawnEvent;
import org.bukkit.event.player.PlayerTeleportEvent;
import org.bukkit.event.player.PlayerToggleFlightEvent;
import org.bukkit.event.player.PlayerToggleSneakEvent;
import org.bukkit.event.server.ServerCommandEvent;
import org.bukkit.event.server.ServerListPingEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.util.CachedServerIcon;
import yeow.channel.SyncCallbackHelper;

import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.logging.Logger;

/**
 * Folia 事件桥（实验性，最小实现）。
 *
 * 关键差异：事件在 **region 线程**触发。派发流程：
 * 1. 事件线程提取字段 → 确定路由目标（事件主体的实体 uuid / 世界+坐标）
 * 2. 为每个（插件, 回调）生成独立 eventId → 投递 JS
 * 3. **自旋 pump**（SpinPump）：进入事件模式，只取本事件订阅插件的任务执行
 *    ——属于本线程的任务就地执行，跨 region 的经调度器投递
 * 4. 完成后应用 mods（cancelled），无论成功/超时都清理 pend 与 eventTargets（无泄漏）
 *
 * 自旋只阻塞本 region；其余 region 的并行事件不受影响（事件之间不互斥）。
 * 监听器**懒注册**（首次订阅该事件类型时注册，一经注册永久保留）——与 Paper
 * EventBridge 行为一致，空订阅时 dispatch 短路零开销。
 */
public class FoliaEventBridge implements Listener {
    private static final Logger LOG = Logger.getLogger("Yeow");
    static final Gson gson = new Gson();

    private static FoliaEventBridge inst;
    private static FoliaRuntime runtime;
    private static FoliaScheduler scheduler;
    /** eventType → 插件 → 回调集合（同一插件可对同一事件注册多个回调，全部生效）。 */
    private static final Map<String, Map<String, Set<String>>> subs = new ConcurrentHashMap<>();
    /** permissionCheck 订阅：插件 → 回调集合（Yeow 生态权限检查拦截，非 Bukkit 事件）。 */
    private static final Map<String, Set<String>> permSubs = new ConcurrentHashMap<>();
    private static final java.util.concurrent.atomic.AtomicLong permSeq = new java.util.concurrent.atomic.AtomicLong();
    /** eventId → 路由目标（event.complete 路由用；dispatch 结束后清理）。 */
    private static final Map<String, String> eventTargets = new ConcurrentHashMap<>();
    /** 事件类型 → 是否已注册 Bukkit 监听器（一经注册永久保留，unsubscribe 不移除）。 */
    private static final Map<String, Boolean> reg = new ConcurrentHashMap<>();
    private static final java.util.concurrent.atomic.AtomicLong dispatchSeq = new java.util.concurrent.atomic.AtomicLong();

    /** 一次 dispatch 的派发单元：eventId 按（插件, 回调）逐个生成，latch 计数与实际投递数一致。 */
    private record Dispatch(String plugin, String cb, String eventId) {}

    /** Java→JS 事件回调下行帧：统一为 {@link yeow.channel.DownMessage}（{@code (t,p,r)}）。 */
    private static yeow.channel.DownMessage eventEnvelope(String cb, Object r) {
        return yeow.channel.DownMessage.cb(cb, r);
    }

    public static void init(FoliaRuntime rt, FoliaScheduler sched) {
        runtime = rt;
        scheduler = sched;
        inst = new FoliaEventBridge();
    }

    /** 观察者订阅表（与拦截表分离：观察者不让事件桥自旋等待）。 */
    private static final Map<String, Map<String, Set<String>>> watchSubs = new ConcurrentHashMap<>();

    public static void subscribe(JsonObject p) {
        var et = p.get("eventType").getAsString();
        var plugin = p.get("pluginName").getAsString();
        var cb = p.get("callbackId").getAsString();
        // mode = "watch" → 观察（只读、桥不等待）；缺省 = 拦截（可回写，桥等待 event.complete）
        var table = (p.has("mode") && "watch".equals(p.get("mode").getAsString())) ? watchSubs : subs;
        table.computeIfAbsent(et, k -> new ConcurrentHashMap<>())
            .computeIfAbsent(plugin, k -> ConcurrentHashMap.newKeySet())
            .add(cb);
        ensureRegistered(et);
    }

    public static void unsubscribe(JsonObject p) {
        var et = p.get("eventType").getAsString();
        var plugin = p.get("pluginName").getAsString();
        var m = subs.get(et);
        if (m != null) m.remove(plugin);
        var w = watchSubs.get(et);
        if (w != null) w.remove(plugin);
    }

    public static void unsubscribeAll(String plugin) {
        subs.forEach((et, m) -> m.remove(plugin));
        watchSubs.forEach((et, m) -> m.remove(plugin));
        permSubs.remove(plugin);
    }

    public static void subscribePermissionCheck(String plugin, String cbId) {
        permSubs.computeIfAbsent(plugin, k -> ConcurrentHashMap.newKeySet()).add(cbId);
    }

    public static void unsubscribePermissionCheck(String plugin) {
        permSubs.remove(plugin);
    }

    /**
     * Yeow 生态权限检查：触发 `permissionCheck` 事件——**仅 Yeow 生态内**（
     * `player.hasPermission` 任务与 Yeow 插件注册命令的执行检查）触发；
     * 其他 Java 插件的 hasPermission / 命令执行不会经过此检查。
     *
     * handler 返回 `{ "allowed": <bool> }` 决定结果；不返回视为未处理。
     * 多个 handler 返回结果冲突时**以最后一个返回的为准**（不保证执行顺序）。
     *
     * @return null = 无 Yeow 插件处理（调用方回退 Bukkit hasPermission）；否则为最终结果
     */
    public static Boolean checkPermission(String target, String node) {
        if (permSubs.isEmpty()) return null;
        var active = new java.util.HashMap<String, Set<String>>();
        for (var e : permSubs.entrySet()) {
            if (e.getValue() != null && !e.getValue().isEmpty()) active.put(e.getKey(), e.getValue());
        }
        if (active.isEmpty()) return null;
        int total = 0;
        for (var s : active.values()) total += s.size();
        var latch = new CountDownLatch(total);
        // permission 对象（含节点默认值）随事件投递（对齐 Paper EventBridge.checkPermission）
        var permObj = new java.util.LinkedHashMap<String, Object>();
        permObj.put("node", node);
        var def = FoliaPermissionRegistry.defaultOf(node);
        if (def != null) permObj.put("default", def);
        var data = Map.of("target", target, "node", node, "permission", permObj);
        var cbToEvent = new HashMap<String, String>();
        for (var entry : active.entrySet()) {
            var pt = runtime.core().getPlugin(entry.getKey());
            if (pt == null) { for (var cb : entry.getValue()) latch.countDown(); continue; }
            for (var cb : entry.getValue()) {
                var eventId = "perm#" + permSeq.incrementAndGet();
                cbToEvent.put(entry.getKey() + "\u0000" + cb, eventId);
                SyncCallbackHelper.register(eventId, latch::countDown);
                // 事件数据携带 _eventId（_eventId 契约）：JS 侧 event.complete 原样回传精确匹配
                var r = new java.util.HashMap<>(data);
                r.put("_eventId", eventId);
                pt.postMessage(eventEnvelope(cb, r));
            }
        }
        // 与事件派发同机制：进入事件模式自旋，只取订阅插件的任务（handler 的
        // event.complete 才能执行）；超时遵循普通事件配置（默认 5s）
        SpinPump.spin(scheduler, active.keySet(), () -> latch.getCount() == 0, runtime.core().config().profileCallbackTimeoutEventMs());
        Boolean result = null;
        for (var entry : active.entrySet()) {
            for (var cb : entry.getValue()) {
                var eventId = cbToEvent.get(entry.getKey() + "\u0000" + cb);
                var r = SyncCallbackHelper.waitFor(eventId, 0);
                if (r instanceof Map<?, ?> m && m.get("allowed") instanceof Boolean b) {
                    result = b; // 最后返回的为准
                }
                SyncCallbackHelper.remove(eventId);
            }
        }
        return result;
    }

    /**
     * 懒注册监听器（首次订阅时）。Bukkit 无法注销匿名监听器——注册后永久保留，
     * 空订阅时 dispatch 开头短路（零开销），与 Paper EventBridge 同一策略。
     */
    private static void ensureRegistered(String et) {
        if (reg.putIfAbsent(et, true) != null) return;
        var pm = Bukkit.getPluginManager();
        switch (et) {
            case "playerJoin" -> pm.registerEvent(PlayerJoinEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerJoin", (Event) e), runtime);
            case "playerQuit" -> pm.registerEvent(PlayerQuitEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerQuit", (Event) e), runtime);
            case "playerChat" -> pm.registerEvent(AsyncPlayerChatEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerChat", (Event) e), runtime);
            case "playerMove" -> pm.registerEvent(PlayerMoveEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerMove", (Event) e), runtime);
            case "playerCommand" -> pm.registerEvent(PlayerCommandPreprocessEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerCommand", (Event) e), runtime);
            // PlayerDeathEvent 继承 EntityDeathEvent——此 Folia build 的事件分发会向父类型注册的
            // 监听器串扰（注册 PlayerDeathEvent 监听器会收到纯 EntityDeathEvent），故合并为一个
            // 监听器，按 instanceof 分流：玩家死亡 → playerDeath；其他实体 → entityDeath
            // 注意：合并监听器一次注册后必须把两个 et 都记入 reg——否则第二个 et 首次订阅会
            // 再注册一个同 class 监听器 → 同一死亡事件被投递两次（PlayerDeath 幽灵触发的疑似来源）
            case "playerDeath", "entityDeath" -> {
                reg.put("entityDeath", true);
                pm.registerEvent(EntityDeathEvent.class, inst, EventPriority.NORMAL, (l, e) -> {
                    if (e instanceof PlayerDeathEvent pe) dispatch("playerDeath", pe);
                    else dispatch("entityDeath", (EntityDeathEvent) e);
                }, runtime);
            }
            case "playerInteract" -> pm.registerEvent(PlayerInteractEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerInteract", (Event) e), runtime);
            case "playerTeleport" -> pm.registerEvent(PlayerTeleportEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerTeleport", (Event) e), runtime);
            case "playerRespawn" -> pm.registerEvent(PlayerRespawnEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerRespawn", (Event) e), runtime);
            case "playerItemConsume" -> pm.registerEvent(PlayerItemConsumeEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerItemConsume", (Event) e), runtime);
            case "playerDropItem" -> pm.registerEvent(PlayerDropItemEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerDropItem", (Event) e), runtime);
            case "playerPickupItem" -> pm.registerEvent(PlayerPickupItemEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerPickupItem", (Event) e), runtime);
            case "playerBucketFill" -> pm.registerEvent(PlayerBucketFillEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerBucketFill", (Event) e), runtime);
            case "playerBucketEmpty" -> pm.registerEvent(PlayerBucketEmptyEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerBucketEmpty", (Event) e), runtime);
            case "playerExpChange" -> pm.registerEvent(PlayerExpChangeEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerExpChange", (Event) e), runtime);
            case "playerLevelChange" -> pm.registerEvent(PlayerLevelChangeEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerLevelChange", (Event) e), runtime);
            case "playerGameModeChange" -> pm.registerEvent(PlayerGameModeChangeEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerGameModeChange", (Event) e), runtime);
            case "playerAdvancementDone" -> pm.registerEvent(PlayerAdvancementDoneEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerAdvancementDone", (Event) e), runtime);
            case "playerToggleSneak" -> pm.registerEvent(PlayerToggleSneakEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerToggleSneak", (Event) e), runtime);
            case "playerToggleFlight" -> pm.registerEvent(PlayerToggleFlightEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerToggleFlight", (Event) e), runtime);
            case "playerResourcePackStatus" -> pm.registerEvent(PlayerResourcePackStatusEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("playerResourcePackStatus", (Event) e), runtime);
            case "foodLevelChange" -> pm.registerEvent(FoodLevelChangeEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("foodLevelChange", (Event) e), runtime);
            // 注意：此 Folia build 中 EntityExplodeEvent 与 BlockExplodeEvent 是独立类（无继承）——分别注册
            case "entityExplode" -> pm.registerEvent(EntityExplodeEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("entityExplode", (Event) e), runtime);
            case "blockExplode" -> pm.registerEvent(BlockExplodeEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("blockExplode", (Event) e), runtime);
            case "entityDamage" -> pm.registerEvent(EntityDamageEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("entityDamage", (Event) e), runtime);
            case "entitySpawn" -> pm.registerEvent(EntitySpawnEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("entitySpawn", (Event) e), runtime);
            case "entityRegainHealth" -> pm.registerEvent(EntityRegainHealthEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("entityRegainHealth", (Event) e), runtime);
            case "entityTarget" -> pm.registerEvent(EntityTargetLivingEntityEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("entityTarget", (Event) e), runtime);
            case "projectileLaunch" -> pm.registerEvent(ProjectileLaunchEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("projectileLaunch", (Event) e), runtime);
            case "projectileHit" -> pm.registerEvent(ProjectileHitEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("projectileHit", (Event) e), runtime);
            case "blockBreak" -> pm.registerEvent(BlockBreakEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("blockBreak", (Event) e), runtime);
            case "blockPlace" -> pm.registerEvent(BlockPlaceEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("blockPlace", (Event) e), runtime);
            case "blockFade" -> pm.registerEvent(BlockFadeEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("blockFade", (Event) e), runtime);
            case "blockGrow" -> pm.registerEvent(BlockGrowEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("blockGrow", (Event) e), runtime);
            case "blockSpread" -> pm.registerEvent(BlockSpreadEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("blockSpread", (Event) e), runtime);
            case "inventoryOpen" -> pm.registerEvent(InventoryOpenEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("inventoryOpen", (Event) e), runtime);
            case "inventoryClose" -> pm.registerEvent(InventoryCloseEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("inventoryClose", (Event) e), runtime);
            case "inventoryClick" -> pm.registerEvent(InventoryClickEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("inventoryClick", (Event) e), runtime);
            // serverPing：ping 线程同步触发（对齐 Paper：不 hop、mods 必须生效）；无目标 → event.complete 走 GLOBAL
            case "serverPing" -> pm.registerEvent(ServerListPingEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("serverPing", (Event) e), runtime);
            case "serverCommand" -> pm.registerEvent(ServerCommandEvent.class, inst, EventPriority.NORMAL, (l, e) -> dispatch("serverCommand", (Event) e), runtime);
            default -> {
                reg.remove(et); // 未实现的事件类型：不注册（对齐 Paper：订阅时告警）
                LOG.warning("Unknown event on folia: " + et);
            }
        }
    }

    /** event.complete：按 eventId 精确完成等待。 */
    public static void complete(JsonObject p) {
        var eventId = p.get("eventId").getAsString();
        var mods = p.has("mods") && !p.get("mods").isJsonNull() ? p.get("mods").toString() : "{}";
        SyncCallbackHelper.complete(eventId, gson.fromJson(mods, Object.class));
    }

    static String targetOfEvent(String eventId) {
        return eventTargets.get(eventId);
    }

    private static void dispatch(String et, Event ev) {
        // 类型守卫（TODO[ghost] 根因修复）：et 必须与事件实际类型匹配——合并监听器已按
        // instanceof 分流，这里兜底（防平台分发串扰把纯 EntityDeathEvent 投进 playerDeath）。
        if (("playerDeath".equals(et) && !(ev instanceof PlayerDeathEvent))
            || ("entityDeath".equals(et) && !(ev instanceof EntityDeathEvent))) {
            LOG.warning("[EventValidity] Dropped " + et + " dispatch: event class "
                + ev.getClass().getSimpleName() + " mismatch");
            return;
        }
        // **兄弟事件守卫（共享 HandlerList）**：`ProjectileLaunchEvent` / `CreatureSpawnEvent` /
        // `ItemSpawnEvent` 没有各自的 getHandlerList()（javap 可证），整个 EntitySpawnEvent 家族共用
        // 一个 HandlerList；`PlayerTeleportEvent` 与 `PlayerMoveEvent` 同理。为其中一个键注册的监听器
        // 会收到兄弟事件——必须在入口静默丢弃，否则刷怪/掉落物会被当成 projectileLaunch，
        // 移动事件会被当成 playerTeleport（并产生大量无效告警与载荷构造开销）。
        if (("projectileLaunch".equals(et) && !(ev instanceof ProjectileLaunchEvent))
            || ("entitySpawn".equals(et) && !(ev instanceof EntitySpawnEvent))
            || ("playerTeleport".equals(et) && !(ev instanceof PlayerTeleportEvent))
            || ("playerMove".equals(et) && !(ev instanceof PlayerMoveEvent))) {
            return;
        }
        var pluginMap = subs.get(et);
        var watchMap = watchSubs.get(et);
        boolean hasIntercept = pluginMap != null && !pluginMap.isEmpty();
        boolean hasWatch = watchMap != null && !watchMap.isEmpty();
        if (!hasIntercept && !hasWatch) return;
        var target = routeTarget(ev);
        if (target == null && !"serverPing".equals(et) && !"serverCommand".equals(et)) return;
        // **异步事件**（Netty / 聊天线程）：与 Paper「先跳到主线程再派发」同理——Folia 无主线程，
        // 改为跳到**目标所在 region** 再派发。否则自旋泵运行在非 tick 线程上：同步 handler 内的
        // 同步游戏调用无法内联执行（只能投递，而事件回调又在等 handler 完成 → 互等到超时）。
        if (ev.isAsynchronous() && !TargetKey.ownedHere(target)
                && scheduleOnTarget(target, () -> dispatchLocal(et, ev, target))) {
            return;
        }
        dispatchLocal(et, ev, target);
    }

    /**
     * 事件路由目标：事件主体（玩家 uuid / 方块所在世界+坐标——带坐标使 event.complete
     * 能精确路由到目标区块 region，而不是 (0,0) 区块）。serverPing/serverCommand
     * 无主体目标 → null（event.complete 回退 GLOBAL 投递）。
     */
    private static String routeTarget(Event ev) {
            // 注意：此 Folia build 的继承链影响 case 顺序——子类型必须排在父类型之前
            // （PlayerTeleportEvent extends PlayerMoveEvent；ProjectileLaunchEvent extends
            // EntitySpawnEvent；BlockSpreadEvent extends BlockFormEvent extends BlockGrowEvent）
            if (ev instanceof PlayerJoinEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerQuitEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof AsyncPlayerChatEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerTeleportEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerMoveEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerCommandPreprocessEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerDeathEvent e) return "uuid:" + e.getEntity().getUniqueId();
            else if (ev instanceof PlayerInteractEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerRespawnEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerItemConsumeEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerDropItemEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerPickupItemEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerBucketFillEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerBucketEmptyEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerExpChangeEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerLevelChangeEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerGameModeChangeEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerAdvancementDoneEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerToggleSneakEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerToggleFlightEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof PlayerResourcePackStatusEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof FoodLevelChangeEvent e) return "uuid:" + e.getEntity().getUniqueId();
            else if (ev instanceof EntityDeathEvent e) return "uuid:" + e.getEntity().getUniqueId();
            else if (ev instanceof EntityDamageEvent e) return "uuid:" + e.getEntity().getUniqueId();
            else if (ev instanceof EntityRegainHealthEvent e) return "uuid:" + e.getEntity().getUniqueId();
            else if (ev instanceof EntityTargetLivingEntityEvent e) return "uuid:" + e.getEntity().getUniqueId();
            else if (ev instanceof ProjectileLaunchEvent e) return worldTarget(e.getEntity().getLocation());
            else if (ev instanceof EntitySpawnEvent e) return worldTarget(e.getLocation());
            else if (ev instanceof ProjectileHitEvent e) return worldTarget(e.getEntity().getLocation());
            else if (ev instanceof EntityExplodeEvent e) return worldTarget(e.getLocation());
            else if (ev instanceof BlockBreakEvent e) return "world:" + e.getBlock().getWorld().getName() + ":" + e.getBlock().getX() + ":" + e.getBlock().getZ();
            else if (ev instanceof BlockPlaceEvent e) return "world:" + e.getBlock().getWorld().getName() + ":" + e.getBlock().getX() + ":" + e.getBlock().getZ();
            else if (ev instanceof BlockFadeEvent e) return "world:" + e.getBlock().getWorld().getName() + ":" + e.getBlock().getX() + ":" + e.getBlock().getZ();
            else if (ev instanceof BlockSpreadEvent e) return "world:" + e.getBlock().getWorld().getName() + ":" + e.getBlock().getX() + ":" + e.getBlock().getZ();
            else if (ev instanceof BlockGrowEvent e) return "world:" + e.getBlock().getWorld().getName() + ":" + e.getBlock().getX() + ":" + e.getBlock().getZ();
            else if (ev instanceof BlockExplodeEvent e) return "world:" + e.getBlock().getWorld().getName() + ":" + e.getBlock().getX() + ":" + e.getBlock().getZ();
            else if (ev instanceof InventoryOpenEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof InventoryCloseEvent e) return "uuid:" + e.getPlayer().getUniqueId();
            else if (ev instanceof InventoryClickEvent e) return "uuid:" + e.getWhoClicked().getUniqueId();
            else if (ev instanceof ServerListPingEvent e) return null;
            else if (ev instanceof ServerCommandEvent e) return null;
            else return null;
    }

    /**
     * 把整次派发投递到目标所在线程（实体调度器 / 区块 region 调度器 / 全局调度器）。
     * 返回 {@code false} = 无法投递（目标解析失败或世界卸载）——调用方在本线程继续派发。
     */
    private static boolean scheduleOnTarget(String target, Runnable r) {
        try {
            if (target != null && target.startsWith(TargetKey.UUID_PREFIX)) {
                var e = TargetKey.resolveEntity(target);
                if (e == null) return false;
                e.getScheduler().run(runtime, t -> r.run(), null);
                return true;
            }
            if (target != null && target.startsWith(TargetKey.WORLD_PREFIX)) {
                var w = TargetKey.resolveWorld(target);
                if (w == null) return false;
                var c = TargetKey.chunkCoords(target);
                Bukkit.getRegionScheduler().run(runtime, w, c[0], c[1], t -> r.run());
                return true;
            }
            Bukkit.getGlobalRegionScheduler().run(runtime, t -> r.run());
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    /** 在当前线程派发：自旋泵在本线程执行订阅插件的任务（同步 handler 可就地做游戏调用）。 */
    private static void dispatchLocal(String et, Event ev, String target) {
        var pluginMap = subs.get(et);
        var watchMap = watchSubs.get(et);
        boolean hasIntercept = pluginMap != null && !pluginMap.isEmpty();
        boolean hasWatch = watchMap != null && !watchMap.isEmpty();
        if (!hasIntercept && !hasWatch) return;
        Map<String, Object> data;
        try {
            data = eventData(et, ev);
        } catch (Exception ex) {
            // 与 Paper 对齐：字段提取失败不得静默吞掉（残废载荷照常投递是幽灵事件根因）——
            // 告警并丢弃本次分发。
            LOG.warning("[EventValidity] eventData failed for " + et + ": " + ex);
            return;
        }
        // TODO[ghost] 权宜之计：载荷与事件类型不匹配视为无效事件，Java 侧丢弃（见 validEventData）。
        // 被过滤即告警（含载荷）——幽灵事件的现场记录，供后续根因排查。
        if (!validEventData(et, data)) {
            LOG.warning("[EventValidity] Dropped invalid " + et + " dispatch: " + gson.toJson(data));
            return;
        }
        // **观察者：投递即完成**——不生成 eventId、不注册 pend、不进入自旋 latch。
        if (hasWatch) {
            for (var entry : watchMap.entrySet()) {
                var pt = runtime.core().getPlugin(entry.getKey());
                if (pt == null) continue;
                for (var cb : entry.getValue()) {
                    try { pt.postMessage(eventEnvelope(cb, data)); }
                    catch (Exception e) { LOG.warning("Event watch: " + e.getMessage()); }
                }
            }
        }
        if (!hasIntercept) return;
        // 派发单元 = （插件, 回调）逐个生成独立 eventId——同一插件多 handler 时
        // 不再共用一个 eventId（旧实现 eventIds 按插件生成、按 cb 消费，会越界且 latch 错位）
        var dispatches = new ArrayList<Dispatch>();
        var subscribed = new LinkedHashSet<String>();
        for (var entry : pluginMap.entrySet()) {
            var pn = entry.getKey();
            if (runtime.core().getPlugin(pn) == null) continue; // 跳过已卸载插件
            subscribed.add(pn);
            for (var cb : entry.getValue()) {
                dispatches.add(new Dispatch(pn, cb, et + "#" + dispatchSeq.incrementAndGet()));
            }
        }
        if (dispatches.isEmpty()) return;
        var latch = new CountDownLatch(dispatches.size());

        for (var d : dispatches) {
            // serverPing/serverCommand 无目标（null）：不记录——event.complete 回退 GLOBAL
            if (target != null) eventTargets.put(d.eventId(), target);
            SyncCallbackHelper.register(d.eventId(), latch::countDown);
            var pt = runtime.core().getPlugin(d.plugin());
            if (pt == null) { latch.countDown(); continue; }
            var r = new java.util.HashMap<>(data);
            r.put("_eventId", d.eventId());
            try {
                // 事件数据内携带 _eventId：JS 侧 event.ts 从 `data._eventId` 取事件 id 回传
                pt.postMessage(eventEnvelope(d.cb(), r));
            } catch (Exception e) {
                latch.countDown(); // 投递失败：不悬挂自旋
            }
        }

        // 自旋：只取本事件订阅插件的任务（插件 JS 单线程支点），执行器内部处理归属
        var timeoutMs = runtime.core().config().profileCallbackTimeoutEventMs();
        boolean done = SpinPump.spin(scheduler, subscribed, () -> latch.getCount() == 0, timeoutMs);
        if (!done) {
            LOG.warning("event timeout: " + et
                + " target=" + target + " pending=" + latch.getCount()
                + " (JS thread may be blocked)");
        }

        // 应用 mods + 清理（无论成功/超时/投递异常——eventTargets 与 pend 绝无泄漏）
        for (var d : dispatches) {
            var r = SyncCallbackHelper.waitFor(d.eventId(), 0);
            SyncCallbackHelper.remove(d.eventId());
            eventTargets.remove(d.eventId());
            if (r instanceof Map<?, ?> m) applyMods(ev, m);
        }
    }

    /** 事件回写应用（对齐 Paper EventBridge.applyMods；serverPing 用 Bukkit 基础类 setter）。 */
    @SuppressWarnings("unchecked")
    private static void applyMods(Event ev, Map<?, ?> m) {
        if (m.containsKey("cancelled") && ev instanceof org.bukkit.event.Cancellable c)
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
            if (dm instanceof Map<?, ?> mm) d.deathMessage(FoliaTextUtil.parse(gson.toJsonTree(mm)));
            else if (dm != null) d.deathMessage(FoliaTextUtil.parse(gson.toJsonTree(dm)));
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
                try { e.setTarget(Bukkit.getEntity(UUID.fromString(s))); }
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
        // serverPing（对齐 Paper；Bukkit 基础类 setter——motd 为 legacy 文本；
        // numPlayers 仅 Paper 的 PaperServerListPingEvent 有 setter，Folia 基类不可写）
        if (ev instanceof ServerListPingEvent p) {
            if (m.containsKey("motd"))
                p.setMotd(FoliaTextUtil.toLegacy(FoliaTextUtil.parse(gson.toJsonTree(String.valueOf(m.get("motd"))))));
            if (m.containsKey("maxPlayers"))
                p.setMaxPlayers(((Number) m.get("maxPlayers")).intValue());
            if (m.containsKey("numPlayers") && p instanceof com.destroystokyo.paper.event.server.PaperServerListPingEvent pp)
                pp.setNumPlayers(((Number) m.get("numPlayers")).intValue());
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
            var img = ImageIO.read(new ByteArrayInputStream(java.util.Base64.getDecoder().decode(base64)));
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

    private static Map<String, Object> eventData(String et, Event ev) {
        var m = new java.util.HashMap<String, Object>();
        switch (et) {
            case "playerJoin" -> { var e = (PlayerJoinEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("joinMessage", e.getJoinMessage()); }
            case "playerQuit" -> { var e = (PlayerQuitEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("quitMessage", e.getQuitMessage()); }
            case "playerChat" -> { var e = (AsyncPlayerChatEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("message", e.getMessage()); m.put("format", e.getFormat()); }
            case "playerMove" -> {
                var e = (PlayerMoveEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("from", pos(e.getFrom()));
                m.put("to", pos(e.getTo()));
            }
            case "playerCommand" -> { var e = (PlayerCommandPreprocessEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("message", e.getMessage()); }
            case "playerDeath" -> {
                var e = (PlayerDeathEvent) ev;
                m.put("player", e.getEntity().getUniqueId().toString());
                // 死亡消息：Message 对象--key/args 可翻译组件（如有）+ text 纯文本兜底，两者同时传递（与 Paper 对齐）
                m.put("deathMessage", componentToMessage(deathMessageComponent(e)));
                m.put("deathType", e.getDamageSource() != null ? e.getDamageSource().getDamageType().getKey().toString() : "UNKNOWN");
            }
            case "playerRespawn" -> {
                var e = (PlayerRespawnEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("respawnLocation", pos(e.getRespawnLocation()));
            }
            case "playerItemConsume" -> { var e = (PlayerItemConsumeEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("itemType", e.getItem().getType().getKey().toString()); }
            case "playerDropItem" -> {
                var e = (PlayerDropItemEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("itemType", e.getItemDrop().getItemStack().getType().getKey().toString());
                m.put("amount", e.getItemDrop().getItemStack().getAmount());
            }
            case "playerPickupItem" -> {
                var e = (PlayerPickupItemEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("itemType", e.getItem().getItemStack().getType().getKey().toString());
                m.put("amount", e.getItem().getItemStack().getAmount());
            }
            case "playerBucketFill" -> { var e = (PlayerBucketFillEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("bucket", e.getBucket().getKey().toString()); }
            case "playerBucketEmpty" -> { var e = (PlayerBucketEmptyEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("bucket", e.getBucket().getKey().toString()); }
            case "playerExpChange" -> { var e = (PlayerExpChangeEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("amount", e.getAmount()); }
            case "playerLevelChange" -> {
                var e = (PlayerLevelChangeEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("oldLevel", e.getOldLevel());
                m.put("newLevel", e.getNewLevel());
            }
            case "playerGameModeChange" -> { var e = (PlayerGameModeChangeEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("newGameMode", e.getNewGameMode().name().toLowerCase()); }
            case "playerAdvancementDone" -> {
                var e = (PlayerAdvancementDoneEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("advancement", e.getAdvancement().getKey().toString());
                var disp = e.getAdvancement().getDisplay();
                if (disp != null) {
                    m.put("title", componentToMessage(disp.title()));
                    m.put("description", componentToMessage(disp.description()));
                }
            }
            case "playerToggleSneak" -> { var e = (PlayerToggleSneakEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("sneaking", e.isSneaking()); }
            case "playerToggleFlight" -> { var e = (PlayerToggleFlightEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("flying", e.isFlying()); }
            case "playerResourcePackStatus" -> {
                var e = (PlayerResourcePackStatusEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("status", e.getStatus().name());
                m.put("hash", e.getHash() != null ? e.getHash() : "");
            }
            case "foodLevelChange" -> {
                var e = (FoodLevelChangeEvent) ev;
                m.put("player", e.getEntity().getUniqueId().toString());
                m.put("oldFoodLevel", e.getEntity().getFoodLevel());
                m.put("newFoodLevel", e.getFoodLevel());
            }
            case "playerInteract" -> {
                var e = (PlayerInteractEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("action", e.getAction().name());
                m.put("material", e.getMaterial() != null ? e.getMaterial().getKey().toString() : null);
                if (e.getClickedBlock() != null) {
                    var b = e.getClickedBlock();
                    m.put("block", Map.of("x", b.getX(), "y", b.getY(), "z", b.getZ(), "type", b.getType().getKey().toString(), "world", b.getWorld().getName()));
                }
            }
            case "playerTeleport" -> {
                var e = (PlayerTeleportEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("cause", e.getCause().name());
                var from = e.getFrom();
                m.put("from", Map.of("x", from.getX(), "y", from.getY(), "z", from.getZ(), "yaw", (double) from.getYaw(), "pitch", (double) from.getPitch(), "world", from.getWorld().getName()));
                var to = e.getTo();
                m.put("to", Map.of("x", to.getX(), "y", to.getY(), "z", to.getZ(), "yaw", (double) to.getYaw(), "pitch", (double) to.getPitch(), "world", to.getWorld().getName()));
            }
            case "entityDeath" -> { var e = (EntityDeathEvent) ev; m.put("entity", e.getEntity().getUniqueId().toString()); m.put("entityType", e.getEntityType().getKey().toString()); m.put("entityName", e.getEntity().getName()); }
            case "blockBreak" -> { var e = (BlockBreakEvent) ev; m.put("player", e.getPlayer().getUniqueId().toString()); m.put("block", e.getBlock().getType().getKey().toString()); m.put("x", e.getBlock().getX()); m.put("y", e.getBlock().getY()); m.put("z", e.getBlock().getZ()); m.put("world", e.getBlock().getWorld().getName()); }
            case "inventoryOpen" -> {
                var e = (InventoryOpenEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("inventoryType", e.getInventory().getType().name());
                m.put("title", viewTitle(e.getView()));
            }
            case "inventoryClick" -> {
                var e = (InventoryClickEvent) ev;
                m.put("player", e.getWhoClicked().getUniqueId().toString());
                m.put("slot", e.getSlot());
                m.put("hotbarKey", e.getHotbarButton());
                m.put("action", e.getClick().name());
                m.put("inventoryType", e.getInventory().getType().name());
                m.put("isLeftClick", e.isLeftClick());
                m.put("isRightClick", e.isRightClick());
                m.put("isShiftClick", e.isShiftClick());
                var gid = FoliaTasks.byInv.get(e.getInventory());
                if (gid != null) m.put("inventoryId", gid);
                m.put("clickedItem", e.getCurrentItem() != null && e.getCurrentItem().getType() != Material.AIR
                    ? Map.of("type", e.getCurrentItem().getType().getKey().toString(), "amount", e.getCurrentItem().getAmount()) : null);
                m.put("cursorItem", e.getCursor() != null && e.getCursor().getType() != Material.AIR
                    ? Map.of("type", e.getCursor().getType().getKey().toString(), "amount", e.getCursor().getAmount()) : null);
            }
            case "inventoryClose" -> {
                var e = (InventoryCloseEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                m.put("inventoryType", e.getInventory().getType().name());
                var gid = FoliaTasks.byInv.get(e.getInventory());
                if (gid != null) m.put("inventoryId", gid);
            }
            case "entityDamage" -> {
                var e = (EntityDamageEvent) ev;
                m.put("entity", e.getEntity().getUniqueId().toString());
                m.put("damage", e.getDamage());
                m.put("cause", e.getCause().name());
                m.put("entityType", e.getEntityType().getKey().toString());
            }
            case "entitySpawn" -> {
                var e = (EntitySpawnEvent) ev;
                m.put("entity", e.getEntity().getUniqueId().toString());
                m.put("entityType", e.getEntityType().getKey().toString());
                var l = e.getLocation();
                m.put("x", l.getX()); m.put("y", l.getY()); m.put("z", l.getZ()); m.put("world", l.getWorld().getName());
            }
            case "entityExplode" -> {
                var e = (EntityExplodeEvent) ev;
                m.put("entity", e.getEntity().getUniqueId().toString());
                m.put("entityType", e.getEntityType().getKey().toString());
                var l = e.getLocation();
                m.put("x", l.getX()); m.put("y", l.getY()); m.put("z", l.getZ());
                m.put("world", l.getWorld() != null ? l.getWorld().getName() : null);
                m.put("blockCount", e.blockList().size());
            }
            case "entityRegainHealth" -> {
                var e = (EntityRegainHealthEvent) ev;
                m.put("entity", e.getEntity().getUniqueId().toString());
                m.put("amount", e.getAmount());
                m.put("reason", e.getRegainReason().name());
            }
            case "entityTarget" -> {
                var e = (EntityTargetLivingEntityEvent) ev;
                m.put("entity", e.getEntity().getUniqueId().toString());
                m.put("target", e.getTarget() != null ? e.getTarget().getUniqueId().toString() : null);
            }
            case "projectileLaunch" -> {
                var e = (ProjectileLaunchEvent) ev;
                m.put("entity", e.getEntity().getUniqueId().toString());
                m.put("projectileType", e.getEntityType().getKey().toString());
                if (e.getEntity().getShooter() instanceof org.bukkit.entity.LivingEntity ls) m.put("shooter", ls.getUniqueId().toString());
            }
            case "projectileHit" -> {
                var e = (ProjectileHitEvent) ev;
                m.put("entity", e.getEntity().getUniqueId().toString());
                m.put("projectileType", e.getEntityType().getKey().toString());
                m.put("hitEntity", e.getHitEntity() != null ? e.getHitEntity().getUniqueId().toString() : null);
                if (e.getHitBlock() != null) {
                    var b = e.getHitBlock();
                    m.put("hitBlock", Map.of("x", b.getX(), "y", b.getY(), "z", b.getZ(), "type", b.getType().getKey().toString(), "world", b.getWorld().getName()));
                }
            }
            case "blockPlace" -> {
                var e = (BlockPlaceEvent) ev;
                m.put("player", e.getPlayer().getUniqueId().toString());
                var b = e.getBlock();
                m.put("block", b.getType().getKey().toString());
                m.put("blockAgainst", e.getBlockAgainst().getType().getKey().toString());
                m.put("x", b.getX()); m.put("y", b.getY()); m.put("z", b.getZ()); m.put("world", b.getWorld().getName());
            }
            case "blockFade" -> { var e = (BlockFadeEvent) ev; var b = e.getBlock(); m.put("block", b.getType().getKey().toString()); m.put("x", b.getX()); m.put("y", b.getY()); m.put("z", b.getZ()); m.put("world", b.getWorld().getName()); }
            case "blockGrow" -> { var e = (BlockGrowEvent) ev; var b = e.getBlock(); m.put("block", b.getType().getKey().toString()); m.put("x", b.getX()); m.put("y", b.getY()); m.put("z", b.getZ()); m.put("world", b.getWorld().getName()); }
            case "blockSpread" -> { var e = (BlockSpreadEvent) ev; var b = e.getBlock(); m.put("block", b.getType().getKey().toString()); m.put("x", b.getX()); m.put("y", b.getY()); m.put("z", b.getZ()); m.put("world", b.getWorld().getName()); }
            case "blockExplode" -> { var e = (BlockExplodeEvent) ev; var b = e.getBlock(); m.put("block", b.getType().getKey().toString()); m.put("x", b.getX()); m.put("y", b.getY()); m.put("z", b.getZ()); m.put("world", b.getWorld().getName()); }
            case "serverPing" -> {
                var e = (ServerListPingEvent) ev;
                m.put("address", e.getAddress() != null ? e.getAddress().toString() : "");
                m.put("numPlayers", e.getNumPlayers());
                m.put("maxPlayers", e.getMaxPlayers());
                m.put("motd", e.getMotd());
            }
            case "serverCommand" -> {
                var e = (ServerCommandEvent) ev;
                m.put("command", e.getCommand());
                m.put("sender", e.getSender().getName());
            }
        }
        m.put("_cancellable", ev instanceof org.bukkit.event.Cancellable);
        return m;
    }

    // ── 辅助 ─────────────────────────────────────────────────────────

    // ── TODO[ghost] 无效事件过滤（2026-08-14，见 changelog 标记）──
    // PlayerDeath 幽灵触发根因已定位：平台分发把纯 EntityDeathEvent（怪物死亡）投递给
    // PlayerDeathEvent 监听器 → eventData 强转失败被静默吞掉 → 残废载荷照常投递 JS。
    // 修复：死亡事件合并监听器 + dispatch 类型守卫 + eventData 不再吞异常（见 dispatch/ensureRegistered）。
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

    /** 世界目标 key（带世界坐标，event.complete 精确路由到目标区块）。 */
    private static String worldTarget(org.bukkit.Location l) {
        return l != null ? "world:" + l.getWorld().getName() + ":" + (int) l.getX() + ":" + (int) l.getZ() : null;
    }

    private static Map<String, Object> pos(org.bukkit.Location l) {
        if (l == null) return null;
        var m = new java.util.HashMap<String, Object>();
        m.put("x", l.getX()); m.put("y", l.getY()); m.put("z", l.getZ());
        m.put("yaw", (double) l.getYaw()); m.put("pitch", (double) l.getPitch()); m.put("world", l.getWorld().getName());
        return m;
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

    private static Object componentToMessage(net.kyori.adventure.text.Component c) {
        if (c == null) return null;
        var text = FoliaTextUtil.toLegacy(c);
        if (c instanceof net.kyori.adventure.text.TranslatableComponent tc) {
            return Map.of("key", tc.key(), "args", resolveArgs(tc), "text", text);
        }
        return Map.of("text", text);
    }

    // 死亡消息方法（反射，与 Paper 对齐）：Bukkit 的 `getDeathMessage()` 返回 String（已格式化文本，
    // 翻译 key 丢失）；Paper 的 `deathMessage()` 返回 Component（可翻译组件）--优先使用后者。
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
                if (r != null) return FoliaTextUtil.parse(new com.google.gson.JsonPrimitive(String.valueOf(r)));
            }
        } catch (Exception ignored) {}
        return null;
    }
}
