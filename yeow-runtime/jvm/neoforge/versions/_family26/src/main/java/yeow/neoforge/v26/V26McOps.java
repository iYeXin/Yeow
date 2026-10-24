package yeow.neoforge.v26;

import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.clock.WorldClocks;
import yeow.neoforge.common.McOps;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 26.x 的 {@link McOps} 实现：任务用到的 MC 调用都集中在这里（**版本层唯一的"重"文件**）。
 *
 * <p>返回形状必须与 Paper/Folia 同名任务一致（`yeow-api` 按同一套字段解析）。
 * 升级 MC 行时，编译错误基本都落在本文件 + {@link V26Events}。
 *
 * <p>26.1 的两处 API 变化：`ResourceLocation` → `Identifier`；世界时间 → WorldClock
 * （读 `Level#getOverworldClockTime`，写 `ServerClockManager#setTotalTicks`）。
 */
final class V26McOps implements McOps {

    private static net.minecraft.server.MinecraftServer server() { return YeowNeoForge.server(); }

    // ── server ─────────────────────────────────────────────────────

    @Override public String serverVersion() { return server().getServerVersion(); }

    @Override public int maxPlayers() { return server().getMaxPlayers(); }

    @Override public String motd() { return server().getMotd(); }

    @Override public boolean broadcast(String message) {
        server().getPlayerList().broadcastSystemMessage(Component.literal(message == null ? "" : message), false);
        return true;
    }

    @Override public Object tps() { return null; } // 与 Folia 一致：没有全局 TPS，插件自行降级

    // ── player ─────────────────────────────────────────────────────

    @Override public Map<String, Object> playerByUuid(UUID uuid) {
        var pl = server().getPlayerList().getPlayer(uuid);
        return pl != null ? playerMap(pl) : null;
    }

    @Override public Map<String, Object> playerByName(String name) {
        var pl = server().getPlayerList().getPlayerByName(name);
        return pl != null ? playerMap(pl) : null;
    }

    @Override public List<Map<String, Object>> allPlayers() {
        var out = new ArrayList<Map<String, Object>>();
        for (var pl : server().getPlayerList().getPlayers()) out.add(playerMap(pl));
        return out;
    }

    @Override public boolean sendMessage(UUID uuid, String message) {
        var pl = requirePlayer(uuid);
        pl.sendSystemMessage(Component.literal(message == null ? "" : message));
        return true;
    }

    @Override public Map<String, Object> playerLocation(UUID uuid) {
        var pl = requirePlayer(uuid);
        var m = new LinkedHashMap<String, Object>();
        m.put("x", pl.getX()); m.put("y", pl.getY()); m.put("z", pl.getZ());
        m.put("yaw", (double) pl.getYRot()); m.put("pitch", (double) pl.getXRot());
        m.put("world", levelName(pl.level()));
        return m;
    }

    @Override public Double playerHealth(UUID uuid) { return (double) requirePlayer(uuid).getHealth(); }

    @Override public boolean setPlayerHealth(UUID uuid, double health) {
        requirePlayer(uuid).setHealth((float) health);
        return true;
    }

    // ── world ──────────────────────────────────────────────────────

    @Override public Map<String, Object> block(String world, int x, int y, int z) {
        var lvl = level(world);
        var pos = new BlockPos(x, y, z);
        var st = lvl.getBlockState(pos);
        var m = new LinkedHashMap<String, Object>();
        m.put("type", BuiltInRegistries.BLOCK.getKey(st.getBlock()).toString());
        m.put("x", x); m.put("y", y); m.put("z", z);
        // PoC：方块属性（BlockState 的 property map）暂不展开，形状保持
        m.put("state", Map.of());
        m.put("world", levelName(lvl));
        return m;
    }

    @Override public boolean setBlock(String world, int x, int y, int z, String type) {
        var lvl = level(world);
        var id = Identifier.tryParse(type);
        if (id == null) throw new IllegalArgumentException("Invalid block id: " + type);
        var block = BuiltInRegistries.BLOCK.getValue(id);
        if (block == null || block == Blocks.AIR && !"minecraft:air".equals(id.toString())) {
            throw new IllegalArgumentException("Unknown block type: " + type);
        }
        lvl.setBlock(new BlockPos(x, y, z), block.defaultBlockState(), 3);
        return true;
    }

    @Override public long worldTime(String world) { return level(world).getOverworldClockTime(); }

    @Override public boolean setWorldTime(String world, long value) {
        var s = server();
        var registry = s.registryAccess().lookupOrThrow(Registries.WORLD_CLOCK);
        var clock = registry.getOrThrow(WorldClocks.OVERWORLD);
        s.clockManager().setTotalTicks(clock, value);
        return true;
    }

    @Override public List<String> worlds() {
        var out = new ArrayList<String>();
        for (var l : server().getAllLevels()) out.add(levelName(l));
        return out;
    }

    @Override public Map<String, Object> worldGet(String name) {
        var s = server();
        if (name == null || name.isEmpty()) return Map.of("name", levelName(s.overworld()));
        for (var lvl : s.getAllLevels()) {
            if (name.equals(levelName(lvl)) || name.equals(rawLevelName(lvl))
                || name.equals(lvl.dimension().identifier().toString())) {
                return Map.of("name", levelName(lvl));
            }
        }
        return null;
    }

    @Override public List<Map<String, Object>> worldAll() {
        var out = new ArrayList<Map<String, Object>>();
        for (var l : server().getAllLevels()) out.add(Map.of("name", levelName(l)));
        return out;
    }

    // ── 解析辅助 ───────────────────────────────────────────────────

    private static Map<String, Object> playerMap(ServerPlayer pl) {
        return Map.of("uuid", pl.getUUID().toString(), "name", playerName(pl));
    }

    static String playerName(ServerPlayer pl) {
        var n = pl.getName();
        return n != null ? n.getString() : pl.getStringUUID();
    }

    private static ServerPlayer requirePlayer(UUID uuid) {
        var pl = server().getPlayerList().getPlayer(uuid);
        if (pl == null) throw new IllegalArgumentException("Player not found: " + uuid);
        return pl;
    }

    /** 世界解析：维度路径（overworld / the_nether / the_end）、**Bukkit 别名**（world / world_nether /
     *  world_the_end）或完整 id；缺省主世界。 */
    static ServerLevel level(String name) {
        var s = server();
        if (name == null || name.isEmpty()) return s.overworld();
        for (var lvl : s.getAllLevels()) {
            if (name.equals(levelName(lvl)) || name.equals(rawLevelName(lvl))
                || name.equals(lvl.dimension().identifier().toString())) return lvl;
        }
        throw new IllegalArgumentException("World not found: " + name);
    }

    /**
     * 对外的世界名：用 **Bukkit 别名**（world / world_nether / world_the_end），与 Paper 一致——
     * `yeow-api` 的插件按这个名字回填 `world.getBlock` 等任务，跨平台时才不会出现"世界找不到"。
     */
    static String levelName(Level level) {
        return switch (rawLevelName(level)) {
            case "overworld" -> "world";
            case "the_nether" -> "world_nether";
            case "the_end" -> "world_the_end";
            default -> rawLevelName(level);
        };
    }

    /** 维度路径（overworld / the_nether / the_end）。 */
    static String rawLevelName(Level level) { return level.dimension().identifier().getPath(); }
}
