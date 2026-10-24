package yeow.neoforge.v26;

import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.level.Level;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.entity.player.PlayerEvent;
import net.neoforged.neoforge.event.level.block.BreakBlockEvent;
import yeow.neoforge.common.EventAdapter;
import yeow.neoforge.common.EventSink;
import yeow.neoforge.common.Logging;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 26.x 的事件适配：把 NeoForge 事件翻译成 Yeow 的 camelCase 键 + Paper 同形载荷。
 *
 * <p>已实现：`playerJoin` / `playerQuit` / `blockBreak`（可取消）。
 * 注意 26.1 起方块破坏事件是 `net.neoforged.neoforge.event.level.block.BreakBlockEvent`。
 */
final class V26Events implements EventAdapter {
    private final Set<String> registered = ConcurrentHashMap.newKeySet();

    @Override
    public void ensureRegistered(String eventType, EventSink sink) {
        if (!registered.add(eventType)) return;
        switch (eventType) {
            case "playerJoin" -> NeoForge.EVENT_BUS.addListener((PlayerEvent.PlayerLoggedInEvent e) -> onJoin(e, sink));
            case "playerQuit" -> NeoForge.EVENT_BUS.addListener((PlayerEvent.PlayerLoggedOutEvent e) -> onQuit(e, sink));
            case "blockBreak" -> NeoForge.EVENT_BUS.addListener((BreakBlockEvent e) -> onBlockBreak(e, sink));
            default -> {
                registered.remove(eventType);
                Logging.logger().warning("event type not supported on neoforge yet: " + eventType);
            }
        }
    }

    private static void onJoin(PlayerEvent.PlayerLoggedInEvent e, EventSink sink) {
        if (!(e.getEntity() instanceof Player p)) return;
        var data = new LinkedHashMap<String, Object>();
        data.put("player", p.getUUID().toString());
        // NeoForge 没有可写的 joinMessage（由其他模组/原版负责）——形状保持、置空串
        data.put("joinMessage", "");
        sink.dispatch("playerJoin", data, false, null);
    }

    private static void onQuit(PlayerEvent.PlayerLoggedOutEvent e, EventSink sink) {
        if (!(e.getEntity() instanceof Player p)) return;
        var data = new LinkedHashMap<String, Object>();
        data.put("player", p.getUUID().toString());
        data.put("quitMessage", "");
        sink.dispatch("playerQuit", data, false, null);
    }

    private static void onBlockBreak(BreakBlockEvent e, EventSink sink) {
        Player player = e.getPlayer();
        if (player == null) return;
        var pos = e.getPos();
        var data = new LinkedHashMap<String, Object>();
        data.put("player", player.getUUID().toString());
        data.put("block", BuiltInRegistries.BLOCK.getKey(e.getState().getBlock()).toString());
        data.put("x", pos.getX());
        data.put("y", pos.getY());
        data.put("z", pos.getZ());
        data.put("world", e.getLevel() instanceof Level l ? V26McOps.levelName(l) : "unknown");
        // 可取消：JS 回写 cancelled → 调该版本的取消 API
        sink.dispatch("blockBreak", data, true, mods -> {
            if (Boolean.TRUE.equals(mods.get("cancelled"))) e.setCanceled(true);
        });
    }

    /** 供版本层诊断用：已注册类型。 */
    Set<String> registered() { return Set.copyOf(registered); }

    /** 载荷字段名约定（防手滑改字段）：与 Paper 的 putP 一致。 */
    static Map<String, Object> emptyPayload() { return new LinkedHashMap<>(); }
}

