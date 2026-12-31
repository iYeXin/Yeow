package yeow.folia;

import yeow.compat.RegistryCompat;
import com.google.gson.JsonObject;
import net.kyori.adventure.text.Component;
import org.bukkit.Bukkit;
import org.bukkit.Color;
import org.bukkit.Difficulty;
import org.bukkit.GameMode;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.Particle;
import org.bukkit.Registry;
import org.bukkit.Sound;
import org.bukkit.SoundCategory;
import org.bukkit.World;
import org.bukkit.entity.Entity;
import org.bukkit.entity.EntityType;
import org.bukkit.entity.LivingEntity;
import org.bukkit.entity.Player;
import org.bukkit.inventory.ItemStack;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.potion.PotionEffect;
import org.bukkit.potion.PotionEffectType;

import io.papermc.paper.threadedregions.scheduler.ScheduledTask;

import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Folia 任务执行器（实验性，独立实现，不与 Paper 共享）。
 *
 * **路由与归属：按任务类型家族成对编写**（与执行器 {@link #doExecute} 并列）：
 * <ul>
 *   <li>{@link #getScheduler} — 提交期/投递期的**目标 key**（驻留标记、wake 抢占、B 路径投递路由）</li>
 *   <li>{@link #ownedHere} — 执行期**当前线程归属判断**（就地执行 / 驻留让出）——直接基于
 *       原始参数判定，不经 key 反推（key 是有损编码，反推会丢失任务类型语义）</li>
 * </ul>
 * 新增任务类型时两个函数必须同步实现对应分支（家族规则见各自注释），
 * 否则要么死锁要么全走投递（GLOBAL）。
 *
 * 执行入口：
 * <ul>
 *   <li>{@link #getScheduler} — 调度器零认知契约：返回驻留标记与惰性投递闭包，
 *       由调度循环 / 事件自旋泵据此走 A 路径（就地执行）或 B 路径（异步投递）</li>
 *   <li>{@link #execute} — 任务本体：调用方已保证当前线程为目标线程，直接执行，零判断</li>
 * </ul>
 */
public class FoliaTasks {
    /**
     * 全量 Material（顺序 = 注册表迭代顺序）。
     *
     * <p>必须经 {@link yeow.compat.RegistryCompat#iterable} 的 Iterable 视图获取：{@code org.bukkit.Registry}
     * 在 1.18/1.19 是**类**、在 1.20.4+ 是**接口**；直接 {@code for (var m : Registry.MATERIAL)} 会按接口形态
     * 编译出 {@code invokeinterface}，在旧版上抛 {@code IncompatibleClassChangeError}。
     */
    private static java.util.List<org.bukkit.Material> allMaterials() {
        var out = new java.util.ArrayList<org.bukkit.Material>();
        for (var o : yeow.compat.RegistryCompat.iterable(yeow.compat.RegistryCompat.registry("MATERIAL"))) {
            if (o instanceof org.bukkit.Material m) out.add(m);
        }
        return out;
    }

    private static FoliaScheduler scheduler;
    /** JS 句柄实例注册表（id → 释放器；FoliaRuntime 装配——BossBar/自定义 Inventory GC 回收）。 */
    private static volatile yeow.InstanceRegistry instances;
    static final com.google.gson.Gson gson = new com.google.gson.Gson();

    /** GUI 实例注册表（id → Inventory）与归属（id → 插件名，purge 用）。 */
    private static final java.util.concurrent.ConcurrentHashMap<String, org.bukkit.inventory.Inventory> guis = new java.util.concurrent.ConcurrentHashMap<>();
    private static final java.util.concurrent.ConcurrentHashMap<String, String> owners = new java.util.concurrent.ConcurrentHashMap<>();
    /** Inventory → id 反查（事件桥识别自定义 Inventory，inventoryClick/Close 携带 inventoryId）。 */
    public static final java.util.concurrent.ConcurrentHashMap<org.bukkit.inventory.Inventory, String> byInv = new java.util.concurrent.ConcurrentHashMap<>();
    /** BossBar 实例注册表（id → BossBar）。 */
    private static final java.util.concurrent.ConcurrentHashMap<String, org.bukkit.boss.BossBar> bars = new java.util.concurrent.ConcurrentHashMap<>();
    /** Scoreboard 实例注册表（id → Scoreboard；未指定 board 时用主计分板）。 */
    private static final java.util.concurrent.ConcurrentHashMap<String, org.bukkit.scoreboard.Scoreboard> boards = new java.util.concurrent.ConcurrentHashMap<>();

    /** 运行时装配（FoliaRuntime.onEnable）。 */
    public static void init(FoliaScheduler s) { scheduler = s; }

    /** 句柄实例注册表装配（FoliaRuntime：core.instances()）。 */
    public static void setInstances(yeow.InstanceRegistry r) { instances = r; }

    /**
     * 在玩家所属 region 线程关闭其打开的 Inventory（跨 region 安全：
     * close/destroy 可能在 GLOBAL 线程执行，直接调用会触发 AsyncCatcher）。
     */
    private static void closeOnOwnRegion(Player pl) {
        try {
            pl.getScheduler().run(rt(), t -> { try { pl.closeInventory(); } catch (Exception ignored) {} }, () -> {});
        } catch (Exception ignored) {}
    }

    /** 释放自定义 Inventory：移除注册/归属、异步关闭所有查看者、同步注销句柄释放器。 */
    private static void removeCustom(String id) {
        var inv = guis.remove(id);
        owners.remove(id);
        if (inv != null) byInv.remove(inv);
        var reg = instances;
        if (reg != null) reg.release(id);
        if (inv != null) {
            for (var v : new java.util.ArrayList<>(inv.getViewers())) {
                if (v instanceof Player pl) closeOnOwnRegion(pl);
            }
        }
    }

    /** 卸载清理：关闭并移除插件拥有的 GUI/BossBar/Scoreboard（热重载、卸载时调用）。 */
    public static void purgePlugin(String pluginName) {
        for (var e : new java.util.ArrayList<>(owners.entrySet())) {
            if (!pluginName.equals(e.getValue())) continue;
            var id = e.getKey();
            var inv = guis.remove(id);
            owners.remove(id);
            if (inv != null) byInv.remove(inv);
            if (inv != null) {
                for (var v : new java.util.ArrayList<>(inv.getViewers())) {
                    if (v instanceof Player pl) closeOnOwnRegion(pl);
                }
            }
        }
        for (var e : new java.util.ArrayList<>(owners.entrySet())) {
            if (!pluginName.equals(e.getValue())) continue;
            var bb = bars.remove(e.getKey());
            owners.remove(e.getKey());
            if (bb != null) { bb.removeAll(); bb.setVisible(false); }
        }
    }

    /** 直接执行（B 路径投递后的目标线程使用；调用方已保证归属）。 */
    public static Object execute(String taskType, JsonObject params) throws Exception {
        return doExecute(taskType, params);
    }

    /**
     * 目标调度句柄（按任务家族）：调度器对任务类型一无所知，只消费：
     * <ul>
     *   <li>{@code marker} — 驻留标记（纯字符串，任意线程可计算；驻留抢占/让出/cycle 定位用）</li>
     *   <li>{@code run} — 惰性调度闭包：接收完成回调，在**全局 region 线程**解析目标后经
     *       对应 Folia 调度器投递（实体退役/解析失败 → 回调 err）。构造本身纯计算，无 Bukkit 调用。
     *       **返回取消动作**（Runnable）：取消当前生效的调度任务——调度器超时回收时调用，
     *       防止"调用方已收到超时错误但任务稍后仍执行"的幽灵执行。</li>
     * </ul>
     */
    public record DispatchTarget(String marker, java.util.function.Function<java.util.function.Consumer<Object>, Runnable> run) {}

    /**
     * 任务类型 → 目标调度句柄（三函数契约之一：ownedHere / getScheduler / execute）。
     * 家族共享实现；全局类（server/material/command/event.subscribe 等）与未知类型 → GLOBAL。
     */
    public static DispatchTarget getScheduler(String taskType, JsonObject params) {
        if (params == null) return global(taskType, params);
        // advancement 家族：全局注册表（Bukkit.getAdvancement）受 AsyncCatcher 全局线程约束——
        // 强制 GLOBAL 路由（与 world.set* 全局状态写入同策略，2026-08-13 审计修复）
        if (taskType.startsWith("advancement.")) return global(taskType, params);
        // inventory 家族（统一三寻址）：uuid → 玩家 region；world+x+y+z → 容器方块 region；其余（id 寻址/create）→ GLOBAL
        if (taskType.startsWith("inventory.") && params != null
                && params.has("uuid") && !params.get("uuid").isJsonNull()) {
            var id = params.get("uuid").getAsString();
            if (id == null || id.isEmpty()) return global(taskType, params);
            return new DispatchTarget("uuid:" + id, finish -> dispatchEntity(id, taskType, params, finish));
        }
        // 实体家族（player/entity/potion/pdc-uuid/bossbar 玩家操作）：
        // 目标 = 实体/玩家所在 region
        if (taskType.startsWith("player.") || taskType.startsWith("entity.") || taskType.startsWith("potion.")
                || taskType.equals("bossbar.addPlayer") || taskType.equals("bossbar.removePlayer")
                || (taskType.startsWith("pdc.") && params.has("uuid") && !params.get("uuid").isJsonNull())) {
            var id = params.has("uuid") ? params.get("uuid").getAsString()
                : (params.has("identifier") ? params.get("identifier").getAsString() : null);
            if (id == null || id.isEmpty()) return global(taskType, params);
            return new DispatchTarget("uuid:" + id, finish -> dispatchEntity(id, taskType, params, finish));
        }
        // 世界家族（world/block/chunk/inventory坐标 + pdc 方块/世界）：目标 = 区块 region（世界坐标 >>4，区块坐标直用）
        if (taskType.startsWith("pdc.") || taskType.startsWith("world.") || taskType.startsWith("block.")
                || taskType.startsWith("chunk.") || taskType.startsWith("inventory.")) {
            // Folia 约束：天气/时间/难度/出生点/规则等**全局状态写入**只能全局 region 线程修改
            // （AsyncCatcher 拦截）——必须 GLOBAL 目标（getTime 等读取不受限）。
            // `world.snap` 读的是同一批全局状态、且不触碰区块，因此同样走 GLOBAL：
            // 否则会被路由到区块 (0,0) 的 region，区块未加载时白等（快照本不该依赖地形）。
            if (taskType.equals("world.setTime") || taskType.equals("world.setStorm")
                    || taskType.equals("world.setThundering") || taskType.equals("world.setDifficulty")
                    || taskType.equals("world.setSpawnLocation") || taskType.equals("world.setGameRule")
                    || taskType.equals("world.snap")) {
                return global(taskType, params);
            }
            if (params.has("world") && !params.get("world").isJsonNull()) {
                var name = params.get("world").getAsString();
                // 区块坐标任务（chunk.* 快照 / loadChunk 类 / getChunkAt）：x/z 已是区块坐标，c 前缀标记
                if (taskType.startsWith("chunk.") || taskType.equals("world.loadChunk") || taskType.equals("world.unloadChunk") || taskType.equals("world.isChunkLoaded") || taskType.equals("world.isChunkGenerated") || taskType.equals("world.getChunkAt")) {
                    var cx = params.get("x").getAsInt();
                    var cz = params.get("z").getAsInt();
                    return new DispatchTarget("world:" + name + ":c" + cx + ":c" + cz, finish -> dispatchWorld(name, cx, cz, taskType, params, finish));
                }
                if (params.has("x") && params.has("z")) {
                    var cx = (int) params.get("x").getAsDouble() >> 4;
                    var cz = (int) params.get("z").getAsDouble() >> 4;
                    return new DispatchTarget("world:" + name + ":" + (int) params.get("x").getAsDouble() + ":" + (int) params.get("z").getAsDouble(),
                        finish -> dispatchWorld(name, cx, cz, taskType, params, finish));
                }
                return new DispatchTarget("world:" + name, finish -> dispatchWorld(name, 0, 0, taskType, params, finish));
            }
            if (taskType.startsWith("world.get") && params.has("name") && !params.get("name").getAsString().isEmpty()) {
                var name = params.get("name").getAsString();
                return new DispatchTarget("world:" + name, finish -> dispatchWorld(name, 0, 0, taskType, params, finish));
            }
            return global(taskType, params);
        }
        // event.complete：目标 = 事件派发时记录的 key（uuid:/world:）
        if (taskType.equals("event.complete")) {
            var et = params.has("eventId") ? params.get("eventId").getAsString() : "";
            var target = FoliaEventBridge.targetOfEvent(et);
            if (target != null) return new DispatchTarget(target, finish -> dispatchKey(target, taskType, params, finish));
            return global(taskType, params);
        }
        return global(taskType, params);
    }

    /**
     * 实体目标投递：全局 region 解析引用（AsyncCatcher 约束）→ 实体调度器执行；退役/找不到 → err。
     * 返回取消动作：取消当前生效的调度任务（超时回收防幽灵执行；已完成/退役后为 no-op）。
     */
    /**
     * 投递执行包装：**真正执行任务体之前**先过投递守卫。
     * 已被回收（事件线程抢回）→ 直接返回，绝不执行第二次；否则抢到执行权（PENDING→RUNNING）再执行。
     * 这样"重复执行"在构造上不可能，且**不依赖 ScheduledTask.cancel 的可靠性**。
     */
    private static void runGuarded(java.util.function.Consumer<Object> finish, String taskType, JsonObject params) {
        if (finish instanceof FoliaScheduler.GuardedFinish g && !g.tryStart()) return;
        finish.accept(execOrErr(taskType, params));
    }

    private static Runnable dispatchEntity(String id, String taskType, JsonObject params, java.util.function.Consumer<Object> finish) {
        var holder = new java.util.concurrent.atomic.AtomicReference<ScheduledTask>();
        Bukkit.getGlobalRegionScheduler().run(rt(), t -> {
            try {
                var entity = TargetKey.resolveEntity("uuid:" + id);
                if (entity != null) {
                    holder.set(entity.getScheduler().run(rt(), t2 -> runGuarded(finish, taskType, params),
                        () -> finish.accept(Map.of("err", "entity retired"))));
                } else {
                    // 缺失语义与 Paper 对齐：查询类任务（entity.get/player.get/player.isOnline）
                    // 对不存在的目标返回 null/false；其余操作返回明确错误
                    if (isMissingQuery(taskType)) finish.accept(null);
                    else finish.accept(Map.of("err", "entity not found: " + id));
                }
            } catch (Exception e) {
                finish.accept(FoliaScheduler.errObject(e, taskType));
            }
        });
        return () -> { var st = holder.get(); if (st != null) { try { st.cancel(); } catch (Exception ignored) {} } };
    }

    /**
     * 世界/区块目标投递：世界引用来自注册表（任意线程安全），直接投递区块 region。
     * 返回取消动作（同 {@link #dispatchEntity}）。
     */
    private static Runnable dispatchWorld(String name, int chunkX, int chunkZ, String taskType, JsonObject params, java.util.function.Consumer<Object> finish) {
        var w = Bukkit.getWorld(name);
        if (w == null) {
            finish.accept(Map.of("err", "world not found: " + name));
            return () -> {};
        }
        var holder = new java.util.concurrent.atomic.AtomicReference<ScheduledTask>();
        holder.set(Bukkit.getRegionScheduler().run(rt(), w, chunkX, chunkZ, t -> runGuarded(finish, taskType, params)));
        return () -> { var st = holder.get(); if (st != null) { try { st.cancel(); } catch (Exception ignored) {} } };
    }

    /** event.complete 目标投递：目标为已记录的 key（uuid:/world:），按 key 解析。 */
    private static Runnable dispatchKey(String target, String taskType, JsonObject params, java.util.function.Consumer<Object> finish) {
        if (target.startsWith(TargetKey.UUID_PREFIX)) {
            return dispatchEntity(target.substring(TargetKey.UUID_PREFIX.length()), taskType, params, finish);
        } else if (target.startsWith(TargetKey.WORLD_PREFIX)) {
            var c = TargetKey.chunkCoords(target);
            return dispatchWorld(TargetKey.resolveWorld(target).getName(), c[0], c[1], taskType, params, finish);
        } else {
            finish.accept(Map.of("err", "unknown event target: " + target));
            return () -> {};
        }
    }

    /** 全局目标投递（携带任务体）：经全局 region 调度器执行。 */
    private static DispatchTarget global(String taskType, JsonObject params) {
        var holder = new java.util.concurrent.atomic.AtomicReference<ScheduledTask>();
        return new DispatchTarget(TargetKey.GLOBAL, finish -> {
            holder.set(Bukkit.getGlobalRegionScheduler().run(rt(), t -> runGuarded(finish, taskType, params)));
            return () -> { var st = holder.get(); if (st != null) { try { st.cancel(); } catch (Exception ignored) {} } };
        });
    }

    private static Object execOrErr(String taskType, JsonObject params) {
        try {
            return execute(taskType, params);
        } catch (Exception e) {
            return FoliaScheduler.errObject(e, taskType);
        }
    }

    /** 运行时引用（经调度器获取，投递调度任务需要 plugin 参数）。 */
    private static FoliaRuntime rt() { return scheduler.runtime(); }

    /**
     * 当前线程归属判断（**按任务类型家族独立编写**，与 {@link #getScheduler} 成对、与执行器并列）。
     * **直接基于原始参数判定**——不经 key 反推（key 是有损编码：坐标截断、c 前缀、
     * name/world 双形态，反推会丢失任务类型语义）。捕获 AsyncCatcher 拦截异常视为
     * "非本 region"；全局类/未知任务恒 false。调度器据连续两次 false 让出驻留。
     */
    public static boolean ownedHere(String taskType, JsonObject params) {
        if (params == null) return false;
        // advancement 家族：getScheduler 强制 GLOBAL（Bukkit.getAdvancement 受 AsyncCatcher
        // 全局线程约束）——ownedHere 必须同步恒 false。否则 cycle 驻留在目标实体 region
        // 时会走 A 路径在 region 线程就地执行，触发 AsyncCatcher 拦截而失败。
        if (taskType.startsWith("advancement.")) return false;
        // inventory 家族（统一三寻址）：uuid → 实体归属；world+x+y+z → 方块归属；id 寻址恒 false（GLOBAL）
        if (taskType.startsWith("inventory.")) {
            if (params != null && params.has("uuid") && !params.get("uuid").isJsonNull()) return entityOwnedHere(params);
            if (params != null && params.has("world") && params.has("x") && params.has("z")) return worldOwnedHere(taskType, params);
            return false;
        }
        // 实体家族（player/entity/potion/pdc-uuid/bossbar 玩家操作）：
        // 归属 = 目标实体所在 region
        if (taskType.startsWith("player.") || taskType.startsWith("entity.") || taskType.startsWith("potion.")
                || taskType.equals("bossbar.addPlayer") || taskType.equals("bossbar.removePlayer")
                || (taskType.startsWith("pdc.") && params.has("uuid") && !params.get("uuid").isJsonNull())) {
            return entityOwnedHere(params);
        }
        // 方块/世界 PDC（非 uuid）：按目标区块/世界判断
        if (taskType.startsWith("pdc.")) {
            if (params.has("world") && params.has("x") && params.has("z")) {
                return worldChunkOwnedHere(params.get("world").getAsString(),
                    (int) params.get("x").getAsDouble() >> 4, (int) params.get("z").getAsDouble() >> 4);
            }
            if (params.has("world")) {
                return worldChunkOwnedHere(params.get("world").getAsString(), 0, 0);
            }
            return false;
        }
        // 世界家族（world/block/chunk）：按目标区块判断（区块坐标任务 x/z 已是区块坐标）
        if (taskType.startsWith("world.") || taskType.startsWith("block.") || taskType.startsWith("chunk.")) {
            // 全局状态写入（weather/time/difficulty 等）与 world.snap（只读全局状态）：归属恒 false → GLOBAL 执行
            if (taskType.equals("world.setTime") || taskType.equals("world.setStorm")
                    || taskType.equals("world.setThundering") || taskType.equals("world.setDifficulty")
                    || taskType.equals("world.setSpawnLocation") || taskType.equals("world.setGameRule")
                    || taskType.equals("world.snap")) {
                return false;
            }
            return worldOwnedHere(taskType, params);
        }
        // event.complete：归属 = 事件目标（事件桥派发时记录的 key，uuid:/world:）
        if (taskType.equals("event.complete")) {
            var et = params.has("eventId") ? params.get("eventId").getAsString() : "";
            var target = FoliaEventBridge.targetOfEvent(et);
            return target != null && TargetKey.ownedHere(target);
        }
        return false; // 全局类（server/material/command/event.subscribe 等）与未知任务
    }

    /** 实体家族归属：uuid（36 位含连字符）按实体解析（**先查玩家表**），名字按玩家解析。 */
    private static boolean entityOwnedHere(JsonObject p) {
        var id = p.has("uuid") ? p.get("uuid").getAsString() : (p.has("identifier") ? p.get("identifier").getAsString() : null);
        if (id == null || id.isEmpty()) return false;
        try {
            // 玩家：并发玩家表，任意线程安全（Folia 的 getEntity 不含在线玩家，且受线程约束）
            if (id.contains("-") && id.length() == 36) {
                var pl = Bukkit.getPlayer(UUID.fromString(id));
                if (pl != null) return Bukkit.isOwnedByCurrentRegion(pl);
                // 非玩家实体：Bukkit.getEntity 访问区块实体表——非属主 region 线程会被 AsyncCatcher 拦下
                var e = Bukkit.getEntity(UUID.fromString(id));
                return e != null && Bukkit.isOwnedByCurrentRegion(e);
            }
            var pl = Bukkit.getPlayer(id);
            return pl != null && Bukkit.isOwnedByCurrentRegion(pl);
        } catch (Exception ignored) {
            return false; // AsyncCatcher 拦截 = 目标属于其他 region（或当前线程本就非 tick 线程）
        }
    }

    /** 世界家族归属：区块坐标任务直接用 x/z；世界坐标任务 >>4；无坐标 → 区块 (0,0)。 */
    private static boolean worldOwnedHere(String taskType, JsonObject p) {
        if (p.has("world") && !p.get("world").isJsonNull()) {
            var name = p.get("world").getAsString();
            // 区块坐标任务（chunk.* 快照 / loadChunk 类 / getChunkAt）：x/z 已是区块坐标
            if (taskType.startsWith("chunk.") || taskType.equals("world.loadChunk") || taskType.equals("world.unloadChunk") || taskType.equals("world.isChunkLoaded") || taskType.equals("world.isChunkGenerated") || taskType.equals("world.getChunkAt")) {
                return worldChunkOwnedHere(name, p.get("x").getAsInt(), p.get("z").getAsInt());
            }
            if (p.has("x") && p.has("z")) {
                return worldChunkOwnedHere(name, (int) p.get("x").getAsDouble() >> 4, (int) p.get("z").getAsDouble() >> 4);
            }
            return worldChunkOwnedHere(name, 0, 0);
        }
        // world.get* 可携带 name 参数（无 world 键，与 getScheduler 分支对应）
        if (taskType.startsWith("world.get") && p.has("name") && !p.get("name").getAsString().isEmpty()) {
            return worldChunkOwnedHere(p.get("name").getAsString(), 0, 0);
        }
        return false;
    }

    private static boolean worldChunkOwnedHere(String worldName, int chunkX, int chunkZ) {
        var w = Bukkit.getWorld(worldName);
        return w != null && Bukkit.isOwnedByCurrentRegion(w, chunkX, chunkZ);
    }

    /** 任务本体（调用方已保证当前线程为目标线程）。 */
    private static Object doExecute(String taskType, JsonObject p) throws Exception {
        return switch (taskType) {
            // ── Player ──────────────────────────────────────────────
            case "player.get" -> {
                var pl = playerOrNull(p);
                yield pl != null ? Map.of("uuid", pl.getUniqueId().toString(), "name", pl.getName()) : null;
            }
            case "player.getAll" -> Bukkit.getOnlinePlayers().stream()
                .map(x -> Map.of("uuid", x.getUniqueId().toString(), "name", x.getName())).toList();
            // 只读快照：一次往返取回常用状态（字段与 player.* getter 一一同形）。
            // 实体公共字段与 entity.snap 共用 putEntityFields（PlayerSnapshot 继承 EntitySnapshot）。
            case "player.snap" -> {
                var pl = player(p);
                var m = new LinkedHashMap<String, Object>();
                m.put("uuid", pl.getUniqueId().toString());
                putEntityFields(m, pl);
                m.put("online", pl.isOnline());
                m.put("ping", pl.getPing());
                m.put("gamemode", pl.getGameMode().name().toLowerCase(java.util.Locale.ROOT));
                m.put("food", pl.getFoodLevel());
                m.put("saturation", (double) pl.getSaturation());
                m.put("exp", (double) pl.getExp());
                m.put("level", pl.getLevel());
                m.put("totalExperience", pl.getTotalExperience());
                m.put("isOp", pl.isOp());
                m.put("allowFlight", pl.getAllowFlight());
                m.put("isFlying", pl.isFlying());
                m.put("isSneaking", pl.isSneaking());
                m.put("isSprinting", pl.isSprinting());
                m.put("walkSpeed", (double) pl.getWalkSpeed());
                m.put("flySpeed", (double) pl.getFlySpeed());
                m.put("displayName", pl.getDisplayName());
                var bed = pl.getBedSpawnLocation();
                m.put("bedLocation", bed != null ? loc(bed) : null);
                var main = pl.getInventory().getItemInMainHand();
                m.put("mainHand", main.getType() == Material.AIR ? null : serializeItem(main));
                var off = pl.getInventory().getItemInOffHand();
                m.put("offHand", off.getType() == Material.AIR ? null : serializeItem(off));
                yield m;
            }
            case "player.getHealth" -> player(p).getHealth();
            case "player.setHealth" -> { player(p).setHealth(p.get("value").getAsDouble()); yield true; }
            // 玩家最大生命值统一走 entity.getMaxHealth/setMaxHealth（LivingEntity 语义，Player 也是实体）——
            // 不设 player.getMaxHealth/setMaxHealth，与 Paper 任务集严格一致（2026-08-13 移除历史遗留 extras）
            case "player.getFood" -> player(p).getFoodLevel();
            case "player.setFood" -> { player(p).setFoodLevel(p.get("value").getAsInt()); yield true; }
            case "player.getSaturation" -> player(p).getSaturation();
            case "player.getLevel" -> player(p).getLevel();
            case "player.setLevel" -> { player(p).setLevel(p.get("value").getAsInt()); yield true; }
            case "player.getExp" -> (double) player(p).getExp();
            case "player.setExp" -> { player(p).setExp(p.get("value").getAsFloat()); yield true; }
            case "player.getTotalExperience" -> player(p).getTotalExperience();
            case "player.giveExp" -> { player(p).giveExp(p.get("amount").getAsInt()); yield true; }
            case "player.getPing" -> player(p).getPing();
            case "player.getGamemode" -> player(p).getGameMode().name().toLowerCase();
            case "player.setGamemode" -> { player(p).setGameMode(GameMode.valueOf(p.get("value").getAsString().toUpperCase())); yield true; }
            case "player.getDisplayName" -> player(p).getDisplayName();
            case "player.setDisplayName" -> { player(p).setDisplayName(p.has("value") && !p.get("value").isJsonNull() ? p.get("value").getAsString() : null); yield true; }
            case "player.isOp" -> player(p).isOp();
            case "player.getAllowFlight" -> player(p).getAllowFlight();
            case "player.setAllowFlight" -> { player(p).setAllowFlight(p.get("value").getAsBoolean()); yield true; }
            case "player.isFlying" -> player(p).isFlying();
            case "player.setFlying" -> { player(p).setFlying(p.get("value").getAsBoolean()); yield true; }
            case "player.isSneaking" -> player(p).isSneaking();
            case "player.isSprinting" -> player(p).isSprinting();
            case "player.getWalkSpeed" -> (double) player(p).getWalkSpeed();
            case "player.setWalkSpeed" -> { player(p).setWalkSpeed(p.get("value").getAsFloat()); yield true; }
            case "player.getFlySpeed" -> (double) player(p).getFlySpeed();
            case "player.setFlySpeed" -> { player(p).setFlySpeed(p.get("value").getAsFloat()); yield true; }
            case "player.getWorld" -> player(p).getWorld().getName();
            case "player.getLocation" -> {
                var l = player(p).getLocation();
                yield Map.of("x", l.getX(), "y", l.getY(), "z", l.getZ(), "yaw", (double) l.getYaw(), "pitch", (double) l.getPitch(), "world", l.getWorld().getName());
            }
            case "player.teleport" -> {
                // Folia 禁止同步传送（`Player#teleport` 抛 "Must use teleportAsync while in region threading"）：
                // 用 teleportAsync 并**不阻塞等待**——本任务已运行在属主 region 线程上，等待其完成会自锁。
                player(p).teleportAsync(new Location(Bukkit.getWorld(p.get("world").getAsString()),
                    p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(),
                    (float) p.get("yaw").getAsDouble(), (float) p.get("pitch").getAsDouble()));
                yield true;
            }
            case "player.sendBlockChange" -> {
                var pl = player(p);
                // world 省略时默认玩家所在世界
                var world = p.has("world") && !p.get("world").isJsonNull() ? Bukkit.getWorld(p.get("world").getAsString()) : pl.getWorld();
                pl.sendBlockChange(new Location(world, p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble()),
                    blockData(p));
                yield true;
            }
            case "player.sendMessage" -> { player(p).sendMessage(FoliaTextUtil.parse(p.get("message"))); yield true; }
            case "player.sendActionBar" -> { player(p).sendActionBar(FoliaTextUtil.parse(p.get("message"))); yield true; }
            case "player.sendTitle" -> {
                player(p).showTitle(net.kyori.adventure.title.Title.title(
                    p.has("title") && !p.get("title").isJsonNull() ? FoliaTextUtil.parse(p.get("title")) : Component.empty(),
                    p.has("subtitle") && !p.get("subtitle").isJsonNull() ? FoliaTextUtil.parse(p.get("subtitle")) : Component.empty(),
                    net.kyori.adventure.title.Title.Times.times(
                        java.time.Duration.ofMillis((p.has("fadeIn") ? p.get("fadeIn").getAsInt() : 10) * 50L),
                        java.time.Duration.ofMillis((p.has("stay") ? p.get("stay").getAsInt() : 70) * 50L),
                        java.time.Duration.ofMillis((p.has("fadeOut") ? p.get("fadeOut").getAsInt() : 20) * 50L))));
                yield true;
            }
            case "player.kick" -> { player(p).kickPlayer(p.has("reason") && !p.get("reason").isJsonNull() ? p.get("reason").getAsString() : null); yield true; }
            case "player.isOnline" -> playerOrNull(p) != null;
            case "player.hasPermission" -> {
                var pl = player(p);
                // permission 参数兼容：字符串（协议文档格式）或对象 { node }
                var perm = p.get("permission");
                var node = perm != null && perm.isJsonObject() ? perm.getAsJsonObject().get("node").getAsString() : perm.getAsString();
                // Yeow 生态权限检查：permissionCheck 事件结果优先，无处理时回退 Bukkit
                var r = FoliaPermissionBridge.check(pl.getUniqueId().toString(), node);
                yield r != null ? r : pl.hasPermission(node);
            }
            case "player.performCommand" -> player(p).performCommand(p.get("command").getAsString());
            case "player.playSound" -> {
                var pl = player(p);
                try {
                    pl.playSound(pl.getLocation(), p.has("sound") ? p.get("sound").getAsString() : "block.note_block.pling",
                        SoundCategory.MASTER,
                        p.has("volume") ? (float) p.get("volume").getAsDouble() : 1.0f,
                        p.has("pitch") ? (float) p.get("pitch").getAsDouble() : 1.0f);
                } catch (Exception ignored) {}
                yield true;
            }
            case "player.getItemInMainHand" -> {
                var item = player(p).getInventory().getItemInMainHand();
                yield item.getType() == Material.AIR ? null : serializeItem(item);
            }
            case "player.getItemInOffHand" -> {
                var item = player(p).getInventory().getItemInOffHand();
                yield item.getType() == Material.AIR ? null : serializeItem(item);
            }
            case "player.setItemInMainHand" -> {
                player(p).getInventory().setItemInMainHand(p.has("item") && !p.get("item").isJsonNull() ? itemFromObject(p.getAsJsonObject("item")) : new ItemStack(Material.AIR));
                yield true;
            }
            case "player.setItemInOffHand" -> {
                player(p).getInventory().setItemInOffHand(p.has("item") && !p.get("item").isJsonNull() ? itemFromObject(p.getAsJsonObject("item")) : new ItemStack(Material.AIR));
                yield true;
            }
            case "player.sendTabHeader" -> {
                var pl = player(p);
                var header = p.has("header") && !p.get("header").isJsonNull() ? FoliaTextUtil.toLegacy(FoliaTextUtil.parse(p.get("header"))) : "";
                var footer = p.has("footer") && !p.get("footer").isJsonNull() ? FoliaTextUtil.toLegacy(FoliaTextUtil.parse(p.get("footer"))) : "";
                pl.setPlayerListHeaderFooter(header, footer);
                yield true;
            }
            case "player.setPlayerListName" -> {
                player(p).setPlayerListName(p.has("name") && !p.get("name").isJsonNull() ? p.get("name").getAsString() : null);
                yield true;
            }
            case "player.getBedLocation" -> {
                var l = player(p).getBedSpawnLocation();
                yield l != null ? Map.of("x", l.getX(), "y", l.getY(), "z", l.getZ(), "yaw", (double) l.getYaw(), "pitch", (double) l.getPitch(), "world", l.getWorld().getName()) : null;
            }
            case "player.stopSound" -> {
                var pl = player(p);
                var s = p.get("sound").getAsString();
                var key = org.bukkit.NamespacedKey.fromString(s);
                var sound = key != null ? (org.bukkit.Sound) RegistryCompat.lookup(key, "SOUNDS") : null;
                if (sound == null) yield Map.of("err", "Unknown sound: " + s);
                pl.stopSound(sound);
                yield true;
            }
            case "player.stopAllSounds" -> { player(p).stopAllSounds(); yield true; }
            case "player.sendResourcePack" -> {
                var pl = player(p);
                var url = p.get("url").getAsString();
                var hash = p.has("hash") && !p.get("hash").isJsonNull() ? p.get("hash").getAsString() : "";
                var prompt = p.has("prompt") && !p.get("prompt").isJsonNull() ? FoliaTextUtil.parse(p.get("prompt")) : Component.empty();
                var force = p.has("force") && p.get("force").getAsBoolean();
                try {
                    // 反射：Component 签名不可用（旧构建）时回退 String 签名
                    var method = Player.class.getMethod("setResourcePack", String.class, String.class, Component.class, boolean.class);
                    method.invoke(pl, url, hash, prompt, force);
                } catch (Exception e) {
                    pl.setResourcePack(url, hash);
                }
                yield true;
            }
            // ── Entity ──────────────────────────────────────────────
            case "entity.get" -> {
                var e = entityOrNull(p);
                yield e != null ? Map.of("uuid", e.getUniqueId().toString()) : null;
            }
            // 只读快照：基础字段恒存在；LivingEntity 额外带 health/maxHealth/isDead
            case "entity.snap" -> {
                var e = entity(p);
                var m = new LinkedHashMap<String, Object>();
                m.put("uuid", e.getUniqueId().toString());
                putEntityFields(m, e);
                yield m;
            }
            case "entity.getType" -> entity(p).getType().getKey().toString();
            case "entity.getName" -> entity(p).getName();
            case "entity.getCustomName" -> { var n = entity(p).getCustomName(); yield n != null ? n : ""; }
            case "entity.setCustomName" -> { entity(p).setCustomName(p.has("value") && !p.get("value").isJsonNull() ? p.get("value").getAsString() : null); yield true; }
            case "entity.getHealth" -> living(p).getHealth();
            case "entity.setHealth" -> { living(p).setHealth(p.get("value").getAsDouble()); yield true; }
            case "entity.getMaxHealth" -> living(p).getMaxHealth();
            case "entity.isDead" -> entity(p).isDead();
            case "entity.remove" -> { entity(p).remove(); yield true; }
            case "entity.getVelocity" -> { var v = entity(p).getVelocity(); yield Map.of("x", v.getX(), "y", v.getY(), "z", v.getZ()); }
            case "entity.setVelocity" -> { entity(p).setVelocity(new org.bukkit.util.Vector(p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble())); yield true; }
            case "entity.getFireTicks" -> entity(p).getFireTicks();
            case "entity.setFireTicks" -> { entity(p).setFireTicks(p.get("value").getAsInt()); yield true; }
            case "entity.getTicksLived" -> entity(p).getTicksLived();
            case "entity.setTicksLived" -> { entity(p).setTicksLived(p.get("value").getAsInt()); yield true; }
            case "entity.isOnGround" -> entity(p).isOnGround();
            case "entity.damage" -> {
                var e = living(p);
                var amount = p.get("amount").getAsDouble();
                if (p.has("damager") && !p.get("damager").isJsonNull()) {
                    var d = entityOf(UUID.fromString(p.get("damager").getAsString()));
                    if (d != null) { e.damage(amount, d); yield true; }
                }
                e.damage(amount);
                yield true;
            }
            // 设置目标（AI，不保证必然生效）：操作实体 = uuid；目标 = targetUuid（实体）或 world+x+y+z（位置，可带 speed）
            case "entity.setTarget" -> {
                var e = living(p);
                if (p.has("targetUuid") && !p.get("targetUuid").isJsonNull()) {
                    var t = entityOf(UUID.fromString(p.get("targetUuid").getAsString()));
                    if (t instanceof LivingEntity le && e instanceof org.bukkit.entity.Mob mob) mob.setTarget(le);
                    yield true;
                }
                if (p.has("world") && p.has("x") && p.has("y") && p.has("z") && e instanceof org.bukkit.entity.Mob mob) {
                    try {
                        mob.getPathfinder().moveTo(new Location(Bukkit.getWorld(p.get("world").getAsString()),
                            p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble()),
                            p.has("speed") ? p.get("speed").getAsDouble() : 1.0);
                    } catch (Exception ignored) {}
                    yield true;
                }
                yield false;
            }
            case "entity.teleport" -> {
                // 同 player.teleport：Folia 只支持 teleportAsync，且不阻塞等待（避免 region 线程自锁）
                entity(p).teleportAsync(new Location(Bukkit.getWorld(p.get("world").getAsString()),
                    p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(),
                    (float) p.get("yaw").getAsDouble(), (float) p.get("pitch").getAsDouble()));
                yield true;
            }
            case "entity.getLocation" -> {
                var l = entity(p).getLocation();
                yield Map.of("x", l.getX(), "y", l.getY(), "z", l.getZ(), "yaw", (double) l.getYaw(), "pitch", (double) l.getPitch(), "world", l.getWorld().getName());
            }
            case "entity.getWorld" -> entity(p).getWorld().getName();
            case "entity.isGlowing" -> entity(p).isGlowing();
            case "entity.setGlowing" -> { entity(p).setGlowing(p.get("value").getAsBoolean()); yield true; }
            case "entity.isInvulnerable" -> entity(p).isInvulnerable();
            case "entity.setInvulnerable" -> { entity(p).setInvulnerable(p.get("value").getAsBoolean()); yield true; }
            case "entity.isSilent" -> entity(p).isSilent();
            case "entity.setSilent" -> { entity(p).setSilent(p.get("value").getAsBoolean()); yield true; }
            case "entity.getPassengers" -> entity(p).getPassengers().stream().map(e -> e.getUniqueId().toString()).toList();
            case "entity.getVehicle" -> { var v = entity(p).getVehicle(); yield v != null ? v.getUniqueId().toString() : null; }
            case "entity.setCustomNameVisible" -> { entity(p).setCustomNameVisible(p.get("value").getAsBoolean()); yield true; }
            case "entity.hasGravity" -> entity(p).hasGravity();
            case "entity.setGravity" -> { entity(p).setGravity(p.get("value").getAsBoolean()); yield true; }
            case "entity.getBoundingBox" -> {
                var b = entity(p).getBoundingBox();
                yield Map.of("minX", b.getMinX(), "minY", b.getMinY(), "minZ", b.getMinZ(), "maxX", b.getMaxX(), "maxY", b.getMaxY(), "maxZ", b.getMaxZ());
            }
            // ── Potion ──────────────────────────────────────────────
            case "entity.addPotionEffect" -> {
                var type = potionType(p.get("type").getAsString());
                if (type == null) yield Map.of("err", "Unknown potion type: " + p.get("type").getAsString());
                var effect = new PotionEffect(type,
                    p.has("duration") ? p.get("duration").getAsInt() : 200,
                    p.has("amplifier") ? p.get("amplifier").getAsInt() : 0,
                    !p.has("ambient") || p.get("ambient").getAsBoolean(),
                    !p.has("particles") || p.get("particles").getAsBoolean(),
                    !p.has("icon") || p.get("icon").getAsBoolean());
                living(p).addPotionEffect(effect);
                yield true;
            }
            case "entity.removePotionEffect" -> {
                var t = potionType(p.get("type").getAsString());
                if (t != null) living(p).removePotionEffect(t);
                yield true;
            }
            case "entity.clearPotionEffects" -> { living(p).clearActivePotionEffects(); yield true; }
            case "entity.getActivePotionEffects" -> living(p).getActivePotionEffects().stream()
                .map(pe -> {
                    var m = new LinkedHashMap<String, Object>();
                    m.put("type", pe.getType().getKey().toString());
                    m.put("duration", pe.getDuration());
                    m.put("amplifier", pe.getAmplifier());
                    m.put("ambient", pe.isAmbient());
                    m.put("particles", pe.hasParticles());
                    m.put("icon", pe.hasIcon());
                    return m;
                }).toList();
            // ── Inventory（统一三寻址：uuid 玩家 / world+xyz 容器方块 / id 自定义） ──
            case "inventory.create" -> {
                var inv = Bukkit.createInventory(null, p.get("size").getAsInt(), FoliaTextUtil.toLegacy(FoliaTextUtil.parse(p.get("title"))));
                var id = p.get("id").getAsString();
                guis.put(id, inv);
                owners.put(id, p.has("_plugin") ? p.get("_plugin").getAsString() : "");
                byInv.put(inv, id);
                var reg = instances;
                if (reg != null) reg.register(id, () -> removeCustom(id));
                yield id;
            }
            case "inventory.destroy" -> {
                removeCustom(p.get("id").getAsString());
                yield true;
            }
            case "inventory.open" -> {
                var inv = guis.get(p.get("id").getAsString());
                if (inv == null) yield false;
                var pl = player(p);
                pl.openInventory(inv);
                yield true;
            }
            case "inventory.close" -> {
                var inv = guis.get(p.get("id").getAsString());
                if (inv == null) yield false;
                for (var v : new java.util.ArrayList<>(inv.getViewers())) {
                    if (v instanceof Player pl) closeOnOwnRegion(pl);
                }
                yield true;
            }
            case "inventory.closePlayer" -> {
                var inv = guis.get(p.get("id").getAsString());
                if (inv == null) yield false;
                var pl = playerOrNull(p);
                if (pl == null) yield false;
                try { pl.closeInventory(); } catch (Exception ignored) {}
                yield true;
            }
            case "inventory.getViewers" -> {
                var inv = guis.get(p.get("id").getAsString());
                if (inv == null) yield java.util.List.of();
                yield inv.getViewers().stream().filter(v -> v instanceof Player)
                    .map(v -> ((Player) v).getUniqueId().toString()).toList();
            }
            case "inventory.getSize" -> invOf(p).getSize();
            case "inventory.getContents" -> {
                var inv = invOf(p);
                var out = new java.util.ArrayList<Object>();
                for (int i = 0; i < inv.getSize(); i++) {
                    var item = inv.getItem(i);
                    out.add(item != null && item.getType() != Material.AIR ? serializeItem(item) : null);
                }
                yield out;
            }
            case "inventory.setContents" -> {
                var inv = invOf(p);
                var items = p.getAsJsonArray("items");
                for (int i = 0; i < Math.min(items.size(), inv.getSize()); i++) {
                    var el = items.get(i);
                    inv.setItem(i, el.isJsonNull() ? null : itemFromObject(el.getAsJsonObject()));
                }
                yield true;
            }
            case "inventory.getType" -> typeOf(p);
            case "inventory.getItem" -> {
                var item = invOf(p).getItem(p.get("slot").getAsInt());
                yield item != null && item.getType() != Material.AIR ? serializeItem(item) : null;
            }
            case "inventory.setItem" -> {
                var inv = invOf(p);
                if (p.has("item") && !p.get("item").isJsonNull()) {
                    inv.setItem(p.get("slot").getAsInt(), itemFromObject(p.getAsJsonObject("item")));
                } else {
                    inv.setItem(p.get("slot").getAsInt(), null);
                }
                yield true;
            }
            case "inventory.setItems" -> {
                var inv = invOf(p);
                var item = p.has("item") && !p.get("item").isJsonNull() ? itemFromObject(p.getAsJsonObject("item")) : new ItemStack(Material.AIR);
                for (var el : p.getAsJsonArray("slots")) inv.setItem(el.getAsInt(), item.clone());
                yield true;
            }
            case "inventory.fill" -> {
                var inv = invOf(p);
                var item = itemFromObject(p.getAsJsonObject("item"));
                for (int i = 0; i < inv.getSize(); i++) inv.setItem(i, item.clone());
                yield true;
            }
            case "inventory.clear" -> {
                var inv = invOf(p);
                if (p.has("slot")) inv.setItem(p.get("slot").getAsInt(), null);
                else inv.clear();
                yield true;
            }
            case "inventory.addItem" -> {
                var inv = invOf(p);
                var left = inv.addItem(itemFromObject(p.getAsJsonObject("item")));
                if (left.isEmpty()) yield 0;
                // 玩家物品栏：溢出掉落（对齐 Paper）；其他容器：返回未放入数量
                if (p.has("uuid") && !p.get("uuid").isJsonNull()) {
                    var pl = playerOrNull(p);
                    if (pl != null) {
                        left.values().forEach(rest -> pl.getWorld().dropItem(pl.getLocation(), rest));
                        yield 0;
                    }
                }
                yield left.values().stream().mapToInt(ItemStack::getAmount).sum();
            }
            case "inventory.removeItem" -> {
                // 返回未移除数量（0 = 全部移除），与 Paper 一致
                var left = invOf(p).removeItem(itemFromObject(p.getAsJsonObject("item")));
                yield left.values().stream().mapToInt(ItemStack::getAmount).sum();
            }
            // ── BossBar
            case "bossbar.create" -> {
                var bb = Bukkit.createBossBar(FoliaTextUtil.toLegacy(FoliaTextUtil.parse(p.get("title"))),
                    org.bukkit.boss.BarColor.valueOf(p.has("color") ? p.get("color").getAsString().toUpperCase() : "PURPLE"),
                    org.bukkit.boss.BarStyle.valueOf(p.has("style") ? p.get("style").getAsString().toUpperCase() : "SOLID"));
                if (p.has("progress")) bb.setProgress(p.get("progress").getAsDouble());
                if (p.has("visible") && !p.get("visible").getAsBoolean()) bb.setVisible(false);
                var id = p.get("id").getAsString();
                bars.put(id, bb);
                owners.put(id, p.has("_plugin") ? p.get("_plugin").getAsString() : "");
                var reg = instances;
                if (reg != null) reg.register(id, () -> { bars.remove(id); owners.remove(id); });
                yield id;
            }
            case "bossbar.destroy" -> {
                var bb = bars.remove(p.get("id").getAsString());
                owners.remove(p.get("id").getAsString());
                if (bb != null) { bb.removeAll(); bb.setVisible(false); }
                var reg = instances;
                if (reg != null) reg.release(p.get("id").getAsString());
                yield true;
            }
            case "bossbar.setTitle" -> { var bb = bars.get(p.get("id").getAsString()); if (bb != null) bb.setTitle(FoliaTextUtil.toLegacy(FoliaTextUtil.parse(p.get("title")))); yield true; }
            case "bossbar.setProgress" -> { var bb = bars.get(p.get("id").getAsString()); if (bb != null) bb.setProgress(p.get("progress").getAsDouble()); yield true; }
            case "bossbar.setColor" -> { var bb = bars.get(p.get("id").getAsString()); if (bb != null) bb.setColor(org.bukkit.boss.BarColor.valueOf(p.get("color").getAsString().toUpperCase())); yield true; }
            case "bossbar.setStyle" -> { var bb = bars.get(p.get("id").getAsString()); if (bb != null) bb.setStyle(org.bukkit.boss.BarStyle.valueOf(p.get("style").getAsString().toUpperCase())); yield true; }
            case "bossbar.setVisible" -> { var bb = bars.get(p.get("id").getAsString()); if (bb != null) bb.setVisible(p.get("visible").getAsBoolean()); yield true; }
            case "bossbar.addPlayer" -> { var bb = bars.get(p.get("id").getAsString()); if (bb != null) { var pl = playerOrNull(p); if (pl != null) bb.addPlayer(pl); } yield true; }
            case "bossbar.removePlayer" -> { var bb = bars.get(p.get("id").getAsString()); if (bb != null) { var pl = playerOrNull(p); if (pl != null) bb.removePlayer(pl); } yield true; }
            case "bossbar.removeAll" -> { var bb = bars.get(p.get("id").getAsString()); if (bb != null) bb.removeAll(); yield true; }
            case "bossbar.addFlag" -> { var bb = bars.get(p.get("id").getAsString()); if (bb != null) bb.addFlag(org.bukkit.boss.BarFlag.valueOf(p.get("flag").getAsString().toUpperCase())); yield true; }
            case "bossbar.removeFlag" -> { var bb = bars.get(p.get("id").getAsString()); if (bb != null) bb.removeFlag(org.bukkit.boss.BarFlag.valueOf(p.get("flag").getAsString().toUpperCase())); yield true; }
            // ── Scoreboard（Bukkit 计分板为全局对象：全部 GLOBAL；setPlayerBoard 按玩家） ──
            case "scoreboard.createBoard" -> {
                var id = p.get("id").getAsString();
                // Folia 约束：不支持独立计分板（getNewScoreboard 抛 UnsupportedOperationException）——
                // 句柄映射到主计分板（全局安全），board 参数语义保持（多句柄共享主板，实机验证 2026-08-13）
                boards.put(id, Bukkit.getScoreboardManager().getMainScoreboard());
                yield id;
            }
            case "scoreboard.deleteBoard" -> { boards.remove(p.get("id").getAsString()); yield true; }
            case "scoreboard.createObjective" -> {
                var sb = sb(p);
                var name = p.get("name").getAsString();
                var criteria = p.get("criteria").getAsString();
                var displayName = FoliaTextUtil.parse(p.get("displayName"));
                try {
                    var obj = sb.registerNewObjective(name, criteria, displayName);
                    yield Map.of("name", obj.getName(), "displayName", p.get("displayName").getAsString(), "criteria", obj.getCriteria());
                } catch (UnsupportedOperationException e) {
                    // Folia 限制：不支持注册新 objective（全部重载抛 UnsupportedOperationException，反编译确认）——
                    // 已存在的（世界保存/其他插件注册）则更新 displayName；否则返回明确错误
                    var existing = sb.getObjective(name);
                    if (existing != null) {
                        existing.setDisplayName(FoliaTextUtil.toLegacy(displayName));
                        yield Map.of("name", existing.getName(), "displayName", p.get("displayName").getAsString(), "criteria", existing.getCriteria());
                    }
                    yield Map.of("err", "Folia does not support creating new objectives");
                } catch (IllegalArgumentException e) {
                    var existing = sb.getObjective(name);
                    if (existing != null) {
                        existing.setDisplayName(FoliaTextUtil.toLegacy(displayName));
                        yield Map.of("name", existing.getName(), "displayName", p.get("displayName").getAsString(), "criteria", existing.getCriteria());
                    }
                    throw e;
                }
            }
            case "scoreboard.deleteObjective" -> { var obj = sb(p).getObjective(p.get("name").getAsString()); if (obj != null) obj.unregister(); yield true; }
            case "scoreboard.getObjectives" -> {
                yield sb(p).getObjectives().stream().map(o -> {
                    var m = new LinkedHashMap<String, Object>();
                    m.put("name", o.getName());
                    m.put("criteria", o.getCriteria());
                    m.put("displaySlot", o.getDisplaySlot() != null ? o.getDisplaySlot().name() : null);
                    return m;
                }).toList();
            }
            case "scoreboard.setObjectiveDisplay" -> {
                var obj = sb(p).getObjective(p.get("name").getAsString());
                if (obj == null) yield false;
                if (p.has("slot") && !p.get("slot").isJsonNull()) obj.setDisplaySlot(org.bukkit.scoreboard.DisplaySlot.valueOf(p.get("slot").getAsString()));
                else obj.setDisplaySlot(null);
                yield true;
            }
            case "scoreboard.getScore" -> {
                var obj = sb(p).getObjective(p.get("objective").getAsString());
                if (obj == null) yield null;
                try { yield obj.getScore(p.get("entry").getAsString()).getScore(); }
                catch (Exception e) { yield null; }
            }
            case "scoreboard.setScore" -> {
                var obj = sb(p).getObjective(p.get("objective").getAsString());
                if (obj == null) yield false;
                obj.getScore(p.get("entry").getAsString()).setScore(p.get("value").getAsInt());
                yield true;
            }
            case "scoreboard.resetScore" -> { var obj = sb(p).getObjective(p.get("objective").getAsString()); if (obj != null) sb(p).resetScores(p.get("entry").getAsString()); yield true; }
            case "scoreboard.createTeam" -> {
                // Folia 限制：不支持注册新 team（registerNewTeam 抛 UnsupportedOperationException，反编译确认）
                var t2 = sb(p).getTeam(p.get("name").getAsString());
                if (t2 != null) yield Map.of("name", t2.getName());
                yield Map.of("err", "Folia does not support creating new teams");
            }
            case "scoreboard.deleteTeam" -> { var team = sb(p).getTeam(p.get("name").getAsString()); if (team != null) team.unregister(); yield true; }
            case "scoreboard.getTeam" -> { yield serializeTeam(sb(p).getTeam(p.get("name").getAsString())); }
            case "scoreboard.getTeams" -> { yield sb(p).getTeams().stream().map(FoliaTasks::serializeTeam).filter(java.util.Objects::nonNull).toList(); }
            case "scoreboard.setTeamDisplayName" -> {
                var t = sb(p).getTeam(p.get("name").getAsString());
                if (t == null) yield false;
                t.setDisplayName(FoliaTextUtil.toLegacy(FoliaTextUtil.parse(p.get("displayName"))));
                yield true;
            }
            case "scoreboard.setTeamPrefix" -> {
                var t = sb(p).getTeam(p.get("name").getAsString());
                if (t == null) yield false;
                t.setPrefix(FoliaTextUtil.toLegacy(FoliaTextUtil.parse(p.get("prefix"))));
                yield true;
            }
            case "scoreboard.setTeamSuffix" -> {
                var t = sb(p).getTeam(p.get("name").getAsString());
                if (t == null) yield false;
                t.setSuffix(FoliaTextUtil.toLegacy(FoliaTextUtil.parse(p.get("suffix"))));
                yield true;
            }
            case "scoreboard.setTeamColor" -> {
                var t = sb(p).getTeam(p.get("name").getAsString());
                if (t == null) yield false;
                t.setColor(org.bukkit.ChatColor.valueOf(p.get("color").getAsString().toUpperCase()));
                yield true;
            }
            case "scoreboard.setTeamFriendlyFire" -> {
                var t = sb(p).getTeam(p.get("name").getAsString());
                if (t == null) yield false;
                t.setAllowFriendlyFire(p.get("allow").getAsBoolean());
                yield true;
            }
            case "scoreboard.setTeamSeeInvisible" -> {
                var t = sb(p).getTeam(p.get("name").getAsString());
                if (t == null) yield false;
                t.setCanSeeFriendlyInvisibles(p.get("canSee").getAsBoolean());
                yield true;
            }
            case "scoreboard.setTeamOption" -> {
                var t = sb(p).getTeam(p.get("name").getAsString());
                if (t == null) yield false;
                t.setOption(org.bukkit.scoreboard.Team.Option.valueOf(p.get("option").getAsString().toUpperCase()),
                    org.bukkit.scoreboard.Team.OptionStatus.valueOf(p.get("value").getAsString().toUpperCase()));
                yield true;
            }
            case "scoreboard.teamAddEntry" -> {
                var t = sb(p).getTeam(p.get("name").getAsString());
                if (t == null) yield false;
                t.addEntry(p.get("entry").getAsString());
                yield true;
            }
            case "scoreboard.teamRemoveEntry" -> {
                var t = sb(p).getTeam(p.get("name").getAsString());
                if (t == null) yield false;
                t.removeEntry(p.get("entry").getAsString());
                yield true;
            }
            case "scoreboard.teamGetEntries" -> {
                var t = sb(p).getTeam(p.get("name").getAsString());
                yield t != null ? new java.util.ArrayList<>(t.getEntries()) : java.util.List.of();
            }
            case "scoreboard.setPlayerBoard" -> {
                var pl = playerOrNull(p);
                if (pl == null) yield false;
                if (p.has("board") && !p.get("board").isJsonNull()) {
                    var b = boards.get(p.get("board").getAsString());
                    if (b != null) { pl.setScoreboard(b); yield true; }
                    yield false;
                }
                pl.setScoreboard(Bukkit.getScoreboardManager().getMainScoreboard());
                yield true;
            }
            // ── Recipe（全局） ────────────────────────────────────────
            case "recipe.add" -> {
                try {
                    var rtype = p.get("type").getAsString();
                    var nk = recipeKey(p.get("key").getAsString());
                    boolean ok = switch (rtype) {
                        case "shaped" -> { addShaped(nk, p); yield true; }
                        case "shapeless" -> { addShapeless(nk, p); yield true; }
                        case "furnace" -> { Bukkit.getServer().addRecipe(addFurnace(nk, "furnace", p)); yield true; }
                        case "blast" -> { Bukkit.getServer().addRecipe(addFurnace(nk, "blasting", p)); yield true; }
                        case "smoker" -> { Bukkit.getServer().addRecipe(addFurnace(nk, "smoking", p)); yield true; }
                        case "campfire" -> { Bukkit.getServer().addRecipe(addCampfire(nk, p)); yield true; }
                        default -> false;
                    };
                    yield ok;
                } catch (Exception e) {
                    yield Map.of("err", e.getMessage() != null ? e.getMessage() : e.toString());
                }
            }
            case "recipe.remove" -> { Bukkit.removeRecipe(recipeKey(p.get("key").getAsString())); yield true; }
            case "recipe.getForItem" -> {
                var item = itemFromObject(p.getAsJsonObject("item"));
                yield Bukkit.getRecipesFor(item).stream().map(r -> ((org.bukkit.Keyed) r).getKey().toString()).toList();
            }
            // ── Advancement（基于玩家） ────────────────────────────────
            case "advancement.grant" -> {
                var pl = player(p);
                var adv = Bukkit.getAdvancement(advKey(p.get("key").getAsString()));
                if (adv == null) yield false;
                for (var crit : adv.getCriteria()) pl.getAdvancementProgress(adv).awardCriteria(crit);
                yield true;
            }
            case "advancement.revoke" -> {
                var pl = player(p);
                var adv = Bukkit.getAdvancement(advKey(p.get("key").getAsString()));
                if (adv == null) yield false;
                for (var crit : adv.getCriteria()) pl.getAdvancementProgress(adv).revokeCriteria(crit);
                yield true;
            }
            case "advancement.getProgress" -> {
                var pl = player(p);
                var adv = Bukkit.getAdvancement(advKey(p.get("key").getAsString()));
                if (adv == null) yield null;
                var prog = pl.getAdvancementProgress(adv);
                var awarded = new java.util.ArrayList<String>();
                var remaining = new java.util.ArrayList<String>();
                for (var crit : adv.getCriteria()) {
                    if (prog.getAwardedCriteria().contains(crit)) awarded.add(crit);
                    else remaining.add(crit);
                }
                yield Map.of("awardedCriteria", awarded, "remainingCriteria", remaining);
            }
            case "advancement.awardCriteria" -> {
                var pl = player(p);
                var adv = Bukkit.getAdvancement(advKey(p.get("key").getAsString()));
                if (adv == null) yield false;
                pl.getAdvancementProgress(adv).awardCriteria(p.get("criteria").getAsString());
                yield true;
            }
            case "advancement.revokeCriteria" -> {
                var pl = player(p);
                var adv = Bukkit.getAdvancement(advKey(p.get("key").getAsString()));
                if (adv == null) yield false;
                pl.getAdvancementProgress(adv).revokeCriteria(p.get("criteria").getAsString());
                yield true;
            }
            // ── PDC（在目标 region 线程上执行，实体/方块引用安全） ─────────
            case "pdc.get" -> { var h = pdcHolder(p); yield h != null ? h.getPersistentDataContainer().get(pdcKey(p), PersistentDataType.STRING) : null; }
            case "pdc.set" -> {
                var h = pdcHolder(p);
                if (h == null) yield false;
                h.getPersistentDataContainer().set(pdcKey(p), PersistentDataType.STRING, p.get("value").getAsString());
                // 方块持有者（TileState 快照）：不 update() 修改不会写回世界（2026-08-13 审计修复）
                if (h instanceof org.bukkit.block.TileState ts) { try { ts.update(); } catch (Exception ignored) {} }
                yield true;
            }
            case "pdc.has" -> { var h = pdcHolder(p); yield h != null && h.getPersistentDataContainer().has(pdcKey(p), PersistentDataType.STRING); }
            case "pdc.remove" -> { var h = pdcHolder(p); if (h != null) { h.getPersistentDataContainer().remove(pdcKey(p)); if (h instanceof org.bukkit.block.TileState ts) { try { ts.update(); } catch (Exception ignored) {} } } yield h != null; }
            case "pdc.keys" -> { var h = pdcHolder(p); yield h != null ? h.getPersistentDataContainer().getKeys().stream().map(NamespacedKey::toString).toList() : java.util.List.of(); }
            case "pdc.getAll" -> {
                var h = pdcHolder(p);
                if (h == null) yield Map.of();
                var pdc = h.getPersistentDataContainer();
                var ns = pluginNamespace(p);
                var out = new LinkedHashMap<String, Object>();
                for (var k : pdc.getKeys()) {
                    if (!k.getNamespace().equals(ns)) continue;
                    var v = pdc.get(k, PersistentDataType.STRING);
                    if (v != null) out.put(k.getKey(), v);
                }
                yield out;
            }
            // ── Material（静态判断，全局） ───────────────────────────
            case "material.isSolid" -> Material.matchMaterial(p.get("type").getAsString()).isSolid();
            case "material.isAir" -> Material.matchMaterial(p.get("type").getAsString()).isAir();
            case "material.getMaxDurability" -> {
                var mat = Material.matchMaterial(p.get("type").getAsString());
                if (mat == null) throw new IllegalArgumentException("Unknown material: " + p.get("type").getAsString());
                yield mat.getMaxDurability();
            }
            case "server.getMaterials" -> allMaterials().stream()
                .map(m -> {
                    var o = new LinkedHashMap<String, Object>();
                    o.put("key", m.getKey().toString());
                    o.put("isBlock", m.isBlock());
                    o.put("isItem", m.isItem());
                    return o;
                }).toList();
            case "server.getBlocks" -> allMaterials().stream()
                .filter(Material::isBlock).map(m -> m.getKey().toString()).toList();
            case "server.getItems" -> allMaterials().stream()
                .filter(Material::isItem).map(m -> m.getKey().toString()).toList();
            // ── World ───────────────────────────────────────────────
            case "world.get" -> {
                var w = Bukkit.getWorld(p.get("name").getAsString());
                yield w != null ? Map.of("name", w.getName()) : null;
            }
            case "world.getAll" -> Bukkit.getWorlds().stream().map(w -> Map.of("name", w.getName())).toList();
            // 只读快照（全局状态：由 getScheduler/ownedHere 强制 GLOBAL）
            case "world.snap" -> {
                var w = world(p);
                var m = new LinkedHashMap<String, Object>();
                m.put("name", w.getName());
                m.put("time", w.getTime());
                m.put("fullTime", w.getFullTime());
                m.put("storm", w.hasStorm());
                m.put("thundering", w.isThundering());
                m.put("difficulty", w.getDifficulty().name().toLowerCase(java.util.Locale.ROOT));
                m.put("spawnLocation", loc(w.getSpawnLocation()));
                m.put("seed", w.getSeed());
                m.put("environment", w.getEnvironment().name());
                try { m.put("worldType", w.getWorldType().name()); } catch (Exception e) { m.put("worldType", null); }
                var rules = new LinkedHashMap<String, Object>();
                for (var f : org.bukkit.GameRule.class.getFields()) {
                    try {
                        @SuppressWarnings({"rawtypes", "unchecked"})
                        org.bukkit.GameRule rule = (org.bukkit.GameRule) f.get(null);
                        var v = w.getGameRuleValue(rule);
                        rules.put(gameRuleCamel(f.getName()), v != null ? String.valueOf(v) : null);
                    } catch (Exception ignored) { /* 版本差异字段：跳过 */ }
                }
                m.put("gameRules", rules);
                var b = w.getWorldBorder();
                var border = new LinkedHashMap<String, Object>();
                border.put("centerX", b.getCenter().getX());
                border.put("centerZ", b.getCenter().getZ());
                border.put("size", b.getSize());
                border.put("damageAmount", b.getDamageAmount());
                border.put("damageBuffer", b.getDamageBuffer());
                border.put("warningDistance", b.getWarningDistance());
                border.put("warningTime", b.getWarningTime());
                m.put("border", border);
                yield m;
            }
            case "world.getTime" -> world(p).getTime();
            case "world.setTime" -> { world(p).setTime(p.get("value").getAsLong()); yield true; }
            case "world.getStorm" -> world(p).hasStorm();
            case "world.setStorm" -> { world(p).setStorm(p.get("value").getAsBoolean()); yield true; }
            case "world.getThundering" -> world(p).isThundering();
            case "world.setThundering" -> { world(p).setThundering(p.get("value").getAsBoolean()); yield true; }
            case "world.getDifficulty" -> world(p).getDifficulty().name().toLowerCase();
            case "world.setDifficulty" -> { world(p).setDifficulty(Difficulty.valueOf(p.get("value").getAsString().toUpperCase())); yield true; }
            case "world.getSpawnLocation" -> {
                var l = world(p).getSpawnLocation();
                yield Map.of("x", l.getX(), "y", l.getY(), "z", l.getZ(), "yaw", (double) l.getYaw(), "pitch", (double) l.getPitch());
            }
            case "world.setSpawnLocation" -> { world(p).setSpawnLocation(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt()); yield true; }
            case "world.getGameRule" -> {
                var r = gameRule(p.get("rule").getAsString());
                yield r != null ? gameRuleRead(world(p), r) : null;
            }
            case "world.setGameRule" -> {
                var r = gameRule(p.get("rule").getAsString());
                if (r == null) yield false;
                gameRuleWrite(world(p), r, p.get("value"));
                yield true;
            }
            case "world.getBiome" -> { Object b = world(p).getBiome(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt()); if (b instanceof org.bukkit.Keyed k) yield k.getKey().toString(); try { yield String.valueOf(b.getClass().getMethod("getKey").invoke(b)); } catch (ReflectiveOperationException e) { yield String.valueOf(b); } }
            case "world.getHighestBlockY" -> world(p).getHighestBlockYAt(p.get("x").getAsInt(), p.get("z").getAsInt());
            case "world.getSeed" -> world(p).getSeed();
            case "world.getEnvironment" -> world(p).getEnvironment().name();
            case "world.getWorldType" -> { try { yield world(p).getWorldType().name(); } catch (Exception e) { yield null; } }
            case "world.getGameRules" -> java.util.Arrays.stream(world(p).getGameRules()).map(FoliaTasks::gameRuleCamel).toList();
            case "world.getBorder" -> {
                var b = world(p).getWorldBorder();
                var m = new LinkedHashMap<String, Object>();
                m.put("centerX", b.getCenter().getX());
                m.put("centerZ", b.getCenter().getZ());
                m.put("size", b.getSize());
                m.put("damageAmount", b.getDamageAmount());
                m.put("damageBuffer", b.getDamageBuffer());
                m.put("warningDistance", b.getWarningDistance());
                m.put("warningTime", b.getWarningTime());
                yield m;
            }
            case "world.setBorderCenter" -> { world(p).getWorldBorder().setCenter(p.get("x").getAsDouble(), p.get("z").getAsDouble()); yield true; }
            case "world.setBorderSize" -> { world(p).getWorldBorder().setSize(p.get("size").getAsDouble()); yield true; }
            case "world.setBorderDamage" -> {
                var b = world(p).getWorldBorder();
                if (p.has("amount")) b.setDamageAmount(p.get("amount").getAsDouble());
                if (p.has("buffer")) b.setDamageBuffer(p.get("buffer").getAsDouble());
                yield true;
            }
            case "world.setBorderWarning" -> {
                var b = world(p).getWorldBorder();
                if (p.has("distance")) b.setWarningDistance(p.get("distance").getAsInt());
                if (p.has("time")) b.setWarningTime(p.get("time").getAsInt());
                yield true;
            }
            case "world.setBorderMoving" -> {
                var b = world(p).getWorldBorder();
                b.setSize(p.get("from").getAsDouble());
                b.setSize(p.get("to").getAsDouble(), p.get("seconds").getAsLong());
                yield true;
            }
            case "world.isChunkLoaded" -> world(p).isChunkLoaded(p.get("x").getAsInt(), p.get("z").getAsInt());
            case "world.isChunkGenerated" -> world(p).isChunkGenerated(p.get("x").getAsInt(), p.get("z").getAsInt());
            case "world.loadChunk" -> { world(p).loadChunk(p.get("x").getAsInt(), p.get("z").getAsInt()); yield true; }
            case "world.unloadChunk" -> world(p).unloadChunk(p.get("x").getAsInt(), p.get("z").getAsInt());
            case "world.getChunkAt" -> {
                var c = world(p).getChunkAt(p.get("x").getAsInt(), p.get("z").getAsInt());
                yield Map.of("x", c.getX(), "z", c.getZ(), "world", c.getWorld().getName());
            }
            case "world.playSound" -> {
                var w = world(p);
                try {
                    w.playSound(loc(p), p.has("sound") ? p.get("sound").getAsString() : "block.note_block.pling",
                        SoundCategory.MASTER,
                        p.has("volume") ? (float) p.get("volume").getAsDouble() : 1.0f,
                        p.has("pitch") ? (float) p.get("pitch").getAsDouble() : 1.0f);
                } catch (Exception ignored) {}
                yield true;
            }
            case "world.spawnParticle" -> { spawnParticle(p); yield true; }
            case "world.getBlockLightLevel" -> world(p).getBlockAt(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt()).getLightFromBlocks();
            case "world.getSkyLightLevel" -> world(p).getBlockAt(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt()).getLightFromSky();
            case "world.getBlock" -> {
                var b = world(p).getBlockAt(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
                // BlockData.getAsString() → "minecraft:stone[waterlogged=true,level=8]"，拆分 type + state；
                // 键值层面保留类型：布尔/数字值输出为对应 JSON 类型（非全部字符串）
                var str = b.getBlockData().getAsString();
                var state = new LinkedHashMap<String, Object>();
                var lb = str.indexOf('[');
                if (lb > 0) {
                    var inner = str.substring(lb + 1, str.indexOf(']'));
                    for (var kv : inner.split(",")) {
                        var parts = kv.split("=");
                        if (parts.length == 2) state.put(parts[0].trim(), stateValue(parts[1].trim()));
                    }
                    str = str.substring(0, lb);
                }
                // 与 Paper/规范一致：返回完整坐标字段（API 用 r.x/r.y/r.z/r.world 构造 Location）
                yield Map.of("type", b.getType().getKey().toString(), "state", state,
                    "x", b.getX(), "y", b.getY(), "z", b.getZ(), "world", world(p).getName());
            }
            case "world.setBlock" -> {
                var mat = Material.matchMaterial(p.get("blockType").getAsString());
                if (mat == null) yield Map.of("err", "Unknown block type: " + p.get("blockType").getAsString());
                var b = world(p).getBlockAt(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
                if (p.has("state") && p.get("state").isJsonObject() && p.getAsJsonObject("state").size() > 0) {
                    var sb = new StringBuilder(mat.getKey().toString()).append('[');
                    var first = true;
                    for (var e : p.getAsJsonObject("state").entrySet()) {
                        if (!first) sb.append(',');
                        sb.append(e.getKey()).append('=').append(e.getValue().getAsString());
                        first = false;
                    }
                    sb.append(']');
                    b.setBlockData(Bukkit.createBlockData(sb.toString()));
                } else {
                    b.setType(mat);
                }
                yield true;
            }
            case "world.getEntities" -> world(p).getEntities().stream().map(e -> e.getUniqueId().toString()).toList();
            // 全局玩家表过滤（World#getPlayers 在 Folia 上是 region 范围的；Core 合同要求世界范围）
            case "world.getPlayers" -> {
                var w = world(p);
                yield Bukkit.getOnlinePlayers().stream()
                    .filter(pl -> { try { return w.equals(pl.getWorld()); } catch (Exception e) { return false; } })
                    .map(pl -> pl.getUniqueId().toString()).toList();
            }
            case "world.getNearbyEntities" -> {
                var w = world(p);
                var r = p.get("radius").getAsDouble();
                yield w.getNearbyEntities(new Location(w, p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble()), r, r, r)
                    .stream().map(e -> e.getUniqueId().toString()).toList();
            }
            case "world.dropItem" -> { world(p).dropItemNaturally(loc(p), itemOf(p)); yield true; }
            case "world.strikeLightning" -> { world(p).strikeLightning(loc(p)); yield true; }
            case "world.strikeLightningEffect" -> { world(p).strikeLightningEffect(loc(p)); yield true; }
            case "world.createExplosion" -> {
                world(p).createExplosion(loc(p), p.has("power") ? (float) p.get("power").getAsDouble() : 4.0f,
                    p.has("setFire") && p.get("setFire").getAsBoolean(),
                    !p.has("breakBlocks") || p.get("breakBlocks").getAsBoolean());
                yield true;
            }
            case "world.spawnEntity" -> world(p).spawnEntity(loc(p), entityTypeOf(p.get("type").getAsString())).getUniqueId().toString();
            case "world.spawnItem" -> {
                // 与 Paper/规范一致：item 对象（{type, amount, meta?}）；兼容旧 itemType 字符串
                ItemStack it;
                if (p.has("item") && p.get("item").isJsonObject()) it = itemFromObject(p.getAsJsonObject("item"));
                else if (p.has("itemType")) it = itemOf(p);
                else it = new ItemStack(Material.STONE);
                yield world(p).dropItem(loc(p), it).getUniqueId().toString();
            }
            // ── Chunk 快照（x/z 为区块坐标；索引基准 = server.getBlocks 数组下标） ──
            case "chunk.getSnapshot" -> {
                var w = world(p);
                var chunk = w.getChunkAt(p.get("x").getAsInt(), p.get("z").getAsInt());
                var snap = chunk.getChunkSnapshot();
                int minY = w.getMinHeight();
                int height = w.getMaxHeight() - minY;
                var idx = new short[16 * 16 * height];
                int n = 0;
                for (int y = 0; y < height; y++) {
                    for (int z = 0; z < 16; z++) {
                        for (int x = 0; x < 16; x++) {
                            idx[n++] = blockIndex(snap.getBlockData(x, y + minY, z).getMaterial().getKey().toString());
                        }
                    }
                }
                yield Map.of("data", encodeShorts(idx), "minY", minY, "height", height);
            }
            case "chunk.getTopSnapshot" -> {
                var w = world(p);
                int cx = p.get("x").getAsInt();
                int cz = p.get("z").getAsInt();
                var chunk = w.getChunkAt(cx, cz);
                int minY = w.getMinHeight();
                var idx = new short[256];
                var heights = new short[256];
                int n = 0;
                for (int z = 0; z < 16; z++) {
                    for (int x = 0; x < 16; x++) {
                        int y = w.getHighestBlockYAt(cx * 16 + x, cz * 16 + z);
                        heights[n] = (short) y;
                        idx[n++] = y < minY ? AIR_INDEX : blockIndex(chunk.getBlock(x, y, z).getType().getKey().toString());
                    }
                }
                var out = new LinkedHashMap<String, Object>();
                out.put("data", encodeShorts(idx));
                if (p.has("withHeight") && p.get("withHeight").getAsBoolean()) out.put("height", encodeShorts(heights));
                yield out;
            }
            case "block.breakNaturally" -> {
                var b = world(p).getBlockAt(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
                if (p.has("item") && p.get("item").isJsonObject()) yield b.breakNaturally(itemFromObject(p.getAsJsonObject("item")));
                yield b.breakNaturally();
            }
            // ── Server / Event ───────────────────────────────────────
            // Folia 的 Bukkit.broadcast 在 global 路由下只到控制台（不发给玩家）；逐玩家发送（含控制台）。
            case "server.broadcast" -> {
                var component = FoliaTextUtil.parse(p.get("message"));
                for (var online : Bukkit.getOnlinePlayers()) online.sendMessage(component);
                Bukkit.getConsoleSender().sendMessage(component);
                yield true;
            }
            case "server.getMotd" -> Bukkit.getMotd();
            case "server.getVersion" -> Bukkit.getVersion();
            case "server.getMaxPlayers" -> Bukkit.getMaxPlayers();
            case "server.setMotd" -> { Bukkit.getServer().setMotd(FoliaTextUtil.toLegacy(FoliaTextUtil.parse(p.get("motd")))); yield true; }
            case "server.getTps" -> {
                // Folia 无全局 TPS 概念：三个值均返回 null（JsonObject 显式携带 null——
                // Gson 默认丢弃 Map 的 null 值，JS 侧会收到 {}），插件侧据此判断不可用
                var tps = new com.google.gson.JsonObject();
                tps.add("tps1m", com.google.gson.JsonNull.INSTANCE);
                tps.add("tps5m", com.google.gson.JsonNull.INSTANCE);
                tps.add("tps15m", com.google.gson.JsonNull.INSTANCE);
                yield tps;
            }
            case "event.subscribe" -> { FoliaEventBridge.subscribe(p); yield true; }
            case "event.unsubscribe" -> { FoliaEventBridge.unsubscribe(p); yield true; }
            case "event.complete" -> { FoliaEventBridge.complete(p); yield true; }
            // Permission check（请求/响应，独立于事件桥）
            case "permission.subscribeCheck" -> {
                FoliaPermissionBridge.subscribe(p.get("pluginName").getAsString(), p.get("callbackId").getAsString());
                yield true;
            }
            case "permission.unsubscribeCheck" -> {
                FoliaPermissionBridge.unsubscribe(p.get("pluginName").getAsString());
                yield true;
            }
            case "permission.complete" -> {
                var checkId = p.get("checkId").getAsString();
                Object payload = p.has("allowed") && !p.get("allowed").isJsonNull()
                    ? new java.util.LinkedHashMap<String, Object>(java.util.Map.of("allowed", p.get("allowed").getAsBoolean()))
                    : new java.util.LinkedHashMap<String, Object>();
                yeow.channel.SyncCallbackHelper.complete(checkId, payload);
                yield true;
            }
            case "command.register" -> { FoliaCommandBridge.register(p); yield true; }
            case "command.dispatch" -> Bukkit.dispatchCommand(Bukkit.getConsoleSender(), p.get("command").getAsString());
            case "command.unregisterAll" -> { FoliaCommandBridge.unregisterAll(p.get("pluginName").getAsString()); yield true; }
            case "command.tabComplete" -> {
                var cb = p.get("callbackId").getAsString();
                var compsJson = p.has("completions") && !p.get("completions").isJsonNull() ? p.get("completions").toString() : "[]";
                yeow.channel.SyncCallbackHelper.complete(cb, gson.fromJson(compsJson, Object.class));
                yield true;
            }
            case "permission.register" -> {
                var node = p.get("node").getAsString();
                var def = p.has("default") && !p.get("default").isJsonNull() ? p.get("default").getAsString() : "none";
                FoliaPermissionRegistry.register(node, def);
                yield true;
            }
            default -> throw new yeow.NotImplementedException(taskType);
        };
    }

    private static Player player(JsonObject p) {
        var pl = playerOrNull(p);
        if (pl == null) throw new IllegalArgumentException("Player not found");
        return pl;
    }

    /** blockType + state 解析（与 world.setBlock 同语义：blockType 宽松匹配，state 构建规范方块数据字符串）。 */
    private static org.bukkit.block.data.BlockData blockData(JsonObject p) {
        var mat = Material.matchMaterial(p.get("blockType").getAsString());
        if (mat == null) throw new IllegalArgumentException("Unknown block type: " + p.get("blockType").getAsString());
        if (p.has("state") && p.get("state").isJsonObject() && p.getAsJsonObject("state").size() > 0) {
            var sb = new StringBuilder(mat.getKey().toString()).append('[');
            var first = true;
            for (var e : p.getAsJsonObject("state").entrySet()) {
                if (!first) sb.append(',');
                sb.append(e.getKey()).append('=').append(e.getValue().getAsString());
                first = false;
            }
            sb.append(']');
            return Bukkit.createBlockData(sb.toString());
        }
        return mat.createBlockData();
    }

    private static Player playerOrNull(JsonObject p) {
        var id = p.has("uuid") ? p.get("uuid").getAsString() : (p.has("identifier") ? p.get("identifier").getAsString() : null);
        if (id == null) return null;
        return resolvePlayer(id);
    }

    /** uuid（36 位含连字符）按 UUID 解析，否则按玩家名解析。 */
    private static Player resolvePlayer(String id) {
        return id.contains("-") && id.length() == 36 ? Bukkit.getPlayer(UUID.fromString(id)) : Bukkit.getPlayer(id);
    }

    private static UUID uuid(JsonObject p) {
        var id = p.has("uuid") ? p.get("uuid").getAsString() : p.get("identifier").getAsString();
        return UUID.fromString(id);
    }

    private static LivingEntity living(JsonObject p) {
        var e = entity(p);
        if (!(e instanceof LivingEntity le)) throw new IllegalArgumentException("Not a living entity");
        return le;
    }

    /**
     * 实体解析（执行体）：**先查玩家表**——`Bukkit.getPlayer` 走并发玩家表，任意线程安全；
     * `Bukkit.getEntity` 会访问区块实体表（Folia AsyncCatcher：必须在属主 region 线程调用），
     * 只在其未命中时调用（执行体运行在目标 region/全局线程上，属安全上下文）。
     */
    private static Entity entityOf(UUID uuid) {
        var pl = Bukkit.getPlayer(uuid);
        if (pl != null) return pl;
        return Bukkit.getEntity(uuid);
    }

    /** 执行体实体解析：找不到抛异常（其余操作语义 = 明确错误）。 */
    private static Entity entity(JsonObject p) {
        var e = entityOf(uuid(p));
        if (e == null) throw new IllegalArgumentException("Entity not found");
        return e;
    }

    /** 执行体实体解析（查询语义）：找不到返回 null（entity.get 与 Paper 对齐）。 */
    private static Entity entityOrNull(JsonObject p) {
        try { return entity(p); } catch (Exception e) { return null; }
    }

    /** 缺失语义为"返回 null/false"的查询类任务（与 Paper 行为对齐）；其余操作缺失时报错。 */
    private static boolean isMissingQuery(String taskType) {
        return taskType.equals("player.get") || taskType.equals("player.isOnline") || taskType.equals("entity.get");
    }

    private static World world(JsonObject p) {
        var w = Bukkit.getWorld(p.get("world").getAsString());
        if (w == null) throw new IllegalArgumentException("World not found");
        return w;
    }

    private static Location loc(JsonObject p) {
        return new Location(world(p), p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble());
    }

    private static ItemStack itemOf(JsonObject p) {
        if (p.has("item") && p.get("item").isJsonObject()) return itemFromObject(p.getAsJsonObject("item")); // 统一物品对象（ItemStack 形状）
        var mat = Material.matchMaterial(p.get("itemType").getAsString());
        if (mat == null) throw new IllegalArgumentException("Unknown item: " + p.get("itemType").getAsString());
        return new ItemStack(mat, p.has("amount") ? p.get("amount").getAsInt() : 1); // 旧式 itemType 兼容
    }

    /**
     * 实体类型解析：协议统一使用 minecraft 键（如 `minecraft:zombie`，与 entity.getType 输出一致）；
     * 兼容旧式 Bukkit 枚举名（如 `ZOMBIE`）。
     */
    private static EntityType entityTypeOf(String s) {
        var key = NamespacedKey.fromString(s);
        if (key != null) {
            var t = (org.bukkit.entity.EntityType) RegistryCompat.lookup(key, "ENTITY_TYPE");
            if (t != null) return t;
        }
        var v = (EntityType) yeow.compat.RegistryCompat.constant(EntityType.class, s);
            if (v != null) return v;
            throw new IllegalArgumentException("unsupported entity type on this server version: " + s);
    }

    /**
     * 药水效果类型解析（值域附录 R1）：协议统一使用 minecraft 注册键（如 `minecraft:speed`）；
     * 兼容旧式 Bukkit 枚举名（如 `SPEED`，大小写不敏感）。
     */
    private static PotionEffectType potionType(String s) {
        var key = NamespacedKey.fromString(s);
        if (key != null) {
            var t = (PotionEffectType) RegistryCompat.lookup(key, "EFFECT", "POTION_EFFECT_TYPE");
            if (t != null) return t;
        }
        var v = (PotionEffectType) yeow.compat.RegistryCompat.constant(PotionEffectType.class, s);
            if (v != null) return v;
            return null;
    }

    /**
     * 粒子类型解析（值域附录 R1）：协议统一使用 minecraft 注册键（如 `minecraft:flame`）；
     * 兼容旧式 Bukkit 枚举名（如 `FLAME`，大小写不敏感）。
     */
    private static org.bukkit.Particle particleOf(String s) {
        var key = NamespacedKey.fromString(s);
        if (key != null) {
            var t = (org.bukkit.Particle) RegistryCompat.lookup(key, "PARTICLE_TYPE");
            if (t != null) return t;
        }
        var v = (org.bukkit.Particle) yeow.compat.RegistryCompat.constant(org.bukkit.Particle.class, s);
            if (v != null) return v;
            throw new IllegalArgumentException("unsupported particle on this server version: " + s);
    }

    /**
     * 属性类型解析（值域附录 R1）：协议统一使用 minecraft 注册键（如 `minecraft:attack_damage`，
     * 与 serializeItem 输出一致）；兼容旧式 Bukkit 枚举名（如 `ATTACK_DAMAGE`，大小写不敏感）。
     */
    private static org.bukkit.attribute.Attribute attributeOf(String s) {
        var key = NamespacedKey.fromString(s);
        if (key != null) {
            var t = (org.bukkit.attribute.Attribute) RegistryCompat.lookup(key, "ATTRIBUTE");
            if (t != null) return t;
        }
        try { return org.bukkit.attribute.Attribute.valueOf(s.toUpperCase()); } catch (Exception e) { return null; }
    }

    /** 读：按规则**声明类型**归一化（个别版本的类型化 getter 返回 String，需还原为 JSON 原生类型）。 */
    @SuppressWarnings({"unchecked", "rawtypes"})
    private static Object gameRuleRead(org.bukkit.World w, org.bukkit.GameRule rule) {
        var t = rule.getType();
        Object raw = w.getGameRuleValue(rule);
        if (raw instanceof String s) {
            if (t == Boolean.class) return Boolean.parseBoolean(s);
            if (t == Integer.class) { try { return Integer.parseInt(s.trim()); } catch (NumberFormatException ignored) { } }
            if (t == Double.class) { try { return Double.parseDouble(s.trim()); } catch (NumberFormatException ignored) { } }
        }
        return raw;
    }

    /**
     * 写：按规则的**声明类型**强转 JSON 值，无法转换时抛可读错误。
     *
     * 26.1.2 起 `GameRule` 由 final class 变为 abstract class（并实现 Keyed），类型化 setter 严格强转；
     * 传入字符串（例如调用方写 `setGameRule('doDaylightCycle', String(prev))`）会抛
     * `ClassCastException: class java.lang.String cannot be cast to class java.lang.Boolean`。
     * 旧版本由实现宽容处理，故长期未被发现（2026-09-26 在 Paper 26.1.2 上实测到）。
     */
    @SuppressWarnings({"unchecked", "rawtypes"})
    private static void gameRuleWrite(org.bukkit.World w, org.bukkit.GameRule rule, com.google.gson.JsonElement v) {
        var t = rule.getType();
        Object value;
        if (t == Boolean.class) {
            if (v.isJsonPrimitive() && v.getAsJsonPrimitive().isBoolean()) value = v.getAsBoolean();
            else {
                var s = v.getAsString().trim();
                if (s.equalsIgnoreCase("true")) value = Boolean.TRUE;
                else if (s.equalsIgnoreCase("false")) value = Boolean.FALSE;
                else throw new IllegalArgumentException("gamerule " + rule.getName() + " 需要布尔值，收到: " + s);
            }
        } else if (t == Integer.class) {
            if (v.isJsonPrimitive() && v.getAsJsonPrimitive().isNumber()) value = v.getAsInt();
            else { try { value = Integer.parseInt(v.getAsString().trim()); } catch (NumberFormatException e) { throw new IllegalArgumentException("gamerule " + rule.getName() + " 需要整数，收到: " + v); } }
        } else if (t == Double.class) {
            if (v.isJsonPrimitive() && v.getAsJsonPrimitive().isNumber()) value = v.getAsDouble();
            else { try { value = Double.parseDouble(v.getAsString().trim()); } catch (NumberFormatException e) { throw new IllegalArgumentException("gamerule " + rule.getName() + " 需要小数，收到: " + v); } }
        } else {
            value = v.getAsString();
        }
        w.setGameRule(rule, value);
    }

    // ── GameRule（注册表，类加载时构建一次，避免逐调用反射） ─────────────

    @SuppressWarnings("rawtypes")
    private static final Map<String, org.bukkit.GameRule> GAME_RULES = new HashMap<>();
    /** 归一化（去下划线 + 小写）→ GameRule：入参宽松，驼峰/大写/任意下划线均接受。 */
    @SuppressWarnings("rawtypes")
    private static final Map<String, org.bukkit.GameRule> GAME_RULE_BY_NORM = new HashMap<>();
    static {
        for (var f : org.bukkit.GameRule.class.getFields()) {
            try {
                var gr = (org.bukkit.GameRule) f.get(null);
                GAME_RULES.put(f.getName(), gr);
                GAME_RULE_BY_NORM.put(f.getName().replace("_", "").toLowerCase(java.util.Locale.ROOT), gr);
            } catch (Exception ignored) {}
        }
    }

    /** 历史规则名 → 当前规范化名（26.x 改名；与 NeoForge 的 RULE_ALIASES 同表）。 */
    private static final java.util.Map<String, String> GAME_RULE_ALIASES = java.util.Map.of(
            "dodaylightcycle", "advancetime",
            "doweathercycle", "advanceweather",
            "dotiledrops", "blockdrops",
            "doentitydrops", "entitydrops",
            "domobloot", "entitydrops");

    /** 规则名 → GameRule（入参宽松：驼峰 keepInventory / UPPER_SNAKE KEEP_INVENTORY / 任意大小写与下划线；兼容历史别名）；未知规则返回 null。 */
    @SuppressWarnings("rawtypes")
    private static org.bukkit.GameRule gameRule(String name) {
        if (name == null) return null;
        var key = name.replace("_", "").toLowerCase(java.util.Locale.ROOT);
        var direct = GAME_RULE_BY_NORM.get(key);
        if (direct != null) return direct;
        var mapped = GAME_RULE_ALIASES.get(key);
        return mapped != null ? GAME_RULE_BY_NORM.get(mapped) : null;
    }

    /** 方块状态值文本 → JSON 类型：`true`/`false` → 布尔；数字字面量 → 数字；否则字符串。 */
    private static Object stateValue(String v) {
        if ("true".equals(v)) return true;
        if ("false".equals(v)) return false;
        try {
            if (v.matches("-?\\d+")) return Long.parseLong(v);
            if (v.matches("-?\\d+\\.\\d+([eE][+-]?\\d+)?")) return Double.parseDouble(v);
        } catch (Exception ignored) {}
        return v;
    }

    /** Location → 协议位置对象 `{x,y,z,yaw,pitch,world}`（与 Paper 侧 / 事件载荷同形）。 */
    private static Map<String, Object> loc(Location l) {
        var m = new LinkedHashMap<String, Object>();
        m.put("x", l.getX());
        m.put("y", l.getY());
        m.put("z", l.getZ());
        m.put("yaw", (double) l.getYaw());
        m.put("pitch", (double) l.getPitch());
        m.put("world", l.getWorld() != null ? l.getWorld().getName() : null);
        return m;
    }

    /**
     * 实体快照的公共字段（`entity.snap` 与 `player.snap` 共用；形状必须与 Paper 侧一致——
     * `PlayerSnapshot` 在类型层继承 `EntitySnapshot`）。
     */
    private static void putEntityFields(Map<String, Object> m, Entity e) {
        m.put("type", e.getType().getKey().toString());
        m.put("name", e.getName());
        var cn = e.getCustomName();
        m.put("customName", cn != null ? cn : "");
        m.put("world", e.getWorld().getName());
        m.put("location", loc(e.getLocation()));
        m.put("isGlowing", e.isGlowing());
        m.put("isInvulnerable", e.isInvulnerable());
        m.put("isSilent", e.isSilent());
        m.put("hasGravity", e.hasGravity());
        m.put("passengers", e.getPassengers().stream().map(x -> x.getUniqueId().toString()).toList());
        var v = e.getVehicle();
        m.put("vehicle", v != null ? v.getUniqueId().toString() : null);
        var b = e.getBoundingBox();
        var box = new LinkedHashMap<String, Object>();
        box.put("minX", b.getMinX()); box.put("minY", b.getMinY()); box.put("minZ", b.getMinZ());
        box.put("maxX", b.getMaxX()); box.put("maxY", b.getMaxY()); box.put("maxZ", b.getMaxZ());
        m.put("boundingBox", box);
        var vel = e.getVelocity();
        m.put("velocity", Map.of("x", vel.getX(), "y", vel.getY(), "z", vel.getZ()));
        m.put("fireTicks", e.getFireTicks());
        m.put("ticksLived", e.getTicksLived());
        m.put("isOnGround", e.isOnGround());
        if (e instanceof LivingEntity le) {
            m.put("health", le.getHealth());
            m.put("maxHealth", le.getMaxHealth());
            m.put("isDead", le.isDead());
        }
    }

    /** UPPER_SNAKE → camelCase（如 DO_DAYLIGHT_CYCLE → doDaylightCycle）；已是 camelCase 的名称原样返回（Folia 的 World#getGameRules 返回 camelCase）。 */
    private static String gameRuleCamel(String upper) {
        if (upper == null || upper.indexOf('_') < 0) return upper;
        var parts = upper.toLowerCase(java.util.Locale.ROOT).split("_");
        var sb = new StringBuilder(parts[0]);
        for (int i = 1; i < parts.length; i++) {
            var seg = parts[i];
            if (seg.isEmpty()) continue;
            sb.append(Character.toUpperCase(seg.charAt(0))).append(seg.substring(1));
        }
        return sb.toString();
    }

    // ── PDC ─────────────────────────────────────────────────────────

    /** 目标 region 线程内解析持久化数据持有者（实体/玩家或方块）。 */
    private static org.bukkit.persistence.PersistentDataHolder pdcHolder(JsonObject p) {
        if (p.has("uuid") && !p.get("uuid").isJsonNull()) {
            try {
                var uuid = UUID.fromString(p.get("uuid").getAsString());
                // 先查玩家表（并发结构，任意线程安全）；Folia 的实体列表不含在线玩家
                var pl = Bukkit.getPlayer(uuid);
                if (pl != null) return pl;
                var e = Bukkit.getEntity(uuid);
                if (e != null) return e; // 无条件模式（Entity 已实现 PersistentDataHolder）⇒ 判空等价（Java 17 兼容）
                var off = Bukkit.getOfflinePlayer(uuid);
                if (off.hasPlayedBefore() && off instanceof org.bukkit.persistence.PersistentDataHolder) return (org.bukkit.persistence.PersistentDataHolder) off; // 非模式 instanceof + 转型（Java 17 兼容）
            } catch (IllegalArgumentException ignored) {}
            return null;
        }
        if (p.has("x") && p.has("world")) {
            var wname = p.get("world").getAsString();
            var world = Bukkit.getWorld(wname);
            if (world == null) throw new IllegalArgumentException("world not found: " + wname);
            var x = p.get("x").getAsInt();
            var y = p.get("y").getAsInt();
            var z = p.get("z").getAsInt();
            var b = world.getBlockAt(x, y, z);
            var state = b.getState();
            // **只有 tile entity（TileState）能承载 PDC**——BlockState 本身不是 PersistentDataHolder。
            // 注意 World 是 PersistentDataHolder：早期实现在方块分支落空后返回 null（Folia）或在
            // Paper 上落到 world 分支把方块 PDC 写进世界 PDC；两平台行为不一致且都是错的，此处显式报错。
            if (state instanceof org.bukkit.persistence.PersistentDataHolder h) return h;
            throw new IllegalArgumentException("block " + wname + " (" + x + "," + y + "," + z + ") is "
                    + state.getType() + ", which is not a tile entity — block PDC requires a tile entity "
                    + "(chest / furnace / sign / barrel / …)");
        }
        if (p.has("world")) {
            var w = Bukkit.getWorld(p.get("world").getAsString());
            if (w != null) return w; // 无条件模式（World 已实现 PersistentDataHolder）⇒ 判空等价（Java 17 兼容）
        }
        return null;
    }

    private static NamespacedKey pdcKey(JsonObject p) {
        var key = p.get("key").getAsString();
        if (key.contains(":")) {
            var parts = key.split(":", 2);
            return new NamespacedKey(parts[0].toLowerCase(), parts[1].toLowerCase());
        }
        // 无冒号 key → 插件命名空间（_plugin 任务参数，运行时注入）——跨插件裸 key 互不冲突
        return new NamespacedKey(pluginNamespace(p), key.toLowerCase());
    }

    /** 插件命名空间（`_plugin` 任务参数，运行时注入）；缺失时回退 "yeow"。 */
    private static String pluginNamespace(JsonObject p) {
        var el = p.get("_plugin");
        return el != null && !el.isJsonNull() && !el.getAsString().isEmpty() ? el.getAsString().toLowerCase() : "yeow";
    }

    // ── Particle ───────────────────────────────────────────────────

    private static void spawnParticle(JsonObject p) {
        var world = world(p);
        var particle = particleOf(p.get("particle").getAsString());
        var count = p.has("count") ? p.get("count").getAsInt() : 1;
        var ox = p.has("offsetX") ? p.get("offsetX").getAsDouble() : 0.0;
        var oy = p.has("offsetY") ? p.get("offsetY").getAsDouble() : 0.0;
        var oz = p.has("offsetZ") ? p.get("offsetZ").getAsDouble() : 0.0;
        var speed = p.has("speed") ? p.get("speed").getAsDouble() : 0.0;
        var force = p.has("force") && p.get("force").getAsBoolean();
        if (p.has("color")) {
            var c = p.getAsJsonObject("color");
            var r = c.has("r") ? c.get("r").getAsInt() : 255;
            var g = c.has("g") ? c.get("g").getAsInt() : 255;
            var b = c.has("b") ? c.get("b").getAsInt() : 255;
            var size = c.has("size") ? (float) c.get("size").getAsDouble() : 1.0f;
            world.spawnParticle(particle, loc(p), count, ox, oy, oz, speed, new Particle.DustOptions(Color.fromRGB(r, g, b), size), force);
        } else if (p.has("blockType")) {
            var mat = Material.matchMaterial(p.get("blockType").getAsString());
            if (mat != null) world.spawnParticle(particle, loc(p), count, ox, oy, oz, speed, mat.createBlockData(), force);
        } else if (p.has("item") && p.get("item").isJsonObject()) {
            world.spawnParticle(particle, loc(p), count, ox, oy, oz, speed, itemFromObject(p.getAsJsonObject("item")), force);
        } else {
            world.spawnParticle(particle, loc(p), count, ox, oy, oz, speed, null, force);
        }
    }

    // ── Item 构造（协议 ItemStack 对象，含元数据；对齐 Paper GuiTasks.buildItem） ──

    private static ItemStack itemFromObject(JsonObject o) {
        if (o == null || !o.has("type")) return new ItemStack(Material.AIR);
        var mat = Material.matchMaterial(o.get("type").getAsString());
        if (mat == null) return new ItemStack(Material.AIR);
        var item = new ItemStack(mat, o.has("amount") ? o.get("amount").getAsInt() : 1);
        if (o.has("meta")) {
            var meta = item.getItemMeta();
            var m = o.getAsJsonObject("meta");
            if (m.has("displayName") && !m.get("displayName").isJsonNull())
                meta.displayName(FoliaTextUtil.parse(m.get("displayName")));
            if (m.has("lore") && m.get("lore").isJsonArray()) {
                var lore = new java.util.ArrayList<Component>();
                for (var el : m.getAsJsonArray("lore")) lore.add(FoliaTextUtil.parse(el));
                meta.lore(lore);
            }
            if (m.has("customModelData") && !m.get("customModelData").isJsonNull())
                meta.setCustomModelData(m.get("customModelData").getAsInt());
            if (m.has("unbreakable") && m.get("unbreakable").getAsBoolean())
                meta.setUnbreakable(true);
            if (m.has("hideTooltip") && m.get("hideTooltip").getAsBoolean())
                meta.setHideTooltip(true);
            if (m.has("enchantments") && m.get("enchantments").isJsonObject()) {
                for (var k : m.getAsJsonObject("enchantments").keySet()) {
                    var ench = (org.bukkit.enchantments.Enchantment) RegistryCompat.lookup(NamespacedKey.fromString(k), "ENCHANTMENT");
                    if (ench != null) meta.addEnchant(ench, m.getAsJsonObject("enchantments").get(k).getAsInt(), true);
                }
            }
            if (m.has("itemFlags") && m.get("itemFlags").isJsonArray()) {
                for (var el : m.getAsJsonArray("itemFlags")) {
                    try { meta.addItemFlags(org.bukkit.inventory.ItemFlag.valueOf(el.getAsString())); } catch (Exception ignored) {}
                }
            }
            // ── 扩展 meta（2026-08-13，全部 try/catch 兜底：跨版本不兼容时静默忽略） ──
            if (m.has("damage") && meta instanceof org.bukkit.inventory.meta.Damageable d) {
                try { d.setDamage(m.get("damage").getAsInt()); } catch (Exception ignored) {}
            }
            if (m.has("color")) {
                var color = colorOf(m.get("color"));
                if (meta instanceof org.bukkit.inventory.meta.LeatherArmorMeta lam) {
                    try { lam.setColor(color); } catch (Exception ignored) {}
                }
                if (meta instanceof org.bukkit.inventory.meta.PotionMeta pm) {
                    try { pm.setColor(color); } catch (Exception ignored) {}
                }
            }
            if (m.has("potionEffects") && meta instanceof org.bukkit.inventory.meta.PotionMeta pm) {
                for (var el : m.getAsJsonArray("potionEffects")) {
                    try {
                        var eff = el.getAsJsonObject();
                        var type = potionType(eff.get("type").getAsString());
                        if (type == null) continue;
                        pm.addCustomEffect(new org.bukkit.potion.PotionEffect(type,
                            eff.has("duration") ? eff.get("duration").getAsInt() : 200,
                            eff.has("amplifier") ? eff.get("amplifier").getAsInt() : 0,
                            eff.has("ambient") && eff.get("ambient").getAsBoolean(),
                            eff.has("particles") && eff.get("particles").getAsBoolean()), true);
                    } catch (Exception ignored) {}
                }
            }
            if (m.has("skullOwner") && meta instanceof org.bukkit.inventory.meta.SkullMeta sm) {
                var owner = m.get("skullOwner").getAsString();
                try {
                    if (owner.contains("==")) {
                        var profile = Bukkit.createProfile(java.util.UUID.randomUUID());
                        profile.setProperty(new com.destroystokyo.paper.profile.ProfileProperty("textures", owner));
                        sm.setPlayerProfile(profile);
                    } else if (owner.contains("-") && owner.length() == 36) {
                        sm.setPlayerProfile(Bukkit.getOfflinePlayer(java.util.UUID.fromString(owner)).getPlayerProfile());
                    } else {
                        sm.setPlayerProfile(Bukkit.getOfflinePlayer(owner).getPlayerProfile());
                    }
                } catch (Exception ignored) {}
            }
            if (m.has("attributeModifiers")) {
                int seq = 0;
                for (var el : m.getAsJsonArray("attributeModifiers")) {
                    try {
                        var am = el.getAsJsonObject();
                        var attr = attributeOf(am.get("attribute").getAsString());
                        if (attr == null) continue;
                        var amt = am.get("amount").getAsDouble();
                        var op = org.bukkit.attribute.AttributeModifier.Operation.valueOf(am.get("operation").getAsString().toUpperCase());
                        var slot = am.has("slot") ? org.bukkit.inventory.EquipmentSlotGroup.getByName(am.get("slot").getAsString()) : null;
                        if (slot == null) slot = org.bukkit.inventory.EquipmentSlotGroup.ANY;
                        var mod = new org.bukkit.attribute.AttributeModifier(new NamespacedKey("yeow", "mod" + (++seq)), amt, op, slot);
                        meta.addAttributeModifier(attr, mod);
                    } catch (Exception ignored) {}
                }
            }
            item.setItemMeta(meta);
        }
        return item;
    }

    /** color 解析：`"#RRGGBB"` 或 `{r,g,b}` → Bukkit Color（失败返回白色）。 */
    private static org.bukkit.Color colorOf(com.google.gson.JsonElement el) {
        try {
            if (el.isJsonPrimitive()) {
                var s = el.getAsString().replace("#", "");
                if (s.length() == 6) return org.bukkit.Color.fromRGB(Integer.parseInt(s, 16));
            } else if (el.isJsonObject()) {
                var o = el.getAsJsonObject();
                var r = o.has("r") ? o.get("r").getAsInt() : 255;
                var g = o.has("g") ? o.get("g").getAsInt() : 255;
                var b = o.has("b") ? o.get("b").getAsInt() : 255;
                return org.bukkit.Color.fromRGB(r, g, b);
            }
        } catch (Exception ignored) {}
        return org.bukkit.Color.WHITE;
    }

    /** 统一持有者解析：id（自定义）/ uuid（玩家）/ world+x+y+z（容器方块）。 */
    private static org.bukkit.inventory.Inventory invOf(JsonObject p) {
        if (p.has("id") && !p.get("id").isJsonNull()) {
            var inv = guis.get(p.get("id").getAsString());
            if (inv == null) throw new IllegalArgumentException("Inventory not found: " + p.get("id").getAsString());
            return inv;
        }
        if (p.has("uuid") && !p.get("uuid").isJsonNull()) return player(p).getInventory();
        if (p.has("world") && p.has("x") && p.has("y") && p.has("z")) {
            var b = world(p).getBlockAt(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
            var st = b.getState();
            if (st instanceof org.bukkit.block.Container c) return c.getInventory();
            throw new IllegalArgumentException("Not a container block: " + b.getType().getKey());
        }
        throw new IllegalArgumentException("Missing inventory address (id / uuid / world+x+y+z)");
    }

    /** 持有者类型（协议 `inventory.getType`）。 */
    private static String typeOf(JsonObject p) {
        if (p.has("id") && !p.get("id").isJsonNull()) return "CUSTOM";
        if (p.has("uuid") && !p.get("uuid").isJsonNull()) return "PLAYER";
        if (p.has("world") && p.has("x") && p.has("y") && p.has("z")) {
            var b = world(p).getBlockAt(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
            var st = b.getState();
            if (st instanceof org.bukkit.block.Container c) return c.getType().name();
            throw new IllegalArgumentException("Not a container block: " + b.getType().getKey());
        }
        throw new IllegalArgumentException("Missing inventory address (id / uuid / world+x+y+z)");
    }

    /** ItemStack → 协议快照（读回：inventory.getItem 等）。 */
    private static Object serializeItem(ItemStack item) {
        var m = new LinkedHashMap<String, Object>();
        m.put("type", item.getType().getKey().toString());
        m.put("amount", item.getAmount());
        if (item.hasItemMeta()) {
            var meta = item.getItemMeta();
            var metaMap = new LinkedHashMap<String, Object>();
            if (meta.hasDisplayName()) metaMap.put("displayName", FoliaTextUtil.toLegacy(meta.displayName()));
            if (meta.hasLore()) metaMap.put("lore", meta.lore().stream().map(FoliaTextUtil::toLegacy).toList());
            if (meta.hasCustomModelData()) metaMap.put("customModelData", meta.getCustomModelData());
            if (meta.isUnbreakable()) metaMap.put("unbreakable", true);
            if (meta.hasEnchants()) {
                var enchs = new LinkedHashMap<String, Object>();
                meta.getEnchants().forEach((ench, lvl) -> enchs.put(ench.getKey().toString(), lvl));
                metaMap.put("enchantments", enchs);
            }
            if (meta.isHideTooltip()) metaMap.put("hideTooltip", true);
            if (!meta.getItemFlags().isEmpty()) {
                metaMap.put("itemFlags", meta.getItemFlags().stream().map(Enum::name).toList());
            }
            if (meta instanceof org.bukkit.inventory.meta.Damageable d && d.hasDamage()) {
                metaMap.put("damage", d.getDamage());
            }
            // 扩展 meta 回读（与 itemFromObject 写侧对称，2026-08-13 审计修复）：
            // color / potionEffects / skullOwner / attributeModifiers
            if (meta instanceof org.bukkit.inventory.meta.LeatherArmorMeta lam && lam.getColor() != null) {
                metaMap.put("color", "#" + Integer.toHexString(lam.getColor().asRGB()));
            }
            if (meta instanceof org.bukkit.inventory.meta.PotionMeta pm) {
                if (pm.hasColor()) metaMap.put("color", "#" + Integer.toHexString(pm.getColor().asRGB()));
                if (pm.hasCustomEffects()) {
                    var effs = new java.util.ArrayList<Object>();
                    for (var pe : pm.getCustomEffects()) {
                        var em = new LinkedHashMap<String, Object>();
                        em.put("type", pe.getType().getKey().toString());
                        em.put("duration", pe.getDuration());
                        em.put("amplifier", pe.getAmplifier());
                        em.put("ambient", pe.isAmbient());
                        em.put("particles", pe.hasParticles());
                        effs.add(em);
                    }
                    metaMap.put("potionEffects", effs);
                }
            }
            if (meta instanceof org.bukkit.inventory.meta.SkullMeta sm && sm.getPlayerProfile() != null) {
                var profile = sm.getPlayerProfile();
                String textures = null;
                for (var pr : profile.getProperties()) {
                    if ("textures".equals(pr.getName())) { textures = pr.getValue(); break; }
                }
                if (textures != null) {
                    metaMap.put("skullOwner", textures);
                } else if (profile.getName() != null) {
                    metaMap.put("skullOwner", profile.getName());
                }
            }
            if (meta != null) { // 无条件模式（meta 静态类型已满足 org.bukkit.inventory.meta.ItemMeta）⇒ 判空等价（Java 17 兼容）
                var im = meta; // 模式变量显式声明（Java 17 兼容）
                // getAttributeModifiers() 在无属性修饰时可返回 null——须判空（否则 NPE）
                var attrMods = im.getAttributeModifiers();
                if (attrMods != null && !attrMods.isEmpty()) {
                    var mods = new java.util.ArrayList<Object>();
                    attrMods.forEach((attr, mod) -> {
                        var am = new LinkedHashMap<String, Object>();
                        am.put("attribute", attr.getKey().toString());
                        am.put("amount", mod.getAmount());
                        am.put("operation", mod.getOperation().name().toLowerCase());
                        if (mod.getSlotGroup() != null) am.put("slot", mod.getSlotGroup().toString());
                        mods.add(am);
                    });
                    metaMap.put("attributeModifiers", mods);
                }
            }
            m.put("meta", metaMap);
        }
        return m;
    }

    // ── Chunk 快照（索引基准 = server.getBlocks 数组下标，与 Paper ChunkTasks 一致） ──

    private static volatile java.util.List<String> BLOCK_KEYS;
    private static volatile Map<String, Short> KEY_TO_INDEX;
    private static volatile short AIR_INDEX;

    private static java.util.List<String> blockKeys() {
        var keys = BLOCK_KEYS;
        if (keys != null) return keys;
        synchronized (FoliaTasks.class) {
            if (BLOCK_KEYS == null) {
                var list = new java.util.ArrayList<String>();
                var map = new HashMap<String, Short>();
                short idx = 0;
                for (var mat : allMaterials()) {
                    if (mat.isBlock()) {
                        var key = mat.getKey().toString();
                        list.add(key);
                        map.put(key, idx);
                        if ("minecraft:air".equals(key)) AIR_INDEX = idx;
                        idx++;
                    }
                }
                BLOCK_KEYS = java.util.List.copyOf(list);
                KEY_TO_INDEX = Map.copyOf(map);
            }
            return BLOCK_KEYS;
        }
    }

    private static short blockIndex(String key) {
        blockKeys(); // 确保索引缓存已初始化（可能先于任何 server.getBlocks 调用）
        return KEY_TO_INDEX.getOrDefault(key, AIR_INDEX);
    }

    /** short[] → little-endian 2 字节/元素 → base64（配合 JS 侧 Uint16Array 零拷贝视图）。 */
    private static String encodeShorts(short[] arr) {
        var bytes = new byte[arr.length * 2];
        for (int i = 0; i < arr.length; i++) {
            bytes[i * 2] = (byte) arr[i];
            bytes[i * 2 + 1] = (byte) (arr[i] >> 8);
        }
        return Base64.getEncoder().encodeToString(bytes);
    }

    // ── Scoreboard ──────────────────────────────────────────────────

    private static org.bukkit.scoreboard.Scoreboard sb(JsonObject p) {
        if (p.has("board") && !p.get("board").isJsonNull()) {
            var b = boards.get(p.get("board").getAsString());
            if (b != null) return b;
        }
        return Bukkit.getScoreboardManager().getMainScoreboard();
    }

    private static Object serializeTeam(org.bukkit.scoreboard.Team t) {
        if (t == null) return null;
        var m = new LinkedHashMap<String, Object>();
        m.put("name", t.getName());
        m.put("displayName", t.getDisplayName());
        m.put("prefix", t.getPrefix());
        m.put("suffix", t.getSuffix());
        m.put("color", t.getColor().name());
        m.put("allowFriendlyFire", t.allowFriendlyFire());
        m.put("canSeeFriendlyInvisibles", t.canSeeFriendlyInvisibles());
        m.put("entries", new java.util.ArrayList<>(t.getEntries()));
        var opts = new LinkedHashMap<String, String>();
        opts.put("nameTagVisibility", t.getOption(org.bukkit.scoreboard.Team.Option.NAME_TAG_VISIBILITY).name());
        opts.put("deathMessageVisibility", t.getOption(org.bukkit.scoreboard.Team.Option.DEATH_MESSAGE_VISIBILITY).name());
        opts.put("collisionRule", t.getOption(org.bukkit.scoreboard.Team.Option.COLLISION_RULE).name());
        m.put("options", opts);
        return m;
    }

    // ── Recipe ──────────────────────────────────────────────────────

    private static NamespacedKey recipeKey(String k) {
        if (k.contains(":")) {
            var parts = k.split(":", 2);
            return new NamespacedKey(parts[0], parts[1]);
        }
        return new NamespacedKey("yeow", k);
    }

    private static void addShaped(NamespacedKey nk, JsonObject p) {
        var result = itemFromObject(p.getAsJsonObject("result"));
        var shape = new java.util.ArrayList<String>();
        for (var el : p.getAsJsonArray("shape")) shape.add(el.getAsString());
        var recipe = new org.bukkit.inventory.ShapedRecipe(nk, result);
        recipe.shape(shape.toArray(String[]::new));
        var ings = p.getAsJsonObject("ingredients");
        for (var k : ings.keySet()) {
            var mat = Material.matchMaterial(ings.get(k).getAsString());
            if (mat != null) recipe.setIngredient(k.charAt(0), mat);
        }
        if (p.has("group")) recipe.setGroup(p.get("group").getAsString());
        Bukkit.getServer().addRecipe(recipe);
    }

    private static void addShapeless(NamespacedKey nk, JsonObject p) {
        var result = itemFromObject(p.getAsJsonObject("result"));
        var recipe = new org.bukkit.inventory.ShapelessRecipe(nk, result);
        for (var el : p.getAsJsonArray("ingredients")) {
            if (el.isJsonPrimitive()) {
                var mat = Material.matchMaterial(el.getAsString());
                if (mat != null) recipe.addIngredient(mat);
            } else if (el.isJsonObject()) {
                var obj = el.getAsJsonObject();
                var mat = Material.matchMaterial(obj.get("type").getAsString());
                var amt = obj.has("amount") ? obj.get("amount").getAsInt() : 1;
                if (mat != null) recipe.addIngredient(amt, mat);
            }
        }
        if (p.has("group")) recipe.setGroup(p.get("group").getAsString());
        Bukkit.getServer().addRecipe(recipe);
    }

    private static org.bukkit.inventory.Recipe addFurnace(NamespacedKey nk, String type, JsonObject p) {
        var input = Material.matchMaterial(p.get("input").getAsString());
        var result = itemFromObject(p.getAsJsonObject("result"));
        var exp = p.has("experience") ? (float) p.get("experience").getAsDouble() : 0.0f;
        var time = p.has("cookingTime") ? p.get("cookingTime").getAsInt() : 200;
        var recipe = new org.bukkit.inventory.FurnaceRecipe(nk, result, input, exp, time);
        recipe.setGroup(type);
        return recipe;
    }

    private static org.bukkit.inventory.Recipe addCampfire(NamespacedKey nk, JsonObject p) {
        var input = Material.matchMaterial(p.get("input").getAsString());
        var result = itemFromObject(p.getAsJsonObject("result"));
        var exp = p.has("experience") ? (float) p.get("experience").getAsDouble() : 0.0f;
        var time = p.has("cookingTime") ? p.get("cookingTime").getAsInt() : 600;
        return new org.bukkit.inventory.CampfireRecipe(nk, result, input, exp, time);
    }

    // ── Advancement（key 默认 minecraft 命名空间，对齐 Paper） ───────

    private static NamespacedKey advKey(String k) {
        if (k.contains(":")) {
            var parts = k.split(":", 2);
            return new NamespacedKey(parts[0], parts[1]);
        }
        return new NamespacedKey("minecraft", k);
    }
}
