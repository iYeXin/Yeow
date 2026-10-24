package yeow.neoforge.common;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 游戏内操作（任务实现用）的**版本中立接口**：只用 JDK 类型（String / long / double / Map / UUID），
 * 不出现任何 MC 类。版本层的实现负责把每个方法翻译成该版本 MC API。
 *
 * <p>约定：方法返回 Map 时，字段形状必须与 Paper/Folia 的同名任务**完全一致**
 * （`yeow-api` 按同一套字段解析），否则同一份插件代码在不同平台表现不同。
 *
 * <p>物品（ItemStack）用 `{type, amount, meta?}` 表示（meta 只含 `displayName`/`lore`/`enchantments`/
 * `damage`/`unbreakable` 中该版本能无损映射的字段）；空手为 null。
 */
public interface McOps {

    // ── server ───────────────────────────────────────────────────

    String serverVersion();

    int maxPlayers();

    String motd();

    boolean broadcast(String message);

    /** 全局 TPS；没有该概念的平台返回 null（插件自行降级）。 */
    Object tps();

    /** 方块类型 id 列表（`server.getBlocks`；口径 = 该版本注册表里可放置的方块）。 */
    List<String> blockTypes();

    // ── player ───────────────────────────────────────────────────

    /** {uuid, name}；不存在返回 null。 */
    Map<String, Object> playerByUuid(UUID uuid);

    /** {uuid, name}；不存在返回 null。 */
    Map<String, Object> playerByName(String name);

    List<Map<String, Object>> allPlayers();

    boolean sendMessage(UUID uuid, String message);

    /** {x, y, z, yaw, pitch, world}；不存在返回 null。 */
    Map<String, Object> playerLocation(UUID uuid);

    Double playerHealth(UUID uuid);

    boolean setPlayerHealth(UUID uuid, double health);

    int playerPing(UUID uuid);

    /** 小写游戏模式（survival / creative / adventure / spectator）。 */
    String playerGamemode(UUID uuid);

    boolean setPlayerGamemode(UUID uuid, String value);

    int playerFood(UUID uuid);

    boolean setPlayerFood(UUID uuid, int value);

    double playerSaturation(UUID uuid);

    double playerExp(UUID uuid);

    boolean setPlayerExp(UUID uuid, double value);

    int playerLevel(UUID uuid);

    boolean setPlayerLevel(UUID uuid, int value);

    int playerTotalExperience(UUID uuid);

    boolean givePlayerExperience(UUID uuid, int amount);

    double playerWalkSpeed(UUID uuid);

    boolean setPlayerWalkSpeed(UUID uuid, double value);

    double playerFlySpeed(UUID uuid);

    boolean setPlayerFlySpeed(UUID uuid, double value);

    boolean playerAllowFlight(UUID uuid);

    boolean setPlayerAllowFlight(UUID uuid, boolean value);

    boolean playerFlying(UUID uuid);

    boolean setPlayerFlying(UUID uuid, boolean value);

    String playerDisplayName(UUID uuid);

    /** value = null 表示清除自定义显示名。 */
    boolean setPlayerDisplayName(UUID uuid, String value);

    boolean playerSneaking(UUID uuid);

    boolean playerSprinting(UUID uuid);

    String playerWorld(UUID uuid);

    boolean teleportPlayer(UUID uuid, String world, double x, double y, double z, double yaw, double pitch);

    boolean performPlayerCommand(UUID uuid, String command);

    /** reason = null 表示无原因。 */
    boolean kickPlayer(UUID uuid, String reason);

    /** {x, y, z, yaw, pitch, world}；没有床/重生点时返回 null。 */
    Map<String, Object> playerBedLocation(UUID uuid);

    /** `{type, amount, meta?}`；空手返回 null。 */
    Map<String, Object> playerMainHand(UUID uuid);

    /** type 为空/air 表示清空该手；meta 可空。 */
    boolean setPlayerMainHand(UUID uuid, String type, int amount, Map<String, Object> meta);

    Map<String, Object> playerOffHand(UUID uuid);

    boolean setPlayerOffHand(UUID uuid, String type, int amount, Map<String, Object> meta);

    /** `player.snap`：实体公共字段 + 玩家状态 + 双手物品。 */
    Map<String, Object> playerSnapshot(UUID uuid);

    // ── world ────────────────────────────────────────────────────

    /** {type, x, y, z, state, world}；世界/方块不存在时抛 IllegalArgumentException。 */
    Map<String, Object> block(String world, int x, int y, int z);

    boolean setBlock(String world, int x, int y, int z, String type);

    /** 世界时间（26.x：overworld clock 的 ticks）。 */
    long worldTime(String world);

    boolean setWorldTime(String world, long value);

    /** 已知世界名（错误信息/解析用）。 */
    List<String> worlds();

    /** `world.get`：`{name}`；世界不存在返回 null（与 Paper 一致）。 */
    Map<String, Object> worldGet(String name);

    /** `world.getAll`：[{name}]。 */
    List<Map<String, Object>> worldAll();

    /** NORMAL / NETHER / THE_END。 */
    String worldEnvironment(String world);

    /** 最高非空方块的 Y（与 Bukkit `getHighestBlockYAt` 同义）。 */
    int highestBlockY(String world, int x, int z);

    long worldSeed(String world);

    /** 规则名列表（**camelCase**，与 Paper 出参一致）。 */
    List<String> worldGameRules(String world);

    /** 规则值（Boolean/Integer/Double）；未知规则返回 null。 */
    Object worldGameRule(String world, String rule);

    boolean setWorldGameRule(String world, String rule, Object value);

    /** {centerX, centerZ, size, damageAmount, damageBuffer, warningDistance, warningTime}。 */
    Map<String, Object> worldBorder(String world);

    /** 小写：peaceful / easy / normal / hard。 */
    String worldDifficulty(String world);

    boolean setWorldDifficulty(String world, String value);

    boolean worldStorm(String world);

    boolean setWorldStorm(String world, boolean value);

    boolean worldThundering(String world);

    boolean setWorldThundering(String world, boolean value);

    /** {x, y, z, yaw, pitch, world}。 */
    Map<String, Object> worldSpawnLocation(String world);

    /** `world.snap`：name/time/fullTime/storm/thundering/difficulty/spawnLocation/seed/environment/
     *  worldType/gameRules/border（字段与 Paper 一致；无法映射的字段置 null）。 */
    Map<String, Object> worldSnapshot(String world);
}
