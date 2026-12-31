package yeow.neoforge.v26;

import com.mojang.brigadier.ParseResults;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.damagesource.DamageSource;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.entity.projectile.Projectile;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.Level;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.EntityHitResult;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.CommandEvent;
import net.neoforged.neoforge.event.ServerChatEvent;
import net.neoforged.neoforge.event.entity.EntityJoinLevelEvent;
import net.neoforged.neoforge.event.entity.EntityTeleportEvent;
import net.neoforged.neoforge.event.entity.ProjectileImpactEvent;
import net.neoforged.neoforge.event.entity.item.ItemTossEvent;
import net.neoforged.neoforge.event.entity.living.LivingChangeTargetEvent;
import net.neoforged.neoforge.event.entity.living.LivingDamageEvent;
import net.neoforged.neoforge.event.entity.living.LivingIncomingDamageEvent;
import net.neoforged.neoforge.event.entity.living.LivingDeathEvent;
import net.neoforged.neoforge.event.entity.living.LivingEntityUseItemEvent;
import net.neoforged.neoforge.event.entity.living.LivingHealEvent;
import net.neoforged.neoforge.event.entity.player.AdvancementEvent;
import net.neoforged.neoforge.event.entity.player.ItemEntityPickupEvent;
import net.neoforged.neoforge.event.entity.player.PlayerContainerEvent;
import net.neoforged.neoforge.event.entity.player.PlayerEvent;
import net.neoforged.neoforge.event.entity.player.PlayerInteractEvent;
import net.neoforged.neoforge.event.entity.player.PlayerXpEvent;
import net.neoforged.neoforge.event.level.BlockEvent;
import net.neoforged.neoforge.event.level.ExplosionEvent;
import net.neoforged.neoforge.event.level.block.BreakBlockEvent;
import net.neoforged.neoforge.event.tick.PlayerTickEvent;
import yeow.neoforge.common.EventAdapter;
import yeow.neoforge.common.EventSink;
import yeow.neoforge.common.Logging;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 26.x 的事件适配：把 NeoForge 事件翻译成 Yeow 的 camelCase 键 + Paper 同形载荷。
 *
 * <p>要点：
 * <ul>
 *   <li>拦截与只读订阅共用一份载荷；`_cancellable` 由 {@link EventSink#dispatch} 统一写入；</li>
 *   <li>可回写字段通过 `modsApplier` 闭包应用到 MC 事件对象；</li>
 *   <li>26.1 没有独立事件的（移动/潜行/飞行/饥饿）用 `PlayerTickEvent.Post` 与上次状态对比产生；</li>
 *   <li>没有对应事件的（blockFade/blockSpread/inventoryClick 等）保持未注册并告警（不静默成功）。</li>
 * </ul>
 */
// LIMITATION(26.1): playerMove/playerToggleSneak/playerToggleFlight/foodLevelChange 没有独立事件，用 PlayerTickEvent 状态对比（可能漏掉同一 tick 内的往返）。
// LIMITATION(26.1): joinMessage/quitMessage 在 26.1 的 join/quit 事件里不存在，载荷保持空串、不可回写。
// LIMITATION(26.1): entityExplode 的 cancelled 用"清空受影响方块"近似（Detonate 不可取消）。
// LIMITATION(26.1): inventoryOpen 的 cancelled 用"立即关闭容器"近似（Open 不可取消）。
// LIMITATION(26.1): playerInteract 的 cancelled 只在 Left/RightClickBlock 等子类生效（基类没有 setCanceled）。
// LIMITATION(26.1): entitySpawn 用 EntityJoinLevelEvent（区块重载/跨维度也会触发，可能重复）。
// LIMITATION(26.1): playerDeath.deathMessage 只给 {text}（26.1 的死亡消息是可翻译组件，未展开 key/args）。
// LIMITATION(26.1): blockGrow 用 BlockGrowFeatureEvent（只覆盖 feature 生长，不覆盖所有方块生长）。
// LIMITATION(26.1): 无上游事件的 6 个键：blockFade/blockSpread/blockExplode/serverPing/projectileLaunch/playerResourcePackStatus（订阅时告警，需要 mixin）；inventoryClick 仅对自定义 Inventory 生效。
final class V26Events implements EventAdapter {
    /** 26.1 没有独立事件、由 PlayerTickEvent 对比产生的键（coverage 生成器也读这一行）。 */
    static final Set<String> TICK_DIFF_EVENTS = Set.of("playerMove", "playerToggleSneak", "playerToggleFlight", "foodLevelChange");

    private final Set<String> registered = ConcurrentHashMap.newKeySet();
    private volatile boolean tickDiffRegistered = false;

    /** PlayerTickEvent 对比用的上次状态（quit 时清理）。 */
    private final Map<UUID, double[]> lastMove = new ConcurrentHashMap<>();
    private final Map<UUID, Boolean> lastSneak = new ConcurrentHashMap<>();
    private final Map<UUID, Boolean> lastFlying = new ConcurrentHashMap<>();
    private final Map<UUID, Integer> lastFood = new ConcurrentHashMap<>();

    @Override
    public void ensureRegistered(String eventType, EventSink sink) {
        if (!registered.add(eventType)) return;
        switch (eventType) {
            // ── 玩家 ────────────────────────────────────────────────
            case "playerJoin" -> NeoForge.EVENT_BUS.addListener((PlayerEvent.PlayerLoggedInEvent e) -> {
                var p = e.getEntity();
                var d = playerPayload(p);
                // 26.1 的 PlayerLoggedInEvent 不带 joinMessage（消息由服务端配置/其他模组处理）：形状保持、置空串
                d.put("joinMessage", "");
                sink.dispatch("playerJoin", d, false, null);
            });
            case "playerQuit" -> NeoForge.EVENT_BUS.addListener((PlayerEvent.PlayerLoggedOutEvent e) -> {
                var p = e.getEntity();
                var d = playerPayload(p);
                d.put("quitMessage", "");
                lastMove.remove(p.getUUID()); lastSneak.remove(p.getUUID());
                lastFlying.remove(p.getUUID()); lastFood.remove(p.getUUID());
                sink.dispatch("playerQuit", d, false, null);
            });
            case "playerChat" -> NeoForge.EVENT_BUS.addListener((ServerChatEvent e) -> {
                var d = playerPayload(e.getPlayer());
                d.put("message", e.getMessage() != null ? e.getMessage().getString() : e.getRawText());
                sink.dispatch("playerChat", d, true, mods -> {
                    if (mods.get("message") instanceof String s) e.setMessage(Component.literal(s));
                    // ServerChatEvent 实现 ICancellableEvent：取消为真取消（不广播、不进入聊天管线）
                    if (Boolean.TRUE.equals(mods.get("cancelled"))) e.setCanceled(true);
                });
            });
            case "playerCommand" -> NeoForge.EVENT_BUS.addListener((CommandEvent e) -> {
                var src = e.getParseResults().getContext().getSource();
                var p = src.getPlayer();
                if (p == null) return; // 控制台走 serverCommand
                var d = playerPayload(p);
                d.put("message", "/" + e.getParseResults().getReader().getString());
                sink.dispatch("playerCommand", d, true, mods -> {
                    if (mods.get("message") instanceof String s) e.setParseResults(reparse(s, src));
                });
            });
            case "serverCommand" -> NeoForge.EVENT_BUS.addListener((CommandEvent e) -> {
                var src = e.getParseResults().getContext().getSource();
                if (src.getPlayer() != null) return; // 玩家命令走 playerCommand
                var d = new LinkedHashMap<String, Object>();
                d.put("sender", src.getTextName());
                d.put("message", "/" + e.getParseResults().getReader().getString());
                sink.dispatch("serverCommand", d, true, mods -> {
                    if (mods.get("message") instanceof String s) e.setParseResults(reparse(s, src));
                });
            });
            case "playerDeath" -> NeoForge.EVENT_BUS.addListener((LivingDeathEvent e) -> {
                if (!(e.getEntity() instanceof ServerPlayer p)) return;
                var d = playerPayload(p);
                var msg = p.getCombatTracker().getDeathMessage().getString();
                d.put("deathMessage", Map.of("text", msg));
                DamageSource src = e.getSource();
                d.put("deathType", damageTypeKey(src));
                sink.dispatch("playerDeath", d, false, null);
            });
            case "playerRespawn" -> NeoForge.EVENT_BUS.addListener((PlayerEvent.PlayerRespawnEvent e) -> {
                if (!(e.getEntity() instanceof ServerPlayer p)) return;
                var d = playerPayload(p);
                d.put("respawnLocation", loc(p));
                sink.dispatch("playerRespawn", d, false, null);
            });
            case "playerTeleport" -> NeoForge.EVENT_BUS.addListener((EntityTeleportEvent e) -> {
                if (!(e.getEntity() instanceof ServerPlayer p)) return;
                var d = playerPayload(p);
                d.put("from", loc(p));
                var to = new LinkedHashMap<String, Object>();
                to.put("x", e.getTargetX()); to.put("y", e.getTargetY()); to.put("z", e.getTargetZ());
                to.put("yaw", (double) p.getYRot()); to.put("pitch", (double) p.getXRot());
                to.put("world", V26McOps.levelName(p.level()));
                d.put("to", to);
                d.put("cause", "PLUGIN");
                sink.dispatch("playerTeleport", d, true, mods -> {
                    if (mods.get("to") instanceof Map<?, ?> m) {
                        e.setTargetX(num(m, "x", e.getTargetX()));
                        e.setTargetY(num(m, "y", e.getTargetY()));
                        e.setTargetZ(num(m, "z", e.getTargetZ()));
                    }
                });
            });
            case "playerItemConsume" -> NeoForge.EVENT_BUS.addListener((LivingEntityUseItemEvent.Finish e) -> {
                if (!(e.getEntity() instanceof Player p)) return;
                ItemStack item = e.getItem();
                if (item == null || item.isEmpty()) return;
                var d = playerPayload(p);
                d.put("itemType", BuiltInRegistries.ITEM.getKey(item.getItem()).toString());
                sink.dispatch("playerItemConsume", d, false, null);
            });
            case "playerDropItem" -> NeoForge.EVENT_BUS.addListener((ItemTossEvent e) -> {
                var item = e.getEntity().getItem();
                var d = new LinkedHashMap<String, Object>();
                d.put("player", e.getPlayer().getUUID().toString());
                d.put("itemType", BuiltInRegistries.ITEM.getKey(item.getItem()).toString());
                d.put("amount", item.getCount());
                sink.dispatch("playerDropItem", d, true, mods -> {
                    if (Boolean.TRUE.equals(mods.get("cancelled"))) e.setCanceled(true);
                });
            });
            case "playerPickupItem" -> NeoForge.EVENT_BUS.addListener((ItemEntityPickupEvent.Pre e) -> {
                var item = e.getItemEntity().getItem();
                var d = playerPayload(e.getPlayer());
                d.put("itemType", BuiltInRegistries.ITEM.getKey(item.getItem()).toString());
                d.put("amount", item.getCount());
                sink.dispatch("playerPickupItem", d, true, mods -> {
                    if (Boolean.TRUE.equals(mods.get("cancelled"))) e.setCanPickup(net.minecraft.util.TriState.FALSE);
                });
            });
            case "playerExpChange" -> NeoForge.EVENT_BUS.addListener((PlayerXpEvent.XpChange e) -> {
                var d = playerPayload(e.getEntity());
                d.put("amount", e.getAmount());
                sink.dispatch("playerExpChange", d, false, null);
            });
            case "playerLevelChange" -> NeoForge.EVENT_BUS.addListener((PlayerXpEvent.LevelChange e) -> {
                var d = playerPayload(e.getEntity());
                d.put("oldLevel", e.getEntity().experienceLevel - e.getLevels());
                d.put("newLevel", e.getEntity().experienceLevel);
                sink.dispatch("playerLevelChange", d, false, null);
            });
            case "playerGameModeChange" -> NeoForge.EVENT_BUS.addListener((PlayerEvent.PlayerChangeGameModeEvent e) -> {
                var d = playerPayload(e.getEntity());
                d.put("newGameMode", e.getNewGameMode().getName());
                sink.dispatch("playerGameModeChange", d, false, null);
            });
            case "playerAdvancementDone" -> NeoForge.EVENT_BUS.addListener((AdvancementEvent.AdvancementEarnEvent e) -> {
                var d = playerPayload(e.getEntity());
                d.put("advancement", e.getAdvancement().id().toString());
                sink.dispatch("playerAdvancementDone", d, false, null);
            });
            case "playerBucketFill" -> NeoForge.EVENT_BUS.addListener((PlayerInteractEvent.RightClickBlock e) -> {
                var stack = e.getItemStack();
                if (stack == null || stack.isEmpty() || stack.getItem() != net.minecraft.world.item.Items.BUCKET) return;
                var d = playerPayload(e.getEntity());
                d.put("bucket", BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
                sink.dispatch("playerBucketFill", d, true, mods -> {
                    if (Boolean.TRUE.equals(mods.get("cancelled")) && e instanceof net.neoforged.bus.api.ICancellableEvent c) c.setCanceled(true);
                });
            });
            case "playerBucketEmpty" -> NeoForge.EVENT_BUS.addListener((PlayerInteractEvent.RightClickBlock e) -> {
                var stack = e.getItemStack();
                if (stack == null || stack.isEmpty() || !isFilledBucket(stack.getItem())) return;
                var d = playerPayload(e.getEntity());
                d.put("bucket", BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
                sink.dispatch("playerBucketEmpty", d, true, mods -> {
                    if (Boolean.TRUE.equals(mods.get("cancelled")) && e instanceof net.neoforged.bus.api.ICancellableEvent c) c.setCanceled(true);
                });
            });
            case "blockGrow" -> NeoForge.EVENT_BUS.addListener((net.neoforged.neoforge.event.level.BlockGrowFeatureEvent e) -> {
                var pos = e.getPos();
                var lvl = (Level) e.getLevel();
                var d = blockMap(lvl, pos);
                sink.dispatch("blockGrow", d, true, mods -> {
                    if (Boolean.TRUE.equals(mods.get("cancelled"))) e.setCanceled(true);
                });
            });            case "playerInteract" -> registerInteract(sink);
            // 自定义 Inventory 的点击由 YeowMenu.clicked 直接分发（26.1 没有全局点击事件）
            case "inventoryClick" -> { }
            // 没有独立事件：由 PlayerTickEvent 对比产生（监听器在 ensureTickDiff 里注册一次）
            case "playerMove", "playerToggleSneak", "playerToggleFlight", "foodLevelChange" -> { }
            case "inventoryOpen" -> NeoForge.EVENT_BUS.addListener((PlayerContainerEvent.Open e) -> {
                sink.dispatch("inventoryOpen", containerPayload(e.getEntity(), e.getContainer()), true, mods -> {
                    // NeoForge 的 Open 事件不可取消：用"立即关闭"近似取消语义
                    if (Boolean.TRUE.equals(mods.get("cancelled"))) e.getEntity().closeContainer();
                });
            });
            case "inventoryClose" -> NeoForge.EVENT_BUS.addListener((PlayerContainerEvent.Close e) -> {
                sink.dispatch("inventoryClose", containerPayload(e.getEntity(), e.getContainer()), false, null);
            });

            // ── 实体 ────────────────────────────────────────────────
            case "entityDamage" -> NeoForge.EVENT_BUS.addListener((LivingIncomingDamageEvent e) -> {
                var d = entityPayload(e.getEntity());
                d.put("damage", (double) e.getAmount());
                DamageSource src = e.getSource();
                d.put("cause", damageTypeKey(src));
                sink.dispatch("entityDamage", d, true, mods -> {
                    if (mods.get("damage") instanceof Number n) e.setAmount(n.floatValue());
                    // LivingIncomingDamageEvent 实现 ICancellableEvent：取消为真取消（本次伤害不结算）
                    if (Boolean.TRUE.equals(mods.get("cancelled"))) e.setCanceled(true);
                });
            });
            case "entityDeath" -> NeoForge.EVENT_BUS.addListener((LivingDeathEvent e) -> {
                if (e.getEntity() instanceof ServerPlayer) return; // 玩家走 playerDeath
                LivingEntity body = e.getEntity();
                var d = entityPayload(body);
                d.put("entityName", body.getName().getString());
                sink.dispatch("entityDeath", d, false, null);
            });
            case "entitySpawn" -> NeoForge.EVENT_BUS.addListener((EntityJoinLevelEvent e) -> {
                if (e.getEntity() instanceof ServerPlayer) return; // 玩家加入由 playerJoin 覆盖
                Entity ent = e.getEntity();
                var d = entityPayload(ent);
                d.put("x", ent.getX()); d.put("y", ent.getY()); d.put("z", ent.getZ());
                d.put("world", V26McOps.levelName(ent.level()));
                sink.dispatch("entitySpawn", d, true, mods -> {
                    if (Boolean.TRUE.equals(mods.get("cancelled"))) e.setCanceled(true);
                });
            });
            case "entityRegainHealth" -> NeoForge.EVENT_BUS.addListener((LivingHealEvent e) -> {
                var d = entityPayload(e.getEntity());
                d.put("amount", (double) e.getAmount());
                d.put("reason", "CUSTOM");
                sink.dispatch("entityRegainHealth", d, false, mods -> {
                    if (mods.get("amount") instanceof Number n) e.setAmount(n.floatValue());
                });
            });
            case "entityTarget" -> NeoForge.EVENT_BUS.addListener((LivingChangeTargetEvent e) -> {
                var d = entityPayload(e.getEntity());
                LivingEntity target = e.getNewAboutToBeSetTarget();
                d.put("target", target != null ? target.getUUID().toString() : null);
                sink.dispatch("entityTarget", d, false, mods -> {
                    if (mods.containsKey("target")) {
                        var t = mods.get("target");
                        if (t == null) e.setNewAboutToBeSetTarget(null);
                        else if (t instanceof String s) {
                            try {
                                var uuid = UUID.fromString(s);
                                if (e.getEntity().level().getPlayerInAnyDimension(uuid) instanceof LivingEntity le) {
                                    e.setNewAboutToBeSetTarget(le);
                                }
                            } catch (Exception ignored) { }
                        }
                    }
                });
            });
            case "entityExplode" -> NeoForge.EVENT_BUS.addListener((ExplosionEvent.Detonate e) -> {
                var src = e.getExplosion().getDirectSourceEntity();
                if (src == null) src = e.getExplosion().getIndirectSourceEntity();
                if (src == null) return;
                var d = entityPayload(src);
                var pos = e.getExplosion().center();
                d.put("x", pos.x); d.put("y", pos.y); d.put("z", pos.z);
                d.put("world", V26McOps.levelName(e.getLevel()));
                d.put("blockCount", e.getAffectedBlocks().size());
                // Detonate 不可取消：cancelled 用"清空受影响方块"近似
                sink.dispatch("entityExplode", d, true, mods -> {
                    if (Boolean.TRUE.equals(mods.get("cancelled"))) e.getAffectedBlocks().clear();
                });
            });
            case "projectileHit" -> NeoForge.EVENT_BUS.addListener((ProjectileImpactEvent e) -> {
                Projectile proj = e.getProjectile();
                var d = new LinkedHashMap<String, Object>();
                d.put("entity", proj.getUUID().toString());
                d.put("projectileType", BuiltInRegistries.ENTITY_TYPE.getKey(proj.getType()).toString());
                var hit = e.getRayTraceResult();
                if (hit instanceof EntityHitResult er && er.getEntity() != null) {
                    d.put("hitEntity", er.getEntity().getUUID().toString());
                    d.put("hitBlock", null);
                } else if (hit instanceof BlockHitResult br) {
                    d.put("hitEntity", null);
                    d.put("hitBlock", blockMap(proj.level(), br.getBlockPos()));
                } else {
                    d.put("hitEntity", null);
                    d.put("hitBlock", null);
                }
                sink.dispatch("projectileHit", d, false, null);
            });

            // ── 方块 ────────────────────────────────────────────────
            case "blockBreak" -> NeoForge.EVENT_BUS.addListener((BreakBlockEvent e) -> {
                Player player = e.getPlayer();
                if (player == null) return;
                var pos = e.getPos();
                var d = new LinkedHashMap<String, Object>();
                d.put("player", player.getUUID().toString());
                d.put("block", BuiltInRegistries.BLOCK.getKey(e.getState().getBlock()).toString());
                d.put("x", pos.getX()); d.put("y", pos.getY()); d.put("z", pos.getZ());
                d.put("world", V26McOps.levelName((Level) e.getLevel()));
                sink.dispatch("blockBreak", d, true, mods -> {
                    if (Boolean.TRUE.equals(mods.get("cancelled"))) e.setCanceled(true);
                });
            });
            case "blockPlace" -> NeoForge.EVENT_BUS.addListener((BlockEvent.EntityPlaceEvent e) -> {
                if (!(e.getEntity() instanceof Player player)) return;
                var pos = e.getPos();
                var d = new LinkedHashMap<String, Object>();
                d.put("player", player.getUUID().toString());
                d.put("block", BuiltInRegistries.BLOCK.getKey(e.getPlacedBlock().getBlock()).toString());
                d.put("blockAgainst", e.getPlacedAgainst() != null
                    ? BuiltInRegistries.BLOCK.getKey(e.getPlacedAgainst().getBlock()).toString() : "minecraft:air");
                d.put("x", pos.getX()); d.put("y", pos.getY()); d.put("z", pos.getZ());
                d.put("world", V26McOps.levelName((Level) e.getLevel()));
                sink.dispatch("blockPlace", d, true, mods -> {
                    if (Boolean.TRUE.equals(mods.get("cancelled"))) e.setCanceled(true);
                });
            });

            default -> {
                registered.remove(eventType);
                Logging.logger().warning("event type not supported on neoforge yet: " + eventType);
            }
        }
        // 移动/潜行/飞行/饥饿共用一个 tick 监听器
        if (TICK_DIFF_EVENTS.contains(eventType)) {
            ensureTickDiff(sink);
        }
    }

    // ── 组合注册 ───────────────────────────────────────────────────

    /** playerInteract 由多个 NeoForge 子类组成（左/右键 × 方块/空气/物品），统一成一个事件键。 */
    private void registerInteract(EventSink sink) {
        NeoForge.EVENT_BUS.addListener((PlayerInteractEvent.LeftClickBlock e) -> interact(sink, e, "LEFT_CLICK_BLOCK"));
        NeoForge.EVENT_BUS.addListener((PlayerInteractEvent.RightClickBlock e) -> interact(sink, e, "RIGHT_CLICK_BLOCK"));
        NeoForge.EVENT_BUS.addListener((PlayerInteractEvent.LeftClickEmpty e) -> interact(sink, e, "LEFT_CLICK_AIR"));
        NeoForge.EVENT_BUS.addListener((PlayerInteractEvent.RightClickEmpty e) -> interact(sink, e, "RIGHT_CLICK_AIR"));
        NeoForge.EVENT_BUS.addListener((PlayerInteractEvent.RightClickItem e) -> interact(sink, e, "RIGHT_CLICK_AIR"));
    }

    private static void interact(EventSink sink, PlayerInteractEvent e, String action) {
        var p = e.getEntity();
        var d = playerPayload(p);
        d.put("action", action);
        var stack = e.getItemStack();
        d.put("material", stack == null || stack.isEmpty()
            ? null : BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
        boolean hasBlock = action.endsWith("_BLOCK");
        d.put("block", hasBlock ? blockMap(e.getLevel(), e.getPos()) : null);
        // 基类没有 setCanceled，子类（Left/RightClickBlock 等）实现 ICancellableEvent
        sink.dispatch("playerInteract", d, true, mods -> {
            if (Boolean.TRUE.equals(mods.get("cancelled")) && e instanceof net.neoforged.bus.api.ICancellableEvent c) {
                c.setCanceled(true);
            }
        });
    }

    /** 移动/潜行/飞行/饥饿：26.1 没有独立事件，用 PlayerTickEvent 与上次状态对比产生。 */
    private void ensureTickDiff(EventSink sink) {
        if (tickDiffRegistered) return;
        synchronized (this) {
            if (tickDiffRegistered) return;
            tickDiffRegistered = true;
            NeoForge.EVENT_BUS.addListener((PlayerTickEvent.Post e) -> tickDiff(e.getEntity(), sink));
        }
    }

    private void tickDiff(Player p, EventSink sink) {
        var id = p.getUUID();
        double x = p.getX(), y = p.getY(), z = p.getZ();
        if (registered.contains("playerMove")) {
            var now = new double[] { x, y, z, p.getYRot(), p.getXRot() };
            var prev = lastMove.put(id, now);
            if (prev != null && (Math.abs(prev[0] - x) > 1e-4 || Math.abs(prev[1] - y) > 1e-4
                || Math.abs(prev[2] - z) > 1e-4 || Math.abs(prev[3] - now[3]) > 1e-3
                || Math.abs(prev[4] - now[4]) > 1e-3)) {
                var d = playerPayload(p);
                var world = V26McOps.levelName(p.level());
                d.put("from", loc(prev, world));
                d.put("to", loc(now, world));
                sink.dispatch("playerMove", d, true, mods -> {
                    if (mods.get("to") instanceof Map<?, ?> m) {
                        p.teleportTo((net.minecraft.server.level.ServerLevel) p.level(),
                            num(m, "x", x), num(m, "y", y), num(m, "z", z), java.util.Set.of(),
                            (float) num(m, "yaw", p.getYRot()), (float) num(m, "pitch", p.getXRot()), true);
                    }
                });
            }
        }
        if (registered.contains("playerToggleSneak")) {
            var prev = lastSneak.put(id, p.isShiftKeyDown());
            if (prev != null && prev != p.isShiftKeyDown()) {
                var d = playerPayload(p);
                d.put("sneaking", p.isShiftKeyDown());
                sink.dispatch("playerToggleSneak", d, false, null);
            }
        }
        if (registered.contains("playerToggleFlight")) {
            var prev = lastFlying.put(id, p.getAbilities().flying);
            if (prev != null && prev != p.getAbilities().flying) {
                var d = playerPayload(p);
                d.put("flying", p.getAbilities().flying);
                sink.dispatch("playerToggleFlight", d, false, null);
            }
        }
        if (registered.contains("foodLevelChange")) {
            int food = p.getFoodData().getFoodLevel();
            var prev = lastFood.put(id, food);
            if (prev != null && prev != food) {
                var d = playerPayload(p);
                d.put("oldFoodLevel", prev);
                d.put("newFoodLevel", food);
                sink.dispatch("foodLevelChange", d, false, mods -> {
                    if (mods.get("newFoodLevel") instanceof Number n) p.getFoodData().setFoodLevel(n.intValue());
                });
            }
        }
    }

    // ── 载荷辅助 ───────────────────────────────────────────────────

    static Map<String, Object> playerPayload(Entity p) {
        var d = new LinkedHashMap<String, Object>();
        d.put("player", p.getUUID().toString());
        return d;
    }

    static Map<String, Object> entityPayload(Entity e) {
        var d = new LinkedHashMap<String, Object>();
        d.put("entity", e.getUUID().toString());
        d.put("entityType", BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString());
        return d;
    }

    static Map<String, Object> loc(Entity e) {
        return loc(new double[] { e.getX(), e.getY(), e.getZ(), e.getYRot(), e.getXRot() },
            V26McOps.levelName(e.level()));
    }

    static Map<String, Object> loc(double[] v, String world) {
        var m = new LinkedHashMap<String, Object>();
        m.put("x", v[0]); m.put("y", v[1]); m.put("z", v[2]);
        m.put("yaw", v[3]); m.put("pitch", v[4]);
        m.put("world", world);
        return m;
    }

    static Map<String, Object> blockMap(Level lvl, BlockPos pos) {
        var m = new LinkedHashMap<String, Object>();
        m.put("x", pos.getX()); m.put("y", pos.getY()); m.put("z", pos.getZ());
        m.put("type", BuiltInRegistries.BLOCK.getKey(lvl.getBlockState(pos).getBlock()).toString());
        m.put("world", V26McOps.levelName(lvl));
        return m;
    }

    static Map<String, Object> containerPayload(Player p, net.minecraft.world.inventory.AbstractContainerMenu menu) {
        var d = playerPayload(p);
        if (menu instanceof V26McOps.YeowMenu ym) {
            // 自定义 Inventory：规范化 + 携带 inventoryId（事件反查表）
            d.put("inventoryType", "CUSTOM");
            d.put("title", ym.title);
            d.put("inventoryId", ym.inventoryId);
            return d;
        }
        d.put("inventoryType", BuiltInRegistries.MENU.getKey(menu.getType()).toString());
        d.put("title", "");
        return d;
    }

    private static boolean isFilledBucket(net.minecraft.world.item.Item item) {
        return item == net.minecraft.world.item.Items.WATER_BUCKET
            || item == net.minecraft.world.item.Items.LAVA_BUCKET
            || item == net.minecraft.world.item.Items.POWDER_SNOW_BUCKET
            || item == net.minecraft.world.item.Items.MILK_BUCKET
            || item == net.minecraft.world.item.Items.PUFFERFISH_BUCKET
            || item == net.minecraft.world.item.Items.SALMON_BUCKET
            || item == net.minecraft.world.item.Items.COD_BUCKET;
    }

    private static double num(Map<?, ?> m, String key, double dflt) {
        var v = m.get(key);
        return v instanceof Number n ? n.doubleValue() : dflt;
    }

    private static ParseResults<CommandSourceStack> reparse(String message, CommandSourceStack src) {
        var cmd = message.startsWith("/") ? message.substring(1) : message;
        return src.getServer().getCommands().getDispatcher().parse(cmd, src);
    }

    /** 伤害类型 → 规范 R1 注册键（如 minecraft:player_attack）；无法解析时退回 getMsgId 并补命名空间。 */
    private static String damageTypeKey(DamageSource src) {
        if (src == null) return "minecraft:generic";
        try {
            return src.typeHolder().unwrapKey().map(k -> k.identifier().toString()).orElse("minecraft:generic");
        } catch (Exception ignored) {}
        var id = src.getMsgId();
        if (id == null || id.isEmpty()) return "minecraft:generic";
        return id.indexOf(':') >= 0 ? id : "minecraft:" + id;
    }
    /** 供版本层诊断用：已注册类型。 */
    Set<String> registered() { return Set.copyOf(registered); }

    /** 支持的事件键（诊断/文档用）。 */
    static List<String> supported() {
        return new ArrayList<>(List.of(
            "playerJoin", "playerQuit", "playerChat", "playerCommand", "playerDeath", "playerRespawn",
            "playerTeleport", "playerItemConsume", "playerDropItem", "playerPickupItem", "playerExpChange",
            "playerLevelChange", "playerGameModeChange", "playerAdvancementDone", "playerInteract",
            "playerMove", "playerToggleSneak", "playerToggleFlight", "foodLevelChange",
            "inventoryOpen", "inventoryClose",
            "entityDamage", "entityDeath", "entitySpawn", "entityRegainHealth", "entityTarget",
            "entityExplode", "projectileHit", "blockBreak", "blockPlace"));
    }
}










