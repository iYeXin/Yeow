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

    /** 生物群系命名空间 key（如 minecraft:plains）。 */
    String worldBiome(String world, int x, int y, int z);

    int blockLight(String world, int x, int y, int z);

    int skyLight(String world, int x, int y, int z);

    /** 完整区块快照：`{data, minY, height}`，data = short[]（方块索引）小端序 base64。 */
    Map<String, Object> chunkSnapshot(String world, int x, int z);

    /** 每列最高非空气方块：`{data[, height]}`（withHeight 时附带高度图）。 */
    Map<String, Object> chunkTopSnapshot(String world, int x, int z, boolean withHeight);

    /** `{x, z, world}`（取区块，可能触发加载）。 */
    Map<String, Object> chunkAt(String world, int x, int z);

    boolean chunkLoaded(String world, int x, int z);

    boolean chunkGenerated(String world, int x, int z);

    boolean loadChunk(String world, int x, int z);

    boolean unloadChunk(String world, int x, int z);

    /** sound 为 Paper 枚举名（如 entity.creeper.primed）。 */
    boolean playSound(String world, String sound, double x, double y, double z, float volume, float pitch);

    /** particle 为注册键（如 minecraft:flame）；简单粒子。 */
    boolean spawnParticle(String world, String particle, double x, double y, double z, int count,
                          double dx, double dy, double dz, double speed);

    boolean dropItem(String world, double x, double y, double z, ItemSpec item);

    /** effectOnly = 只有视觉效果（不造成伤害/不引燃）。 */
    boolean strikeLightning(String world, double x, double y, double z, boolean effectOnly);

    boolean setBorderCenter(String world, double x, double z);

    boolean setBorderSize(String world, double size);

    /** 参数为 null 时保持原值。 */
    boolean setBorderDamage(String world, Double amount, Double buffer);

    boolean setBorderWarning(String world, Integer distance, Integer time);

    boolean setBorderMoving(String world, double from, double to, long seconds);

    boolean setWorldSpawn(String world, int x, int y, int z);

    /** 生成实体；type 接受 `minecraft:zombie` 或旧式 `ZOMBIE`。返回实体 UUID。 */
    String spawnEntity(String world, String type, double x, double y, double z);

    /** 投掷物品实体；返回物品实体 UUID。 */
    String spawnItem(String world, String type, int amount, double x, double y, double z);

    /** `world.getEntities`：实体 UUID 列表（含玩家）。 */
    List<String> worldEntities(String world);

    /** `world.getPlayers`：玩家 UUID 列表。 */
    List<String> worldPlayers(String world);

    /** `world.getNearbyEntities`：半径内的实体 UUID（球体距离）。 */
    List<String> worldNearbyEntities(String world, double x, double y, double z, double radius);

    /** `world.createExplosion`：不产生掉落物语义由平台决定。 */
    boolean createExplosion(String world, double x, double y, double z, float power, boolean setFire, boolean breakBlocks);

    // ── recipe ───────────────────────────────────────────────────

    /** `recipe.getForItem`：以该物品为结果的配方 key 列表。 */
    List<String> recipesForItem(String itemType);

    // ── advancement ──────────────────────────────────────────────

    boolean advancementGrant(UUID uuid, String key);

    boolean advancementRevoke(UUID uuid, String key);

    boolean advancementAwardCriteria(UUID uuid, String key, String criteria);

    boolean advancementRevokeCriteria(UUID uuid, String key, String criteria);

    /** `{awardedCriteria, remainingCriteria}`；进度不存在返回 null。 */
    Map<String, Object> advancementProgress(UUID uuid, String key);

    // ── player（消息/音效/标题/客户端侧）────────────────────────────

    boolean playerIsOp(UUID uuid);

    boolean playerPlaySound(UUID uuid, String sound, float volume, float pitch);

    boolean playerStopSound(UUID uuid, String sound);

    boolean playerStopAllSounds(UUID uuid);

    boolean playerSendTitle(UUID uuid, String title, String subtitle, int fadeIn, int stay, int fadeOut);

    boolean playerSendActionBar(UUID uuid, String message);

    boolean playerSendTabHeader(UUID uuid, String header, String footer);

    boolean playerSendBlockChange(UUID uuid, String world, double x, double y, double z,
                                  String blockType, Map<String, Object> state);

    boolean playerSendResourcePack(UUID uuid, String url, String hash, String prompt, boolean force);

    /** 客户端边界：26.1 规范已移除（Paper 也不实现）；返回 false。 */
    boolean playerSetBorder(UUID uuid, double size);

    // ── server / block / material 杂项 ───────────────────────────

    /** 物品注册表 key 列表（`server.getItems`）。 */
    List<String> itemTypes();

    /** 方块 + 物品合并去重（`server.getMaterials`）。 */
    List<String> materialTypes();

    boolean setMotd(String motd);

    boolean breakNaturally(String world, int x, int y, int z);

    boolean materialIsAir(String type);

    boolean materialIsSolid(String type);

    int materialMaxDurability(String type);

    // ── bossbar ──────────────────────────────────────────────────

    String bossbarCreate(String id, String title, String color, String style, double progress,
                         boolean visible, String plugin);

    boolean bossbarDestroy(String id);

    boolean bossbarSetTitle(String id, String title);

    boolean bossbarSetProgress(String id, double progress);

    boolean bossbarSetColor(String id, String color);

    boolean bossbarSetStyle(String id, String style);

    boolean bossbarSetVisible(String id, boolean visible);

    boolean bossbarAddPlayer(String id, UUID player);

    boolean bossbarRemovePlayer(String id, UUID player);

    boolean bossbarRemoveAll(String id);

    /** flag：DARKEN_SKY / PLAY_BOSS_MUSIC / CREATE_FOG。 */
    boolean bossbarSetFlag(String id, String flag, boolean value);

    /** 插件卸载/重载：销毁其名下全部 BossBar。 */
    void bossbarDestroyAllOf(String plugin);

    // ── inventory（玩家物品栏 / 容器方块 / 自定义 GUI）──────────────

    /** 槽位物品；空槽返回 null。 */
    Map<String, Object> invGetItem(InvTarget target, int slot);

    boolean invSetItem(InvTarget target, int slot, ItemSpec item);

    boolean invSetItems(InvTarget target, List<Integer> slots, ItemSpec item);

    boolean invFill(InvTarget target, ItemSpec item);

    /** 返回未放入数量（0 = 全部放入）。 */
    int invAddItem(InvTarget target, ItemSpec item);

    /** 返回未移除数量（0 = 全部移除；按类型 + components 匹配）。 */
    int invRemoveItem(InvTarget target, ItemSpec item);

    /** slot = null 表示清空全部。 */
    boolean invClear(InvTarget target, Integer slot);

    int invSize(InvTarget target);

    /** PLAYER / CUSTOM / 方块实体类型名（CHEST 等）。 */
    String invType(InvTarget target);

    /** 全槽位快照（空槽为 null）。 */
    List<Map<String, Object>> invContents(InvTarget target);

    /** 整容器写入（短数组只写前段；null 元素清空）。 */
    boolean invSetContents(InvTarget target, List<ItemSpec> items);

    // 自定义 Inventory 生命周期
    String invCreate(String id, int size, String title, String plugin);

    boolean invOpen(String id, UUID player);

    boolean invClose(String id);

    boolean invClosePlayer(String id, UUID player);

    List<String> invViewers(String id);

    boolean invDestroy(String id);

    /** 插件卸载/重载：销毁其名下全部自定义 Inventory 并关闭查看者。 */
    void invDestroyAllOf(String plugin);

    // ── pdc（持久化键值；值为字符串，JSON 序列化由 API 层负责）────────

    /** 读；不存在返回 null。 */
    String pdcGet(PdcTarget target, String key);

    boolean pdcSet(PdcTarget target, String key, String value);

    boolean pdcHas(PdcTarget target, String key);

    boolean pdcRemove(PdcTarget target, String key);

    /** 全部完整 key（含命名空间）。 */
    List<String> pdcKeys(PdcTarget target);

    /** 某插件命名空间下的键值（key 不含命名空间前缀）。 */
    Map<String, String> pdcGetAll(PdcTarget target, String plugin);

    // ── scoreboard ───────────────────────────────────────────────

    /** 创建自定义计分板实例（返回 id）。board 为 null/空 表示主计分板。 */
    String createBoard(String id);

    boolean deleteBoard(String id);

    /** `{name, criteria, displayName}`。 */
    Map<String, Object> createObjective(String board, String name, String criteria, String displayName);

    boolean deleteObjective(String board, String name);

    /** `[{name, criteria, displaySlot}]`。 */
    List<Map<String, Object>> getObjectives(String board);

    /** slot：BELOW_NAME / PLAYER_LIST / SIDEBAR；null 清除。 */
    boolean setObjectiveDisplay(String board, String name, String slot);

    Integer getScore(String board, String objective, String entry);

    boolean setScore(String board, String objective, String entry, int value);

    boolean resetScore(String board, String objective, String entry);

    /** `{name}`。 */
    Map<String, Object> createTeam(String board, String name);

    boolean deleteTeam(String board, String name);

    /** TeamInfo（name/displayName/prefix/suffix/color/allowFriendlyFire/canSeeFriendlyInvisibles/
     *  entries/options）；不存在返回 null。 */
    Map<String, Object> getTeam(String board, String name);

    List<Map<String, Object>> getTeams(String board);

    boolean setTeamDisplayName(String board, String name, String displayName);

    boolean setTeamPrefix(String board, String name, String prefix);

    boolean setTeamSuffix(String board, String name, String suffix);

    boolean setTeamColor(String board, String name, String color);

    boolean setTeamFriendlyFire(String board, String name, boolean allow);

    boolean setTeamSeeInvisible(String board, String name, boolean canSee);

    boolean setTeamOption(String board, String name, String option, String value);

    boolean teamAddEntry(String board, String name, String entry);

    boolean teamRemoveEntry(String board, String name, String entry);

    List<String> teamGetEntries(String board, String name);

    /** 把玩家切到自定义计分板（下发 objective/score/team/display 包）；board 为空 → 主计分板。 */
    boolean setPlayerBoard(UUID uuid, String board);

    // ── entity ───────────────────────────────────────────────────

    /** `{uuid}`；不存在返回 null。 */
    Map<String, Object> entityGet(UUID uuid);

    /** 实体公共字段（与 player.snap 的实体部分逐字段一致；非生物没有 health/maxHealth/isDead）。 */
    Map<String, Object> entitySnapshot(UUID uuid);

    String entityType(UUID uuid);

    String entityName(UUID uuid);

    String entityCustomName(UUID uuid);

    boolean setEntityCustomName(UUID uuid, String value);

    boolean setEntityCustomNameVisible(UUID uuid, boolean value);

    String entityWorld(UUID uuid);

    boolean teleportEntity(UUID uuid, String world, double x, double y, double z, double yaw, double pitch);

    boolean entityGlowing(UUID uuid);

    boolean setEntityGlowing(UUID uuid, boolean value);

    boolean entityInvulnerable(UUID uuid);

    boolean setEntityInvulnerable(UUID uuid, boolean value);

    boolean entitySilent(UUID uuid);

    boolean setEntitySilent(UUID uuid, boolean value);

    boolean entityHasGravity(UUID uuid);

    boolean setEntityGravity(UUID uuid, boolean value);

    List<String> entityPassengers(UUID uuid);

    /** 骑乘的实体 UUID；没有返回 null。 */
    String entityVehicle(UUID uuid);

    Map<String, Object> entityBoundingBox(UUID uuid);

    boolean entityRemove(UUID uuid);

    boolean entityDead(UUID uuid);

    Double entityHealth(UUID uuid);

    boolean setEntityHealth(UUID uuid, double value);

    Double entityMaxHealth(UUID uuid);

    boolean addPotionEffect(UUID uuid, String type, int duration, int amplifier,
                            boolean ambient, boolean particles, boolean icon);

    boolean removePotionEffect(UUID uuid, String type);

    boolean clearPotionEffects(UUID uuid);

    List<Map<String, Object>> entityActivePotionEffects(UUID uuid);

    /** {x, y, z}（方块/秒）。 */
    Map<String, Object> entityVelocity(UUID uuid);

    boolean setEntityVelocity(UUID uuid, double x, double y, double z);

    int entityFireTicks(UUID uuid);

    boolean setEntityFireTicks(UUID uuid, int value);

    int entityTicksLived(UUID uuid);

    boolean setEntityTicksLived(UUID uuid, int value);

    boolean entityOnGround(UUID uuid);

    /** damager = 伤害来源实体 UUID（可空）。 */
    boolean damageEntity(UUID uuid, double amount, UUID damager);

    /** 实体目标（Mob）或导航目标（PathfinderMob）；不保证生效（取决于实体类型/寻路）。 */
    boolean setEntityTarget(UUID uuid, String targetUuid, String world,
                            Double x, Double y, Double z, Double speed);
}










