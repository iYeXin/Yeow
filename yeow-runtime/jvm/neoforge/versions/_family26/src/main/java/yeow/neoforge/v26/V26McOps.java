package yeow.neoforge.v26;

import net.minecraft.core.BlockPos;
import net.minecraft.core.component.DataComponents;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.minecraft.ChatFormatting;
import net.minecraft.nbt.CompoundTag;
import net.neoforged.fml.loading.FMLPaths;
import yeow.neoforge.common.PdcTarget;
import net.minecraft.network.protocol.game.ClientboundSetDisplayObjectivePacket;
import net.minecraft.network.protocol.game.ClientboundSetObjectivePacket;
import net.minecraft.network.protocol.game.ClientboundSetPlayerTeamPacket;
import net.minecraft.network.protocol.game.ClientboundSetScorePacket;
import net.minecraft.world.Difficulty;
import net.minecraft.world.scores.DisplaySlot;
import net.minecraft.world.scores.Objective;
import net.minecraft.world.scores.PlayerTeam;
import net.minecraft.world.scores.ScoreHolder;
import net.minecraft.world.scores.Scoreboard;
import net.minecraft.world.scores.Team;
import net.minecraft.world.scores.criteria.ObjectiveCriteria;
import net.minecraft.world.damagesource.DamageSource;
import net.minecraft.world.entity.EntitySpawnReason;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.Container;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.SimpleContainer;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.inventory.AbstractContainerMenu;
import net.minecraft.world.inventory.ContainerInput;
import net.minecraft.world.inventory.MenuType;
import net.minecraft.world.inventory.Slot;
import net.minecraft.world.SimpleMenuProvider;
import yeow.neoforge.common.EventSink;
import yeow.neoforge.common.InvTarget;
import yeow.neoforge.common.ItemSpec;
import yeow.neoforge.common.Logging;
import net.minecraft.world.clock.WorldClocks;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.item.component.ItemLore;
import net.minecraft.world.level.GameType;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.gamerules.GameRule;
import net.minecraft.world.level.levelgen.Heightmap;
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
 * <p>26.1 的几处 API 变化：`ResourceLocation` → `Identifier`；世界时间是 WorldClock
 * （读 `Level#getOverworldClockTime`，写 `ServerClockManager#setTotalTicks`）；
 * 游戏规则是 `world.level.gamerules.GameRules`（`availableRules()` / `get` / `set`）；
 * 天气状态在 `WeatherData` 上。
 */
// LIMITATION(26.1): 物品 meta 只映射 displayName/lore/damage/unbreakable（不写 enchantments/customModelData）。
// LIMITATION(26.1): player.setLevel 走 giveExperienceLevels 触发事件，再强制写 experienceLevel。
// LIMITATION(26.1): entity.setTarget 的位置目标只在 PathfinderMob 上生效（取决于实体寻路能力）。
// LIMITATION(26.1): world.getHighestBlockY 先加载区块（未加载区块的高度图会返回 minY）。
// LIMITATION(26.1): 部分 gamerule 改名（doDaylightCycle→advanceTime、doWeatherCycle→advanceWeather、doTileDrops→blockDrops 等），已用别名兼容；未列出的旧名会返回 null。
// LIMITATION(26.1): 自定义计分板（scoreboard.createBoard）只存在于内存注册表，重启即失效；不持久化。
// LIMITATION(26.1): scoreboard.setPlayerBoard 通过下发 objective/score/team/display 包实现（无服务端 per-player 计分板切换）；主计分板为默认状态。
// LIMITATION(26.1): 队伍颜色在 26.1 用 ChatFormatting、26.2+ 用 Optional<TeamColor>——由各版本目录的 ScoreboardHooks 分叉。
// LIMITATION(26.1): 世界级 PDC 用 `<gameDir>/yeow/pdc/<world>.json` 落盘（不是 MC 的 SavedData）；玩家/实体/方块实体用 `getPersistentData()` 的 `yeow_pdc` 子标签。
// LIMITATION(26.1): 方块 PDC 要求该坐标存在方块实体（箱子等）；普通方块明确报错（不静默写入）。
// LIMITATION(26.1): BossBar 用自建 `ServerBossEvent`（不进 `/bossbar` 命令的持久化列表，重启即失效）；JS GC 回收经 InstanceRegistry 释放。
// LIMITATION(26.1): 区块快照走 base64(short[] 小端序) 的 JSON 传输——完整区块约 200KB+，二进制传输启用前开销偏大。
// LIMITATION(26.1): world.getWorldType 无对应物（返回 null）；world.setSpawnLocation 走 RespawnData。
// LIMITATION(26.1): player.setPlayerListName 未实现——26.1 没有 setter，需写 ServerPlayer 的 tabListDisplayName（mixin/accessor）+ ClientboundPlayerInfoUpdatePacket。
// LIMITATION(26.1): player.setBorder 在规范中已移除（客户端边界），调用明确抛 UnsupportedOperationException；用 world.setBorderSize。
// LIMITATION(26.1): recipe.add / recipe.remove 未实现——26.x 的 RecipeManager 由数据包驱动且不可在运行时增删；正确路径是写数据包 JSON + `/reload`（需要平台侧文件/重载钩子）。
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

    /** 方块索引表（`server.getBlocks` 与区块快照共用同一顺序）。 */
    private volatile List<Identifier> blockIdList;
    private volatile Map<Identifier, Integer> blockIndex;

    private List<Identifier> blockIds() {
        var list = blockIdList;
        if (list == null) {
            synchronized (this) {
                if (blockIdList == null) {
                    var ids = new ArrayList<Identifier>();
                    for (var id : BuiltInRegistries.BLOCK.keySet()) ids.add(id);
                    var idx = new LinkedHashMap<Identifier, Integer>();
                    for (int i = 0; i < ids.size(); i++) idx.put(ids.get(i), i);
                    blockIndex = idx;
                    blockIdList = List.copyOf(ids);
                }
                list = blockIdList;
            }
        }
        return list;
    }

    private int blockIdx(net.minecraft.world.level.block.Block block) {
        blockIds();
        var idx = blockIndex;
        return idx != null ? idx.getOrDefault(BuiltInRegistries.BLOCK.getKey(block), 0) : 0;
    }

    @Override public List<String> blockTypes() {
        return blockIds().stream().map(Identifier::toString).toList();
    }

    @Override public Map<String, Object> chunkSnapshot(String world, int x, int z) {
        var lvl = level(world);
        lvl.getChunk(x >> 4, z >> 4); // 可能触发加载（规范：取区块）
        int minY = lvl.getMinY();
        int height = lvl.getHeight();
        var buf = java.nio.ByteBuffer.allocate(16 * 16 * height * 2).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        var pos = new BlockPos.MutableBlockPos();
        for (int y = minY; y < minY + height; y++) {
            for (int dz = 0; dz < 16; dz++) {
                for (int dx = 0; dx < 16; dx++) {
                    pos.set((x & ~15) + dx, y, (z & ~15) + dz);
                    buf.putShort((short) blockIdx(lvl.getBlockState(pos).getBlock()));
                }
            }
        }
        var m = new LinkedHashMap<String, Object>();
        m.put("data", java.util.Base64.getEncoder().encodeToString(buf.array()));
        m.put("minY", minY);
        m.put("height", height);
        return m;
    }

    @Override public Map<String, Object> chunkTopSnapshot(String world, int x, int z, boolean withHeight) {
        var lvl = level(world);
        lvl.getChunk(x >> 4, z >> 4);
        int minY = lvl.getMinY();
        int airIdx = blockIdx(net.minecraft.world.level.block.Blocks.AIR);
        var data = java.nio.ByteBuffer.allocate(256 * 2).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        var heights = withHeight ? java.nio.ByteBuffer.allocate(256 * 2).order(java.nio.ByteOrder.LITTLE_ENDIAN) : null;
        var pos = new BlockPos.MutableBlockPos();
        for (int dz = 0; dz < 16; dz++) {
            for (int dx = 0; dx < 16; dx++) {
                int wx = (x & ~15) + dx;
                int wz = (z & ~15) + dz;
                int y = Math.max(minY, lvl.getHeight(Heightmap.Types.MOTION_BLOCKING, wx, wz) - 1);
                pos.set(wx, y, wz);
                var block = lvl.getBlockState(pos).getBlock();
                boolean empty = block == net.minecraft.world.level.block.Blocks.AIR
                    || block == net.minecraft.world.level.block.Blocks.CAVE_AIR
                    || block == net.minecraft.world.level.block.Blocks.VOID_AIR;
                data.putShort((short) (empty ? airIdx : blockIdx(block)));
                if (heights != null) heights.putShort((short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, y)));
            }
        }
        var m = new LinkedHashMap<String, Object>();
        m.put("data", java.util.Base64.getEncoder().encodeToString(data.array()));
        if (heights != null) m.put("height", java.util.Base64.getEncoder().encodeToString(heights.array()));
        return m;
    }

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
        requirePlayer(uuid).sendSystemMessage(richText(message));
        return true;
    }

    @Override public Map<String, Object> playerLocation(UUID uuid) { return loc(requirePlayer(uuid)); }

    @Override public Double playerHealth(UUID uuid) { return (double) requirePlayer(uuid).getHealth(); }

    @Override public boolean setPlayerHealth(UUID uuid, double health) {
        requirePlayer(uuid).setHealth((float) health);
        return true;
    }

    @Override public int playerPing(UUID uuid) { return requirePlayer(uuid).connection.latency(); }

    @Override public String playerGamemode(UUID uuid) { return requirePlayer(uuid).gameMode().getName(); }

    @Override public boolean setPlayerGamemode(UUID uuid, String value) {
        var gt = GameType.valueOf(String.valueOf(value).toUpperCase(java.util.Locale.ROOT));
        requirePlayer(uuid).setGameMode(gt);
        return true;
    }

    @Override public int playerFood(UUID uuid) { return requirePlayer(uuid).getFoodData().getFoodLevel(); }

    @Override public boolean setPlayerFood(UUID uuid, int value) {
        requirePlayer(uuid).getFoodData().setFoodLevel(value);
        return true;
    }

    @Override public double playerSaturation(UUID uuid) { return requirePlayer(uuid).getFoodData().getSaturationLevel(); }

    @Override public double playerExp(UUID uuid) { return requirePlayer(uuid).experienceProgress; }

    @Override public boolean setPlayerExp(UUID uuid, double value) {
        requirePlayer(uuid).experienceProgress = (float) value;
        return true;
    }

    @Override public int playerLevel(UUID uuid) { return requirePlayer(uuid).experienceLevel; }

    @Override public boolean setPlayerLevel(UUID uuid, int value) {
        var pl = requirePlayer(uuid);
        // 走 giveExperienceLevels 才会触发 NeoForge 的 PlayerXpEvent.LevelChange（与 Bukkit setLevel 的事件语义一致）
        pl.giveExperienceLevels(value - pl.experienceLevel);
        pl.experienceLevel = value;
        return true;
    }

    @Override public int playerTotalExperience(UUID uuid) { return requirePlayer(uuid).totalExperience; }

    @Override public boolean givePlayerExperience(UUID uuid, int amount) {
        requirePlayer(uuid).giveExperiencePoints(amount);
        return true;
    }

    @Override public double playerWalkSpeed(UUID uuid) { return requirePlayer(uuid).getAbilities().getWalkingSpeed(); }

    @Override public boolean setPlayerWalkSpeed(UUID uuid, double value) {
        var pl = requirePlayer(uuid);
        pl.getAbilities().setWalkingSpeed((float) value);
        pl.onUpdateAbilities();
        return true;
    }

    @Override public double playerFlySpeed(UUID uuid) { return requirePlayer(uuid).getAbilities().getFlyingSpeed(); }

    @Override public boolean setPlayerFlySpeed(UUID uuid, double value) {
        var pl = requirePlayer(uuid);
        pl.getAbilities().setFlyingSpeed((float) value);
        pl.onUpdateAbilities();
        return true;
    }

    @Override public boolean playerAllowFlight(UUID uuid) { return requirePlayer(uuid).getAbilities().mayfly; }

    @Override public boolean setPlayerAllowFlight(UUID uuid, boolean value) {
        var pl = requirePlayer(uuid);
        pl.getAbilities().mayfly = value;
        pl.onUpdateAbilities();
        return true;
    }

    @Override public boolean playerFlying(UUID uuid) { return requirePlayer(uuid).getAbilities().flying; }

    @Override public boolean setPlayerFlying(UUID uuid, boolean value) {
        var pl = requirePlayer(uuid);
        pl.getAbilities().flying = value;
        pl.onUpdateAbilities();
        return true;
    }

    @Override public String playerDisplayName(UUID uuid) {
        // setDisplayName 用 setCustomName 实现；原版 Player#getDisplayName 不读 custom name，
        // 因此先读 custom name 再回退（保证 get/setDisplayName 往返一致——Core 合同）。
        var p = requirePlayer(uuid);
        var custom = p.getCustomName();
        return custom != null ? custom.getString() : p.getDisplayName().getString();
    }

    @Override public boolean setPlayerDisplayName(UUID uuid, String value) {
        requirePlayer(uuid).setCustomName(value == null ? null : Component.literal(value));
        return true;
    }

    @Override public boolean playerSneaking(UUID uuid) { return requirePlayer(uuid).isShiftKeyDown(); }

    @Override public boolean playerSprinting(UUID uuid) { return requirePlayer(uuid).isSprinting(); }

    @Override public String playerWorld(UUID uuid) { return levelName(requirePlayer(uuid).level()); }

    @Override public boolean teleportPlayer(UUID uuid, String world, double x, double y, double z, double yaw, double pitch) {
        var pl = requirePlayer(uuid);
        var lvl = world == null || world.isEmpty() ? (ServerLevel) pl.level() : level(world);
        pl.teleportTo(lvl, x, y, z, java.util.Set.of(), (float) yaw, (float) pitch, true);
        return true;
    }

    @Override public boolean performPlayerCommand(UUID uuid, String command) {
        var pl = requirePlayer(uuid);
        var src = pl.createCommandSourceStack();

        try {
            // 26.1 的 `Commands.performPrefixedCommand` 返回 void（未知命令只发给 source），
            // 直接走 dispatcher 才能拿到成功/失败；与 Bukkit `performCommand` 的 boolean 语义一致。
            // 26.1 的 `Commands.performPrefixedCommand` 返回 void（未知命令只发给 source），
            // 直接走 dispatcher 才能拿到成功/失败；与 Bukkit `performCommand` 的 boolean 语义一致。
            return server().getCommands().getDispatcher()
                .execute(command.startsWith("/") ? command.substring(1) : command, src) > 0;
        } catch (Exception e) {
            return false;
        }
    }

    @Override public boolean kickPlayer(UUID uuid, String reason) {
        requirePlayer(uuid).connection.disconnect(Component.literal(reason == null ? "" : reason));
        return true;
    }

    @Override public Map<String, Object> playerBedLocation(UUID uuid) {
        var pl = requirePlayer(uuid);
        var cfg = pl.getRespawnConfig();
        if (cfg == null) return null;
        var rd = cfg.respawnData();
        var pos = rd.pos();
        var m = new LinkedHashMap<String, Object>();
        m.put("x", pos.getX() + 0.5); m.put("y", (double) pos.getY()); m.put("z", pos.getZ() + 0.5);
        m.put("yaw", 0.0); m.put("pitch", 0.0);
        var lvl = server().getLevel(rd.dimension());
        m.put("world", lvl != null ? levelName(lvl) : rd.dimension().identifier().getPath());
        return m;
    }

    @Override public Map<String, Object> playerMainHand(UUID uuid) { return itemMap(requirePlayer(uuid).getMainHandItem()); }

    @Override public boolean setPlayerMainHand(UUID uuid, String type, int amount, Map<String, Object> meta) {
        requirePlayer(uuid).setItemInHand(InteractionHand.MAIN_HAND, buildItem(type, amount, meta));
        return true;
    }

    @Override public Map<String, Object> playerOffHand(UUID uuid) { return itemMap(requirePlayer(uuid).getOffhandItem()); }

    @Override public boolean setPlayerOffHand(UUID uuid, String type, int amount, Map<String, Object> meta) {
        requirePlayer(uuid).setItemInHand(InteractionHand.OFF_HAND, buildItem(type, amount, meta));
        return true;
    }

    @Override public Map<String, Object> playerSnapshot(UUID uuid) {
        var pl = requirePlayer(uuid);
        var m = new LinkedHashMap<String, Object>();
        m.put("uuid", pl.getUUID().toString());
        putEntityFields(m, pl);
        m.put("online", !pl.hasDisconnected());
        m.put("ping", pl.connection.latency());
        m.put("gamemode", pl.gameMode().getName());
        m.put("food", pl.getFoodData().getFoodLevel());
        m.put("saturation", (double) pl.getFoodData().getSaturationLevel());
        m.put("exp", (double) pl.experienceProgress);
        m.put("level", pl.experienceLevel);
        m.put("totalExperience", pl.totalExperience);
        m.put("isOp", pl.permissions().hasPermission(net.minecraft.server.permissions.Permissions.COMMANDS_GAMEMASTER));
        m.put("allowFlight", pl.getAbilities().mayfly);
        m.put("isFlying", pl.getAbilities().flying);
        m.put("isSneaking", pl.isShiftKeyDown());
        m.put("isSprinting", pl.isSprinting());
        m.put("walkSpeed", (double) pl.getAbilities().getWalkingSpeed());
        m.put("flySpeed", (double) pl.getAbilities().getFlyingSpeed());
        m.put("displayName", playerDisplayName(uuid));
        m.put("bedLocation", playerBedLocation(uuid));
        m.put("mainHand", itemMap(pl.getMainHandItem()));
        m.put("offHand", itemMap(pl.getOffhandItem()));
        return m;
    }

    // ── world ──────────────────────────────────────────────────────

    @Override public Map<String, Object> block(String world, int x, int y, int z) {
        var lvl = level(world);
        var pos = new BlockPos(x, y, z);
        var st = lvl.getBlockState(pos);
        var m = new LinkedHashMap<String, Object>();
        m.put("type", BuiltInRegistries.BLOCK.getKey(st.getBlock()).toString());
        m.put("x", x); m.put("y", y); m.put("z", z);
        m.put("state", Map.of()); // 开发预览：方块属性 map 暂不展开，形状保持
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

    @Override public String worldEnvironment(String world) {
        return switch (rawLevelName(level(world))) {
            case "the_nether" -> "NETHER";
            case "the_end" -> "THE_END";
            default -> "NORMAL";
        };
    }

    @Override public int highestBlockY(String world, int x, int z) {
        var lvl = level(world);
        // 未加载的区块高度图会返回 minY：先取一次区块（加载/生成），再读高度图
        lvl.getChunk(x >> 4, z >> 4);
        int y = lvl.getHeight(Heightmap.Types.MOTION_BLOCKING, x, z) - 1;
        return Math.max(y, lvl.getMinY());
    }

    @Override public long worldSeed(String world) { return level(world).getSeed(); }

    @Override public List<String> worldGameRules(String world) {
        // 26.1 的 GameRule.id() 是 snake_case（advance_time）；Paper 出参是 camelCase（advanceTime）
        return level(world).getGameRules().availableRules().map(r -> camel(r.id())).toList();
    }

    /** snake_case → camelCase（advance_time → advanceTime），与 Paper 的 gameRuleCamel 同口径。 */
    private static String camel(String id) {
        if (id.indexOf('_') < 0) return id; // 已是 camelCase / 单词 id
        var parts = id.toLowerCase(java.util.Locale.ROOT).split("_");
        var sb = new StringBuilder(parts[0]);
        for (int i = 1; i < parts.length; i++) {
            if (parts[i].isEmpty()) continue;
            sb.append(Character.toUpperCase(parts[i].charAt(0))).append(parts[i].substring(1));
        }
        return sb.toString();
    }

    @Override public Object worldGameRule(String world, String rule) {
        var lvl = level(world);
        var r = findRule(lvl, rule);
        return r != null ? lvl.getGameRules().get(r) : null;
    }

    @Override @SuppressWarnings({"unchecked", "rawtypes"})
    public boolean setWorldGameRule(String world, String rule, Object value) {
        var lvl = level(world);
        var r = findRule(lvl, rule);
        if (r == null) return false;
        Object typed = coerce(r, value);
        if (typed != null) lvl.getGameRules().set((GameRule) r, typed, lvl.getServer());
        return true;
    }

    @Override public Map<String, Object> worldBorder(String world) {
        var b = level(world).getWorldBorder();
        var m = new LinkedHashMap<String, Object>();
        m.put("centerX", b.getCenterX());
        m.put("centerZ", b.getCenterZ());
        m.put("size", b.getSize());
        m.put("damageAmount", b.getDamagePerBlock());
        m.put("damageBuffer", b.getSafeZone());
        m.put("warningDistance", b.getWarningBlocks());
        m.put("warningTime", b.getWarningTime());
        return m;
    }

    @Override public String worldDifficulty(String world) {
        return level(world).getLevelData().getDifficulty().name().toLowerCase(java.util.Locale.ROOT);
    }

    @Override public boolean setWorldDifficulty(String world, String value) {
        var d = Difficulty.valueOf(String.valueOf(value).toUpperCase(java.util.Locale.ROOT));
        server().setDifficulty(d, true);
        return true;
    }

    @Override public boolean worldStorm(String world) { return level(world).isRaining(); }

    @Override public boolean setWorldStorm(String world, boolean value) {
        level(world).getWeatherData().setRaining(value);
        return true;
    }

    @Override public boolean worldThundering(String world) { return level(world).isThundering(); }

    @Override public boolean setWorldThundering(String world, boolean value) {
        level(world).getWeatherData().setThundering(value);
        return true;
    }

    @Override public Map<String, Object> worldSpawnLocation(String world) {
        var lvl = level(world);
        var rd = lvl.getRespawnData();
        var pos = rd.pos();
        var m = new LinkedHashMap<String, Object>();
        m.put("x", pos.getX() + 0.5); m.put("y", (double) pos.getY()); m.put("z", pos.getZ() + 0.5);
        m.put("yaw", 0.0); m.put("pitch", 0.0);
        m.put("world", levelName(lvl));
        return m;
    }

    @Override public Map<String, Object> worldSnapshot(String world) {
        var lvl = level(world);
        var m = new LinkedHashMap<String, Object>();
        m.put("name", levelName(lvl));
        m.put("time", lvl.getOverworldClockTime());
        m.put("fullTime", lvl.getGameTime());
        m.put("storm", lvl.isRaining());
        m.put("thundering", lvl.isThundering());
        m.put("difficulty", worldDifficulty(world));
        m.put("spawnLocation", worldSpawnLocation(world));
        m.put("seed", lvl.getSeed());
        m.put("environment", worldEnvironment(world));
        m.put("worldType", null); // 26.x 没有 Bukkit WorldType 对应物
        var rules = new LinkedHashMap<String, Object>();
        var gr = lvl.getGameRules();
        // Paper 的快照把规则值统一成字符串（`WorldSnapshot.gameRule()` 的返回类型是 string）
        for (var r : gr.availableRules().toList()) rules.put(camel(r.id()), String.valueOf(gr.get(r)));
        m.put("gameRules", rules);
        m.put("border", worldBorder(world));
        return m;
    }

    // ── recipe ───────────────────────────────────────────────────

    @Override public List<String> recipesForItem(String itemType) {
        var id = Identifier.tryParse(normalizeKey(itemType));
        if (id == null) throw new IllegalArgumentException("Invalid item: " + itemType);
        var item = BuiltInRegistries.ITEM.getValue(id);
        if (item == null) throw new IllegalArgumentException("Unknown item: " + itemType);
        var out = new ArrayList<String>();
        for (var holder : server().getRecipeManager().getRecipes()) {
            if (matchesResult(holder.value(), item)) out.add(holder.id().identifier().toString());
        }
        return out;
    }

    /** 26.1 移除了 `Recipe#getResultItem`：结果在 `display()` 的 `SlotDisplay` 里（item 访问器按版本分叉）。 */
    private static boolean matchesResult(net.minecraft.world.item.crafting.Recipe<?> recipe,
                                         net.minecraft.world.item.Item item) {
        for (var display : recipe.display()) {
            if (RecipeHooks.resultMatches(display.result(), item)) return true;
        }
        return false;
    }

    // ── advancement ──────────────────────────────────────────────

    @Override public boolean advancementGrant(UUID uuid, String key) {
        var pl = requirePlayer(uuid);
        var holder = advancement(key);
        if (holder == null) return false;
        var progress = pl.getAdvancements().getOrStartProgress(holder);
        for (var c : copyCriteria(progress.getRemainingCriteria())) {
            pl.getAdvancements().award(holder, c);
        }
        return true;
    }

    @Override public boolean advancementRevoke(UUID uuid, String key) {
        var pl = requirePlayer(uuid);
        var holder = advancement(key);
        if (holder == null) return false;
        var progress = pl.getAdvancements().getOrStartProgress(holder);
        for (var c : copyCriteria(progress.getCompletedCriteria())) {
            pl.getAdvancements().revoke(holder, c);
        }
        return true;
    }

    @Override public boolean advancementAwardCriteria(UUID uuid, String key, String criteria) {
        var pl = requirePlayer(uuid);
        var holder = advancement(key);
        return holder != null && pl.getAdvancements().award(holder, criteria);
    }

    @Override public boolean advancementRevokeCriteria(UUID uuid, String key, String criteria) {
        var pl = requirePlayer(uuid);
        var holder = advancement(key);
        return holder != null && pl.getAdvancements().revoke(holder, criteria);
    }

    @Override public Map<String, Object> advancementProgress(UUID uuid, String key) {
        var pl = requirePlayer(uuid);
        var holder = advancement(key);
        if (holder == null) return null;
        var progress = pl.getAdvancements().getOrStartProgress(holder);
        if (!progress.hasProgress()) return null;
        var m = new LinkedHashMap<String, Object>();
        m.put("awardedCriteria", copyCriteria(progress.getCompletedCriteria()));
        m.put("remainingCriteria", copyCriteria(progress.getRemainingCriteria()));
        return m;
    }

    private static List<String> copyCriteria(Iterable<String> criteria) {
        var out = new ArrayList<String>();
        for (var c : criteria) out.add(c);
        return out;
    }

    private net.minecraft.advancements.AdvancementHolder advancement(String key) {
        var id = Identifier.tryParse(normalizeKey(key));
        if (id == null) throw new IllegalArgumentException("Invalid advancement key: " + key);
        return server().getAdvancements().get(id);
    }

    // ── player 消息/音效/客户端侧 ────────────────────────────────

    @Override public boolean playerIsOp(UUID uuid) {
        var pl = requirePlayer(uuid);
        return server().getPlayerList().isOp(new net.minecraft.server.players.NameAndId(pl.getGameProfile()));
    }

    @Override public boolean playerPlaySound(UUID uuid, String sound, float volume, float pitch) {
        var pl = requirePlayer(uuid);
        var ev = soundEvent(sound);
        // 在玩家自身位置播放（规范：无坐标）
        pl.connection.send(new net.minecraft.network.protocol.game.ClientboundSoundPacket(
            net.minecraft.core.Holder.direct(ev), net.minecraft.sounds.SoundSource.MASTER,
            pl.getX(), pl.getY(), pl.getZ(), volume, pitch, pl.getRandom().nextLong()));
        return true;
    }

    @Override public boolean playerStopSound(UUID uuid, String sound) {
        var pl = requirePlayer(uuid);
        var id = Identifier.tryParse(normalizeKey(sound));
        if (id == null) throw new IllegalArgumentException("Invalid sound: " + sound);
        if (BuiltInRegistries.SOUND_EVENT.getValue(id) == null) {
            throw new IllegalArgumentException("Unknown sound: " + sound);
        }
        pl.connection.send(new net.minecraft.network.protocol.game.ClientboundStopSoundPacket(id, null));
        return true;
    }

    @Override public boolean playerStopAllSounds(UUID uuid) {
        requirePlayer(uuid).connection.send(new net.minecraft.network.protocol.game.ClientboundStopSoundPacket(null, null));
        return true;
    }

    @Override public boolean playerSendTitle(UUID uuid, String title, String subtitle, int fadeIn, int stay, int fadeOut) {
        var pl = requirePlayer(uuid);
        pl.connection.send(new net.minecraft.network.protocol.game.ClientboundSetTitlesAnimationPacket(fadeIn, stay, fadeOut));
        if (title != null) {
            pl.connection.send(new net.minecraft.network.protocol.game.ClientboundSetTitleTextPacket(richText(title)));
        }
        if (subtitle != null) {
            pl.connection.send(new net.minecraft.network.protocol.game.ClientboundSetSubtitleTextPacket(richText(subtitle)));
        }
        return true;
    }

    @Override public boolean playerSendActionBar(UUID uuid, String message) {
        requirePlayer(uuid).connection.send(new net.minecraft.network.protocol.game.ClientboundSetActionBarTextPacket(
            richText(message)));
        return true;
    }

    @Override public boolean playerSendTabHeader(UUID uuid, String header, String footer) {
        var pl = requirePlayer(uuid);
        var h = richText(header);
        var f = richText(footer);
        pl.setTabListHeaderFooter(h, f);
        pl.connection.send(new net.minecraft.network.protocol.game.ClientboundTabListPacket(h, f));
        return true;
    }

    @Override public boolean playerSendBlockChange(UUID uuid, String world, double x, double y, double z,
                                                   String blockType, Map<String, Object> state) {
        var pl = requirePlayer(uuid);
        var lvl = world == null || world.isEmpty() ? (ServerLevel) pl.level() : level(world);
        var id = Identifier.tryParse(normalizeKey(blockType));
        if (id == null) throw new IllegalArgumentException("Invalid block type: " + blockType);
        var block = BuiltInRegistries.BLOCK.getValue(id);
        if (block == null) throw new IllegalArgumentException("Unknown block: " + blockType);
        var pos = new BlockPos((int) x, (int) y, (int) z);
        pl.connection.send(new net.minecraft.network.protocol.game.ClientboundBlockUpdatePacket(
            pos, stateFrom(block, state)));
        // 仅客户端视觉；不改真实世界（lvl 只用于默认世界解析）
        return true;
    }

    @Override public boolean playerSendResourcePack(UUID uuid, String url, String hash, String prompt, boolean force) {
        var pl = requirePlayer(uuid);
        java.util.Optional<Component> opt = prompt == null
            ? java.util.Optional.empty() : java.util.Optional.of(Component.literal(prompt));
        pl.connection.send(new net.minecraft.network.protocol.common.ClientboundResourcePackPushPacket(
            UUID.randomUUID(), url, hash == null ? "" : hash, force, opt));
        return true;
    }

    @Override public boolean playerSetBorder(UUID uuid, double size) {
        // 规范已移除客户端边界（见 world.md），Paper 参考实现也不提供：明确不支持
        throw new UnsupportedOperationException("player.setBorder 已从规范移除（客户端边界）；请用 world.setBorderSize");
    }

    // ── server / block / material 杂项 ───────────────────────────

    @Override public List<String> itemTypes() {
        return BuiltInRegistries.ITEM.keySet().stream().map(Identifier::toString).toList();
    }

    @Override public List<String> materialTypes() {
        var out = new java.util.LinkedHashSet<String>();
        for (var id : BuiltInRegistries.BLOCK.keySet()) out.add(id.toString());
        for (var id : BuiltInRegistries.ITEM.keySet()) out.add(id.toString());
        return new ArrayList<>(out);
    }

    @Override public boolean setMotd(String motd) {
        server().setMotd(motd == null ? "" : motd);
        return true;
    }

    @Override public boolean breakNaturally(String world, int x, int y, int z) {
        return level(world).destroyBlock(new BlockPos(x, y, z), true);
    }

    @Override public boolean materialIsAir(String type) {
        var id = Identifier.tryParse(normalizeKey(type));
        if (id == null) return false;
        return id.getPath().equals("air") || id.getPath().equals("cave_air") || id.getPath().equals("void_air");
    }

    @Override public boolean materialIsSolid(String type) {
        var block = block(type, "material");
        return block.defaultBlockState().canOcclude();
    }

    @Override public int materialMaxDurability(String type) {
        var id = Identifier.tryParse(normalizeKey(type));
        if (id == null) throw new IllegalArgumentException("Invalid material: " + type);
        var item = BuiltInRegistries.ITEM.getValue(id);
        if (item == null) throw new IllegalArgumentException("Unknown item: " + type);
        return new ItemStack(item).getMaxDamage();
    }

    private static net.minecraft.world.level.block.Block block(String type, String what) {
        var id = Identifier.tryParse(normalizeKey(type));
        if (id == null) throw new IllegalArgumentException("Invalid " + what + ": " + type);
        var block = BuiltInRegistries.BLOCK.getValue(id);
        if (block == null) throw new IllegalArgumentException("Unknown " + what + ": " + type);
        return block;
    }

    /** `blockType[state...]` 形态：默认状态 + 逐属性覆写（未知属性忽略）。 */
    private static net.minecraft.world.level.block.state.BlockState stateFrom(
            net.minecraft.world.level.block.Block block, Map<String, Object> state) {
        var st = block.defaultBlockState();
        if (state == null) return st;
        for (var e : state.entrySet()) {
            net.minecraft.world.level.block.state.properties.Property<?> prop = null;
            for (var candidate : st.getProperties()) {
                if (candidate.getName().equals(e.getKey())) { prop = candidate; break; }
            }
            if (prop == null) continue;
            var v = prop.getValue(String.valueOf(e.getValue()));
            if (v.isPresent()) st = applyProp(st, prop, v.get());
        }
        return st;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static net.minecraft.world.level.block.state.BlockState applyProp(
            net.minecraft.world.level.block.state.BlockState st,
            net.minecraft.world.level.block.state.properties.Property prop, Comparable value) {
        return st.setValue(prop, value);
    }

    private static net.minecraft.sounds.SoundEvent soundEvent(String sound) {
        var id = Identifier.tryParse(normalizeKey(sound));
        if (id == null) throw new IllegalArgumentException("Invalid sound: " + sound);
        var ev = BuiltInRegistries.SOUND_EVENT.getValue(id);
        if (ev == null) throw new IllegalArgumentException("Unknown sound: " + sound);
        return ev;
    }

    /**
     * 旧式 `§`（也接受 `&`）颜色/格式解析，与 Paper 的 `sendMessage(String)` 语义对齐。
     * 含 `<…>` 的 MiniMessage 走 {@link #richText(String)}（Adventure 随模组打包）。
     */
    private static Component legacyText(String text) {
        if (text == null || text.isEmpty()) return Component.empty();
        var out = Component.empty();
        var style = net.minecraft.network.chat.Style.EMPTY;
        var sb = new StringBuilder();
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if ((ch == '\u00A7' || ch == '&') && i + 1 < text.length()) {
                var fmt = ChatFormatting.getByCode(Character.toLowerCase(text.charAt(i + 1)));
                if (fmt != null) {
                    if (sb.length() > 0) {
                        out.append(Component.literal(sb.toString()).setStyle(style));
                        sb.setLength(0);
                    }
                    style = fmt == ChatFormatting.RESET
                        ? net.minecraft.network.chat.Style.EMPTY : style.applyLegacyFormat(fmt);
                    i++;
                    continue;
                }
            }
            sb.append(ch);
        }
        if (sb.length() > 0) out.append(Component.literal(sb.toString()).setStyle(style));
        return out;
    }

    /**
     * 富文本：含 `<…>` 时按 **MiniMessage**（Adventure，随模组打包）解析，再序列化成 MC 组件；
     * 否则按旧式 `§`/`&` 解析（与 Paper 的 `sendMessage(String)` 对齐）。解析失败回退旧式。
     */
    private static Component richText(String text) {
        if (text == null || text.isEmpty()) return Component.empty();
        if (text.indexOf('<') < 0) return legacyText(text);
        try {
            var adv = net.kyori.adventure.text.minimessage.MiniMessage.miniMessage().deserialize(text);
            var json = net.kyori.adventure.text.serializer.gson.GsonComponentSerializer.gson().serialize(adv);
            var element = com.google.gson.JsonParser.parseString(json);
            return net.minecraft.network.chat.ComponentSerialization.CODEC
                .parse(com.mojang.serialization.JsonOps.INSTANCE, element)
                .result().orElseGet(() -> {
                    Logging.logger().warning("[Yeow] MiniMessage → MC 组件转换失败，回退 § 解析");
                    return legacyText(text);
                });
        } catch (Throwable t) {
            Logging.logger().warning("[Yeow] MiniMessage 解析失败，回退 § 解析: " + t);
            return legacyText(text);
        }
    }
    // ── bossbar ──────────────────────────────────────────────────

    record BossEntry(net.minecraft.server.level.ServerBossEvent bar, String plugin) {}

    private final Map<String, BossEntry> bossbars = new java.util.concurrent.ConcurrentHashMap<>();
    private volatile yeow.InstanceRegistry instances;

    /** 由入口注入：JS 句柄 GC 回收时释放平台资源（bossbar / GUI）。 */
    public void setInstanceRegistry(yeow.InstanceRegistry registry) { this.instances = registry; }

    @Override public String bossbarCreate(String id, String title, String color, String style,
                                          double progress, boolean visible, String plugin) {
        if (id == null || id.isEmpty()) throw new IllegalArgumentException("BossBar id required");
        var c = color == null || color.isEmpty() ? "PURPLE" : color.toUpperCase(java.util.Locale.ROOT);
        var s = style == null || style.isEmpty() ? "SOLID" : style.toUpperCase(java.util.Locale.ROOT);
        var bar = new net.minecraft.server.level.ServerBossEvent(
            UUID.randomUUID(),
            Component.literal(title == null ? "" : title),
            net.minecraft.world.BossEvent.BossBarColor.valueOf(c),
            overlay(s));
        bar.setProgress((float) Math.max(0.0, Math.min(1.0, progress)));
        bar.setVisible(visible);
        bossbars.put(id, new BossEntry(bar, plugin));
        var reg = instances;
        if (reg != null) reg.register(id, () -> bossbarDestroy(id));
        return id;
    }

    @Override public boolean bossbarDestroy(String id) {
        var e = bossbars.remove(id);
        if (e == null) return false;
        e.bar().removeAllPlayers();
        return true;
    }

    @Override public boolean bossbarSetTitle(String id, String title) {
        bar(id).setName(Component.literal(title == null ? "" : title));
        return true;
    }

    @Override public boolean bossbarSetProgress(String id, double progress) {
        bar(id).setProgress((float) Math.max(0.0, Math.min(1.0, progress)));
        return true;
    }

    @Override public boolean bossbarSetColor(String id, String color) {
        bar(id).setColor(net.minecraft.world.BossEvent.BossBarColor.valueOf(
            String.valueOf(color).toUpperCase(java.util.Locale.ROOT)));
        return true;
    }

    @Override public boolean bossbarSetStyle(String id, String style) {
        bar(id).setOverlay(overlay(String.valueOf(style).toUpperCase(java.util.Locale.ROOT)));
        return true;
    }

    @Override public boolean bossbarSetVisible(String id, boolean visible) {
        bar(id).setVisible(visible);
        return true;
    }

    @Override public boolean bossbarAddPlayer(String id, UUID player) {
        bar(id).addPlayer(requirePlayer(player));
        return true;
    }

    @Override public boolean bossbarRemovePlayer(String id, UUID player) {
        var pl = server().getPlayerList().getPlayer(player);
        if (pl != null) bar(id).removePlayer(pl);
        return true;
    }

    @Override public boolean bossbarRemoveAll(String id) {
        bar(id).removeAllPlayers();
        return true;
    }

    @Override public boolean bossbarSetFlag(String id, String flag, boolean value) {
        var bar = bar(id);
        switch (String.valueOf(flag).toUpperCase(java.util.Locale.ROOT)) {
            case "DARKEN_SKY" -> bar.setDarkenScreen(value);
            case "PLAY_BOSS_MUSIC" -> bar.setPlayBossMusic(value);
            case "CREATE_FOG" -> bar.setCreateWorldFog(value);
            default -> throw new IllegalArgumentException("Unknown bossbar flag: " + flag);
        }
        return true;
    }

    @Override public void bossbarDestroyAllOf(String plugin) {
        for (var id : new ArrayList<>(bossbars.keySet())) {
            var e = bossbars.get(id);
            if (e != null && plugin.equals(e.plugin())) bossbarDestroy(id);
        }
    }

    private net.minecraft.server.level.ServerBossEvent bar(String id) {
        var e = bossbars.get(id);
        if (e == null) throw new IllegalArgumentException("BossBar not found: " + id);
        return e.bar();
    }

    /** SOLID → PROGRESS；SEGMENTED_N → NOTCHED_N。 */
    private static net.minecraft.world.BossEvent.BossBarOverlay overlay(String style) {
        return switch (style) {
            case "SOLID", "PROGRESS" -> net.minecraft.world.BossEvent.BossBarOverlay.PROGRESS;
            case "SEGMENTED_6", "NOTCHED_6" -> net.minecraft.world.BossEvent.BossBarOverlay.NOTCHED_6;
            case "SEGMENTED_10", "NOTCHED_10" -> net.minecraft.world.BossEvent.BossBarOverlay.NOTCHED_10;
            case "SEGMENTED_12", "NOTCHED_12" -> net.minecraft.world.BossEvent.BossBarOverlay.NOTCHED_12;
            case "SEGMENTED_20", "NOTCHED_20" -> net.minecraft.world.BossEvent.BossBarOverlay.NOTCHED_20;
            default -> throw new IllegalArgumentException("Unknown bossbar style: " + style);
        };
    }

    // ── inventory ─────────────────────────────────────────────────

    /** 自定义 Inventory 实例（原 GUI）。 */
    record CustomInventory(String id, String plugin, SimpleContainer container, String title, int rows,
                           java.util.Set<UUID> viewers) {}

    private final Map<String, CustomInventory> customs = new java.util.concurrent.ConcurrentHashMap<>();
    private volatile EventSink eventSink;

    /** 由入口在 runtime 装配完成后注入（点击事件需要事件桥）。 */
    public void setEventSink(EventSink sink) { this.eventSink = sink; }

    /** 自定义菜单：槽位点击在这里拦截，可回写 cancelled 阻止默认行为。 */
    static final class YeowMenu extends AbstractContainerMenu {
        interface ClickHandler {
            boolean onClick(YeowMenu menu, ServerPlayer player, int slot, int button, ContainerInput type);
        }

        final String inventoryId;
        final String title;
        private final ClickHandler handler;

        YeowMenu(int containerId, Inventory playerInv, Container container, String inventoryId, String title,
                 int rows, ClickHandler handler) {
            super(menuType(rows), containerId);
            this.inventoryId = inventoryId;
            this.title = title;
            this.handler = handler;
            for (int r = 0; r < rows; r++)
                for (int c = 0; c < 9; c++)
                    addSlot(new Slot(container, r * 9 + c, 8 + c * 18, 18 + r * 18));
            for (int r = 0; r < 3; r++)
                for (int c = 0; c < 9; c++)
                    addSlot(new Slot(playerInv, c + r * 9 + 9, 8 + c * 18, 84 + r * 18));
            for (int c = 0; c < 9; c++)
                addSlot(new Slot(playerInv, c, 8 + c * 18, 142));
        }

        @Override public void clicked(int slotId, int button, ContainerInput type, net.minecraft.world.entity.player.Player player) {
            if (handler != null && player instanceof ServerPlayer sp
                && !handler.onClick(this, sp, slotId, button, type)) return;
            super.clicked(slotId, button, type, player);
        }

        @Override public ItemStack quickMoveStack(net.minecraft.world.entity.player.Player player, int index) {
            return ItemStack.EMPTY;
        }

        @Override public boolean stillValid(net.minecraft.world.entity.player.Player player) { return true; }

        private static MenuType<?> menuType(int rows) {
            return switch (rows) {
                case 1 -> MenuType.GENERIC_9x1;
                case 2 -> MenuType.GENERIC_9x2;
                case 3 -> MenuType.GENERIC_9x3;
                case 4 -> MenuType.GENERIC_9x4;
                case 5 -> MenuType.GENERIC_9x5;
                default -> MenuType.GENERIC_9x6;
            };
        }
    }

    private Container container(InvTarget t) {
        if (t.isPlayer()) return requirePlayer(UUID.fromString(t.uuid())).getInventory();
        if (t.isBlock()) {
            var be = level(t.world()).getBlockEntity(new BlockPos(t.x(), t.y(), t.z()));
            if (be instanceof Container c) return c;
            throw new IllegalArgumentException("Block at " + t.x() + "," + t.y() + "," + t.z() + " is not a container");
        }
        var inv = customs.get(t.id());
        if (inv == null) throw new IllegalArgumentException("Inventory not found: " + t.id());
        return inv.container();
    }

    @Override public Map<String, Object> invGetItem(InvTarget target, int slot) {
        var c = container(target);
        if (slot < 0 || slot >= c.getContainerSize()) return null;
        return itemMap(c.getItem(slot));
    }

    @Override public boolean invSetItem(InvTarget target, int slot, ItemSpec item) {
        var c = container(target);
        c.setItem(slot, item == null ? ItemStack.EMPTY : buildItem(item.type(), item.amount(), item.meta()));
        c.setChanged();
        return true;
    }

    @Override public boolean invSetItems(InvTarget target, List<Integer> slots, ItemSpec item) {
        var c = container(target);
        var stack = item == null ? ItemStack.EMPTY : buildItem(item.type(), item.amount(), item.meta());
        for (var s : slots) {
            if (s == null || s < 0 || s >= c.getContainerSize()) continue;
            c.setItem(s, stack.copy());
        }
        c.setChanged();
        return true;
    }

    @Override public boolean invFill(InvTarget target, ItemSpec item) {
        var c = container(target);
        var stack = item == null ? ItemStack.EMPTY : buildItem(item.type(), item.amount(), item.meta());
        for (int i = 0; i < c.getContainerSize(); i++) c.setItem(i, stack.copy());
        c.setChanged();
        return true;
    }

    @Override public int invAddItem(InvTarget target, ItemSpec item) {
        var c = container(target);
        var stack = item == null ? ItemStack.EMPTY : buildItem(item.type(), item.amount(), item.meta());
        if (stack.isEmpty()) return 0;
        int left = addToContainer(c, stack);
        if (left > 0 && target.isPlayer()) {
            // 玩家物品栏溢出：掉在地上（规范：仍返回 0）
            var pl = requirePlayer(UUID.fromString(target.uuid()));
            var lvl = (ServerLevel) pl.level();
            // 26.3 改了 Player#drop 的签名：直接生成物品实体（跨版本一致）
            var dropped = new net.minecraft.world.entity.item.ItemEntity(lvl,
                pl.getX(), pl.getY() + 0.5, pl.getZ(), stack.copyWithCount(left));
            dropped.setPickUpDelay(40);
            lvl.addFreshEntity(dropped);
            return 0;
        }
        c.setChanged();
        return left;
    }

    @Override public int invRemoveItem(InvTarget target, ItemSpec item) {
        var c = container(target);
        var probe = item == null ? ItemStack.EMPTY : buildItem(item.type(), item.amount(), item.meta());
        if (probe.isEmpty()) return 0;
        int want = Math.max(1, probe.getCount());
        for (int i = 0; i < c.getContainerSize() && want > 0; i++) {
            var cur = c.getItem(i);
            if (cur.isEmpty() || !ItemStack.isSameItemSameComponents(cur, probe)) continue;
            int take = Math.min(want, cur.getCount());
            cur.shrink(take);
            want -= take;
            if (cur.isEmpty()) c.setItem(i, ItemStack.EMPTY);
        }
        c.setChanged();
        return want;
    }

    @Override public boolean invClear(InvTarget target, Integer slot) {
        var c = container(target);
        if (slot != null) {
            if (slot >= 0 && slot < c.getContainerSize()) c.setItem(slot, ItemStack.EMPTY);
        } else {
            for (int i = 0; i < c.getContainerSize(); i++) c.setItem(i, ItemStack.EMPTY);
        }
        c.setChanged();
        return true;
    }

    @Override public int invSize(InvTarget target) { return container(target).getContainerSize(); }

    @Override public String invType(InvTarget target) {
        if (target.isPlayer()) return "PLAYER";
        if (target.isCustom()) return "CUSTOM";
        var be = level(target.world()).getBlockEntity(new BlockPos(target.x(), target.y(), target.z()));
        if (be == null) throw new IllegalArgumentException("Block entity not found");
        return BuiltInRegistries.BLOCK_ENTITY_TYPE.getKey(be.getType()).getPath().toUpperCase(java.util.Locale.ROOT);
    }

    @Override public List<Map<String, Object>> invContents(InvTarget target) {
        var c = container(target);
        var out = new ArrayList<Map<String, Object>>(c.getContainerSize());
        for (int i = 0; i < c.getContainerSize(); i++) out.add(itemMap(c.getItem(i)));
        return out;
    }

    @Override public boolean invSetContents(InvTarget target, List<ItemSpec> items) {
        var c = container(target);
        int n = Math.min(items.size(), c.getContainerSize());
        for (int i = 0; i < n; i++) {
            var spec = items.get(i);
            c.setItem(i, spec == null ? ItemStack.EMPTY : buildItem(spec.type(), spec.amount(), spec.meta()));
        }
        c.setChanged();
        return true;
    }

    @Override public String invCreate(String id, int size, String title, String plugin) {
        if (id == null || id.isEmpty()) throw new IllegalArgumentException("Inventory id required");
        if (size <= 0 || size % 9 != 0 || size > 54) throw new IllegalArgumentException("Invalid inventory size: " + size);
        var container = new SimpleContainer(size);
        customs.put(id, new CustomInventory(id, plugin, container, title == null ? id : title, size / 9,
            java.util.concurrent.ConcurrentHashMap.newKeySet()));
        return id;
    }

    @Override public boolean invOpen(String id, UUID playerUuid) {
        var inv = customs.get(id);
        if (inv == null) throw new IllegalArgumentException("Inventory not found: " + id);
        var pl = requirePlayer(playerUuid);
        var opened = pl.openMenu(new SimpleMenuProvider(
            (containerId, playerInv, p) -> new YeowMenu(containerId, playerInv, inv.container(), inv.id(), inv.title(),
                inv.rows(), this::onMenuClick),
            Component.literal(inv.title())));
        if (opened.isEmpty()) return false;
        inv.viewers().add(playerUuid);
        return true;
    }

    @Override public boolean invClose(String id) {
        var inv = customs.get(id);
        if (inv == null) return false;
        for (var uuid : new ArrayList<>(inv.viewers())) {
            var pl = server().getPlayerList().getPlayer(uuid);
            if (pl != null) pl.closeContainer();
        }
        inv.viewers().clear();
        return true;
    }

    @Override public boolean invClosePlayer(String id, UUID playerUuid) {
        var inv = customs.get(id);
        if (inv == null) return false;
        var pl = server().getPlayerList().getPlayer(playerUuid);
        if (pl != null) pl.closeContainer();
        inv.viewers().remove(playerUuid);
        return true;
    }

    @Override public List<String> invViewers(String id) {
        var inv = customs.get(id);
        if (inv == null) return List.of();
        return inv.viewers().stream().map(UUID::toString).toList();
    }

    @Override public boolean invDestroy(String id) {
        var inv = customs.remove(id);
        if (inv == null) return false;
        for (var uuid : new ArrayList<>(inv.viewers())) {
            var pl = server().getPlayerList().getPlayer(uuid);
            if (pl != null) pl.closeContainer();
        }
        inv.viewers().clear();
        return true;
    }

    @Override public void invDestroyAllOf(String plugin) {
        for (var id : new ArrayList<>(customs.keySet())) {
            var inv = customs.get(id);
            if (inv != null && plugin.equals(inv.plugin())) invDestroy(id);
        }
    }

    /** `Container#addItem` 在 26.1 已移除：按槽位合并/填充，返回剩余数量。 */
    private static int addToContainer(Container c, ItemStack stack) {
        for (int i = 0; i < c.getContainerSize() && !stack.isEmpty(); i++) {
            var cur = c.getItem(i);
            int max = Math.min(c.getMaxStackSize(), stack.getMaxStackSize());
            if (cur.isEmpty()) {
                int n = Math.min(max, stack.getCount());
                c.setItem(i, stack.copyWithCount(n));
                stack.shrink(n);
            } else if (cur.getCount() < max && ItemStack.isSameItemSameComponents(cur, stack)) {
                int n = Math.min(max - cur.getCount(), stack.getCount());
                cur.grow(n);
                stack.shrink(n);
            }
        }
        return stack.getCount();
    }

    private boolean onMenuClick(YeowMenu menu, ServerPlayer player, int slotId, int button, ContainerInput type) {
        var sink = eventSink;
        if (sink == null) return true;
        var d = new LinkedHashMap<String, Object>();
        d.put("player", player.getUUID().toString());
        d.put("slot", slotId);
        d.put("hotbarKey", -1);
        d.put("action", switch (type) {
            case PICKUP -> button == 0 ? "LEFT" : button == 1 ? "RIGHT" : "MIDDLE";
            case QUICK_MOVE -> "SHIFT_LEFT";
            case SWAP -> "NUMBER_KEY";
            case THROW -> "DROP";
            case QUICK_CRAFT -> "DOUBLE_CLICK";
            default -> type.name();
        });
        d.put("inventoryType", "CUSTOM");
        d.put("isLeftClick", type == ContainerInput.PICKUP && button == 0);
        d.put("isRightClick", type == ContainerInput.PICKUP && button == 1);
        d.put("isShiftClick", type == ContainerInput.QUICK_MOVE);
        var clicked = (slotId >= 0 && slotId < menu.slots.size()) ? menu.getSlot(slotId).getItem() : ItemStack.EMPTY;
        d.put("clickedItem", itemMap(clicked));
        d.put("cursorItem", itemMap(menu.getCarried()));
        d.put("inventoryId", menu.inventoryId);
        final boolean[] cancelled = {false};
        sink.dispatch("inventoryClick", d, true, mods -> {
            if (Boolean.TRUE.equals(mods.get("cancelled"))) cancelled[0] = true;
        });
        return !cancelled[0];
    }

    // ── pdc ───────────────────────────────────────────────────────

    private static final String PDC_ROOT = "yeow_pdc";
    private static final Gson PDC_GSON = new GsonBuilder().setPrettyPrinting().create();

    @Override public String pdcGet(PdcTarget target, String key) {
        if (target.isWorld()) {
            var m = loadWorldPdc(worldName(target));
            return m.containsKey(key) ? m.get(key) : null;
        }
        var store = pdcStore(target);
        return store.contains(key) ? store.getStringOr(key, null) : null;
    }

    @Override public boolean pdcSet(PdcTarget target, String key, String value) {
        if (target.isWorld()) {
            var m = loadWorldPdc(worldName(target));
            m.put(key, value == null ? "" : value);
            saveWorldPdc(worldName(target), m);
            return true;
        }
        var store = pdcStore(target);
        store.putString(key, value == null ? "" : value);
        markPdcDirty(target);
        return true;
    }

    @Override public boolean pdcHas(PdcTarget target, String key) {
        if (target.isWorld()) return loadWorldPdc(worldName(target)).containsKey(key);
        return pdcStore(target).contains(key);
    }

    @Override public boolean pdcRemove(PdcTarget target, String key) {
        if (target.isWorld()) {
            var m = loadWorldPdc(worldName(target));
            m.remove(key);
            saveWorldPdc(worldName(target), m);
            return true;
        }
        pdcStore(target).remove(key);
        markPdcDirty(target);
        return true;
    }

    @Override public List<String> pdcKeys(PdcTarget target) {
        if (target.isWorld()) return new ArrayList<>(loadWorldPdc(worldName(target)).keySet());
        return new ArrayList<>(pdcStore(target).keySet());
    }

    @Override public Map<String, String> pdcGetAll(PdcTarget target, String plugin) {
        var prefix = plugin + ":";
        var out = new LinkedHashMap<String, String>();
        if (target.isWorld()) {
            for (var e : loadWorldPdc(worldName(target)).entrySet()) {
                if (e.getKey().startsWith(prefix)) out.put(e.getKey().substring(prefix.length()), e.getValue());
            }
            return out;
        }
        var store = pdcStore(target);
        for (var k : store.keySet()) {
            if (k.startsWith(prefix)) out.put(k.substring(prefix.length()), store.getStringOr(k, ""));
        }
        return out;
    }

    /** 实体/方块实体：`getPersistentData()` 的 `yeow_pdc` 子标签（随 NBT 持久化）。 */
    private static CompoundTag pdcStore(PdcTarget target) {
        CompoundTag holder;
        if (target.isEntity()) {
            holder = requireEntity(UUID.fromString(target.uuid())).getPersistentData();
        } else if (target.isBlock()) {
            var lvl = level(target.world());
            var be = lvl.getBlockEntity(new BlockPos(target.x(), target.y(), target.z()));
            if (be == null) {
                throw new IllegalArgumentException("Block at " + target.x() + "," + target.y() + "," + target.z()
                    + " is not a tile entity (no block entity to hold pdc)");
            }
            holder = be.getPersistentData();
        } else {
            throw new IllegalArgumentException("pdc target requires uuid / world+xyz / world");
        }
        if (!holder.contains(PDC_ROOT)) holder.put(PDC_ROOT, new CompoundTag());
        return holder.getCompoundOrEmpty(PDC_ROOT);
    }

    private static void markPdcDirty(PdcTarget target) {
        if (!target.isBlock()) return;
        var be = level(target.world()).getBlockEntity(new BlockPos(target.x(), target.y(), target.z()));
        if (be != null) be.setChanged();
    }

    private static String worldName(PdcTarget target) {
        return target.world() == null || target.world().isEmpty() ? "world" : target.world();
    }

    private static java.nio.file.Path worldPdcPath(String world) {
        var safe = world.replaceAll("[^a-zA-Z0-9._-]", "_");
        return FMLPaths.GAMEDIR.get().resolve("yeow").resolve("pdc").resolve(safe + ".json");
    }

    private static LinkedHashMap<String, String> loadWorldPdc(String world) {
        var p = worldPdcPath(world);
        if (!java.nio.file.Files.isRegularFile(p)) return new LinkedHashMap<>();
        try (var r = java.nio.file.Files.newBufferedReader(p)) {
            var type = new com.google.gson.reflect.TypeToken<LinkedHashMap<String, String>>() { }.getType();
            LinkedHashMap<String, String> m = PDC_GSON.fromJson(r, type);
            return m != null ? m : new LinkedHashMap<>();
        } catch (Exception e) {
            throw new IllegalStateException("Failed to read pdc file: " + p, e);
        }
    }

    private static void saveWorldPdc(String world, Map<String, String> map) {
        var p = worldPdcPath(world);
        try {
            java.nio.file.Files.createDirectories(p.getParent());
            var tmp = p.resolveSibling(p.getFileName() + ".tmp");
            try (var w = java.nio.file.Files.newBufferedWriter(tmp)) { PDC_GSON.toJson(map, w); }
            java.nio.file.Files.move(tmp, p, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to write pdc file: " + p, e);
        }
    }

    // ── scoreboard ────────────────────────────────────────────────

    private final Map<String, Scoreboard> boards = new java.util.concurrent.ConcurrentHashMap<>();

    private Scoreboard board(String id) {
        if (id == null || id.isEmpty()) return server().getScoreboard();
        var b = boards.get(id);
        if (b == null) throw new IllegalArgumentException("Scoreboard not found: " + id);
        return b;
    }

    @Override public String createBoard(String id) {
        if (id == null || id.isEmpty()) throw new IllegalArgumentException("Scoreboard id required");
        boards.put(id, new Scoreboard());
        return id;
    }

    @Override public boolean deleteBoard(String id) {
        boards.remove(id);
        return true;
    }

    @Override public Map<String, Object> createObjective(String board, String name, String criteria, String displayName) {
        var b = board(board);
        var crit = ObjectiveCriteria.byName(criteria == null || criteria.isEmpty() ? "dummy" : criteria).orElse(null);
        if (crit == null) throw new IllegalArgumentException("Unknown criteria: " + criteria);
        var obj = b.addObjective(name, crit, Component.literal(displayName == null || displayName.isEmpty() ? name : displayName),
            ObjectiveCriteria.RenderType.INTEGER, false, null);
        return objectiveMap(b, obj);
    }

    @Override public boolean deleteObjective(String board, String name) {
        var b = board(board);
        var obj = b.getObjective(name);
        if (obj == null) return false;
        for (var slot : DisplaySlot.values()) {
            if (b.getDisplayObjective(slot) == obj) b.setDisplayObjective(slot, null);
        }
        b.removeObjective(obj);
        return true;
    }

    @Override public List<Map<String, Object>> getObjectives(String board) {
        var b = board(board);
        return b.getObjectives().stream().map(o -> objectiveMap(b, o)).toList();
    }

    @Override public boolean setObjectiveDisplay(String board, String name, String slot) {
        var b = board(board);
        var obj = b.getObjective(name);
        if (obj == null) return false;
        if (slot == null || slot.isEmpty()) {
            for (var s : DisplaySlot.values()) if (b.getDisplayObjective(s) == obj) b.setDisplayObjective(s, null);
            return true;
        }
        b.setDisplayObjective(DisplaySlot.valueOf(slot.toUpperCase(java.util.Locale.ROOT)), obj);
        return true;
    }

    @Override public Integer getScore(String board, String objective, String entry) {
        var b = board(board);
        var obj = requireObjective(b, objective);
        var info = b.getPlayerScoreInfo(ScoreHolder.forNameOnly(entry), obj);
        return info != null ? info.value() : null;
    }

    @Override public boolean setScore(String board, String objective, String entry, int value) {
        var b = board(board);
        b.getOrCreatePlayerScore(ScoreHolder.forNameOnly(entry), requireObjective(b, objective)).set(value);
        return true;
    }

    @Override public boolean resetScore(String board, String objective, String entry) {
        var b = board(board);
        b.resetSinglePlayerScore(ScoreHolder.forNameOnly(entry), requireObjective(b, objective));
        return true;
    }

    @Override public Map<String, Object> createTeam(String board, String name) {
        var b = board(board);
        b.addPlayerTeam(name);
        return Map.of("name", name);
    }

    @Override public boolean deleteTeam(String board, String name) {
        var b = board(board);
        var team = b.getPlayerTeam(name);
        if (team != null) b.removePlayerTeam(team);
        return true;
    }

    @Override public Map<String, Object> getTeam(String board, String name) {
        var team = board(board).getPlayerTeam(name);
        return team != null ? teamMap(team) : null;
    }

    @Override public List<Map<String, Object>> getTeams(String board) {
        return board(board).getPlayerTeams().stream().map(V26McOps::teamMap).toList();
    }

    @Override public boolean setTeamDisplayName(String board, String name, String displayName) {
        requireTeam(board, name).setDisplayName(Component.literal(displayName == null ? "" : displayName));
        return true;
    }

    @Override public boolean setTeamPrefix(String board, String name, String prefix) {
        requireTeam(board, name).setPlayerPrefix(Component.literal(prefix == null ? "" : prefix));
        return true;
    }

    @Override public boolean setTeamSuffix(String board, String name, String suffix) {
        requireTeam(board, name).setPlayerSuffix(Component.literal(suffix == null ? "" : suffix));
        return true;
    }

    @Override public boolean setTeamColor(String board, String name, String color) {
        ScoreboardHooks.setTeamColor(requireTeam(board, name), color);
        return true;
    }

    @Override public boolean setTeamFriendlyFire(String board, String name, boolean allow) {
        requireTeam(board, name).setAllowFriendlyFire(allow);
        return true;
    }

    @Override public boolean setTeamSeeInvisible(String board, String name, boolean canSee) {
        requireTeam(board, name).setSeeFriendlyInvisibles(canSee);
        return true;
    }

    @Override public boolean setTeamOption(String board, String name, String option, String value) {
        var team = requireTeam(board, name);
        var v = String.valueOf(value).toUpperCase(java.util.Locale.ROOT);
        switch (String.valueOf(option).toUpperCase(java.util.Locale.ROOT)) {
            case "NAME_TAG_VISIBILITY" -> team.setNameTagVisibility(Team.Visibility.valueOf(v));
            case "DEATH_MESSAGE_VISIBILITY" -> team.setDeathMessageVisibility(Team.Visibility.valueOf(v));
            case "COLLISION_RULE" -> team.setCollisionRule(Team.CollisionRule.valueOf(v));
            default -> throw new IllegalArgumentException("Unknown team option: " + option);
        }
        return true;
    }

    @Override public boolean teamAddEntry(String board, String name, String entry) {
        var team = requireTeam(board, name);
        board(board).addPlayerToTeam(entry, team);
        return true;
    }

    @Override public boolean teamRemoveEntry(String board, String name, String entry) {
        var team = requireTeam(board, name);
        board(board).removePlayerFromTeam(entry, team);
        return true;
    }

    @Override public List<String> teamGetEntries(String board, String name) {
        return new ArrayList<>(requireTeam(board, name).getPlayers());
    }

    @Override public boolean setPlayerBoard(UUID uuid, String board) {
        if (board == null || board.isEmpty()) return true; // 主计分板是默认状态
        var pl = requirePlayer(uuid);
        var b = board(board);
        for (var obj : b.getObjectives()) {
            pl.connection.send(new ClientboundSetObjectivePacket(obj, ClientboundSetObjectivePacket.METHOD_ADD));
            for (var entry : b.listPlayerScores(obj)) {
                pl.connection.send(new ClientboundSetScorePacket(entry.owner(), obj.getName(), entry.value(),
                    java.util.Optional.empty(), java.util.Optional.empty()));
            }
        }
        for (var team : b.getPlayerTeams()) {
            pl.connection.send(ClientboundSetPlayerTeamPacket.createAddOrModifyPacket(team, true));
            for (var entry : team.getPlayers()) {
                pl.connection.send(ClientboundSetPlayerTeamPacket.createPlayerPacket(team, entry,
                    ClientboundSetPlayerTeamPacket.Action.ADD));
            }
        }
        for (var slot : DisplaySlot.values()) {
            var obj = b.getDisplayObjective(slot);
            if (obj != null) pl.connection.send(new ClientboundSetDisplayObjectivePacket(slot, obj));
        }
        return true;
    }

    private Objective requireObjective(Scoreboard b, String name) {
        var obj = b.getObjective(name);
        if (obj == null) throw new IllegalArgumentException("Objective not found: " + name);
        return obj;
    }

    private PlayerTeam requireTeam(String board, String name) {
        var team = board(board).getPlayerTeam(name);
        if (team == null) throw new IllegalArgumentException("Team not found: " + name);
        return team;
    }

    private static Map<String, Object> objectiveMap(Scoreboard b, Objective obj) {
        var m = new LinkedHashMap<String, Object>();
        m.put("name", obj.getName());
        m.put("criteria", obj.getCriteria().getName());
        String slot = null;
        for (var s : DisplaySlot.values()) if (b.getDisplayObjective(s) == obj) slot = s.name();
        m.put("displaySlot", slot);
        return m;
    }

    private static Map<String, Object> teamMap(PlayerTeam team) {
        var m = new LinkedHashMap<String, Object>();
        m.put("name", team.getName());
        m.put("displayName", team.getDisplayName().getString());
        m.put("prefix", team.getPlayerPrefix().getString());
        m.put("suffix", team.getPlayerSuffix().getString());
        m.put("color", ScoreboardHooks.teamColor(team));
        m.put("allowFriendlyFire", team.isAllowFriendlyFire());
        m.put("canSeeFriendlyInvisibles", team.canSeeFriendlyInvisibles());
        m.put("entries", new ArrayList<>(team.getPlayers()));
        var options = new LinkedHashMap<String, Object>();
        options.put("nameTagVisibility", team.getNameTagVisibility().name());
        options.put("deathMessageVisibility", team.getDeathMessageVisibility().name());
        options.put("collisionRule", team.getCollisionRule().name());
        m.put("options", options);
        return m;
    }

    // ── world（查询/方块/区块/特效/边界）──────────────────────────

    @Override public String worldBiome(String world, int x, int y, int z) {
        var lvl = level(world);
        var holder = lvl.getBiome(new BlockPos(x, y, z));
        // 26.1 的生物群系是数据包注册表：按 key 输出（未注册时回退 plains）
        return holder.unwrapKey().map(k -> k.identifier().toString()).orElse("minecraft:plains");
    }

    @Override public int blockLight(String world, int x, int y, int z) {
        return level(world).getBrightness(net.minecraft.world.level.LightLayer.BLOCK, new BlockPos(x, y, z));
    }

    @Override public int skyLight(String world, int x, int y, int z) {
        return level(world).getBrightness(net.minecraft.world.level.LightLayer.SKY, new BlockPos(x, y, z));
    }

    @Override public Map<String, Object> chunkAt(String world, int x, int z) {
        var lvl = level(world);
        var chunk = lvl.getChunk(x >> 4, z >> 4);
        return Map.of("x", x >> 4, "z", z >> 4, "world", levelName(lvl));
    }

    @Override public boolean chunkLoaded(String world, int x, int z) {
        return level(world).hasChunk(x >> 4, z >> 4);
    }

    @Override public boolean chunkGenerated(String world, int x, int z) {
        var lvl = level(world);
        // requireChunk=false：未生成返回 null（不触发加载）
        return lvl.getChunkSource().getChunk(x >> 4, z >> 4, net.minecraft.world.level.chunk.status.ChunkStatus.FULL, false) != null;
    }

    @Override public boolean loadChunk(String world, int x, int z) {
        return level(world).setChunkForced(x >> 4, z >> 4, true);
    }

    @Override public boolean unloadChunk(String world, int x, int z) {
        return level(world).setChunkForced(x >> 4, z >> 4, false);
    }

    @Override public boolean playSound(String world, String sound, double x, double y, double z, float volume, float pitch) {
        var lvl = level(world);
        var id = Identifier.tryParse(normalizeKey(sound));
        if (id == null) throw new IllegalArgumentException("Invalid sound: " + sound);
        var ev = BuiltInRegistries.SOUND_EVENT.getValue(id);
        if (ev == null) throw new IllegalArgumentException("Unknown sound: " + sound);
        lvl.playSound(null, x, y, z, ev, net.minecraft.sounds.SoundSource.MASTER, volume, pitch);
        return true;
    }

    @Override public boolean spawnParticle(String world, String particle, double x, double y, double z,
                                           int count, double dx, double dy, double dz, double speed) {
        var lvl = level(world);
        var id = Identifier.tryParse(normalizeKey(particle));
        if (id == null) throw new IllegalArgumentException("Invalid particle: " + particle);
        var type = BuiltInRegistries.PARTICLE_TYPE.getValue(id);
        if (!(type instanceof net.minecraft.core.particles.ParticleOptions po)) {
            throw new IllegalArgumentException("Particle requires options (not a simple particle): " + particle);
        }
        lvl.sendParticles(po, x, y, z, count, dx, dy, dz, speed);
        return true;
    }

    @Override public boolean dropItem(String world, double x, double y, double z, ItemSpec item) {
        var lvl = level(world);
        var stack = item == null ? ItemStack.EMPTY : buildItem(item.type(), item.amount(), item.meta());
        if (stack.isEmpty()) throw new IllegalArgumentException("Cannot drop empty item");
        var e = new net.minecraft.world.entity.item.ItemEntity(lvl, x, y, z, stack);
        e.setDeltaMovement((Math.random() - 0.5) * 0.2, 0.2, (Math.random() - 0.5) * 0.2);
        lvl.addFreshEntity(e);
        return true;
    }

    @Override public boolean strikeLightning(String world, double x, double y, double z, boolean effectOnly) {
        var lvl = level(world);
        // 26.2+ 移除了 EntityType.LIGHTNING_BOLT 常量：走实体类型注册表
        var type = BuiltInRegistries.ENTITY_TYPE.getValue(Identifier.tryParse("minecraft:lightning_bolt"));
        if (type == null) throw new IllegalArgumentException("lightning_bolt entity type not found");
        var spawned = type.spawn(lvl, BlockPos.containing(x, y, z), EntitySpawnReason.TRIGGERED);
        if (!(spawned instanceof net.minecraft.world.entity.LightningBolt bolt)) return false;
        if (effectOnly) bolt.setVisualOnly(true);
        return true;
    }

    @Override public boolean setBorderCenter(String world, double x, double z) {
        level(world).getWorldBorder().setCenter(x, z);
        return true;
    }

    @Override public boolean setBorderSize(String world, double size) {
        level(world).getWorldBorder().setSize(size);
        return true;
    }

    @Override public boolean setBorderDamage(String world, Double amount, Double buffer) {
        var b = level(world).getWorldBorder();
        if (amount != null) b.setDamagePerBlock(amount);
        if (buffer != null) b.setSafeZone(buffer);
        return true;
    }

    @Override public boolean setBorderWarning(String world, Integer distance, Integer time) {
        var b = level(world).getWorldBorder();
        if (distance != null) b.setWarningBlocks(distance);
        if (time != null) b.setWarningTime(time);
        return true;
    }

    @Override public boolean setBorderMoving(String world, double from, double to, long seconds) {
        level(world).getWorldBorder().lerpSizeBetween(from, to, Math.max(1, seconds) * 1000L, 0L);
        return true;
    }

    @Override public boolean setWorldSpawn(String world, int x, int y, int z) {
        var lvl = level(world);
        // 26.1 的世界出生点走 RespawnData（LevelData 没有 setSpawnPos）
        lvl.setRespawnData(net.minecraft.world.level.storage.LevelData.RespawnData.of(
            lvl.dimension(), new BlockPos(x, y, z), 0f, 0f));
        return true;
    }

    // ── world spawn ────────────────────────────────────────────────

    @Override public String spawnEntity(String world, String type, double x, double y, double z) {
        var lvl = level(world);
        var t = entityType(type);
        // 26.1：EntityType#spawn(ServerLevel, BlockPos, EntitySpawnReason)（内部 addFreshEntity）
        var e = t.spawn(lvl, BlockPos.containing(x, y, z), EntitySpawnReason.COMMAND);
        if (e == null) throw new IllegalArgumentException("Cannot create entity: " + type);
        e.snapTo(x, y, z, e.getYRot(), e.getXRot());
        return e.getUUID().toString();
    }

    @Override public String spawnItem(String world, String type, int amount, double x, double y, double z) {
        var lvl = level(world);
        var stack = buildItem(type, amount, null);
        if (stack.isEmpty()) throw new IllegalArgumentException("Unknown item type: " + type);
        var item = new net.minecraft.world.entity.item.ItemEntity(lvl, x, y, z, stack);
        lvl.addFreshEntity(item);
        return item.getUUID().toString();
    }

    @Override public List<String> worldEntities(String world) {
        var lvl = level(world);
        var out = new ArrayList<String>();
        for (var e : lvl.getAllEntities()) out.add(e.getUUID().toString());
        return out;
    }

    @Override public List<String> worldPlayers(String world) {
        return level(world).players().stream().map(p -> p.getUUID().toString()).toList();
    }

    @Override public List<String> worldNearbyEntities(String world, double x, double y, double z, double radius) {
        var lvl = level(world);
        var box = new net.minecraft.world.phys.AABB(x - radius, y - radius, z - radius, x + radius, y + radius, z + radius);
        var out = new ArrayList<String>();
        for (var e : lvl.getEntitiesOfClass(net.minecraft.world.entity.Entity.class, box)) {
            if (e.distanceToSqr(x, y, z) <= radius * radius) out.add(e.getUUID().toString());
        }
        return out;
    }

    @Override public boolean createExplosion(String world, double x, double y, double z, float power,
                                             boolean setFire, boolean breakBlocks) {
        var lvl = level(world);
        lvl.explode(null, x, y, z, power, setFire,
            breakBlocks ? Level.ExplosionInteraction.BLOCK : Level.ExplosionInteraction.NONE);
        return true;
    }

    // ── entity ─────────────────────────────────────────────────────

    @Override public Map<String, Object> entityGet(UUID uuid) {
        return findEntity(uuid) != null ? Map.of("uuid", uuid.toString()) : null;
    }

    @Override public Map<String, Object> entitySnapshot(UUID uuid) {
        var e = requireEntity(uuid);
        var m = new LinkedHashMap<String, Object>();
        m.put("uuid", e.getUUID().toString());
        putEntityFields(m, e);
        return m;
    }

    @Override public String entityType(UUID uuid) {
        return BuiltInRegistries.ENTITY_TYPE.getKey(requireEntity(uuid).getType()).toString();
    }

    @Override public String entityName(UUID uuid) { return requireEntity(uuid).getName().getString(); }

    @Override public String entityCustomName(UUID uuid) {
        var cn = requireEntity(uuid).getCustomName();
        return cn != null ? cn.getString() : "";
    }

    @Override public boolean setEntityCustomName(UUID uuid, String value) {
        requireEntity(uuid).setCustomName(value == null ? null : Component.literal(value));
        return true;
    }

    @Override public boolean setEntityCustomNameVisible(UUID uuid, boolean value) {
        requireEntity(uuid).setCustomNameVisible(value);
        return true;
    }

    @Override public String entityWorld(UUID uuid) { return levelName(requireEntity(uuid).level()); }

    @Override public boolean teleportEntity(UUID uuid, String world, double x, double y, double z, double yaw, double pitch) {
        var e = requireEntity(uuid);
        var lvl = world == null || world.isEmpty() ? (ServerLevel) e.level() : level(world);
        e.teleportTo(lvl, x, y, z, java.util.Set.of(), (float) yaw, (float) pitch, true);
        return true;
    }

    @Override public boolean entityGlowing(UUID uuid) { return requireEntity(uuid).isCurrentlyGlowing(); }

    @Override public boolean setEntityGlowing(UUID uuid, boolean value) {
        requireEntity(uuid).setGlowingTag(value);
        return true;
    }

    @Override public boolean entityInvulnerable(UUID uuid) { return requireEntity(uuid).isInvulnerable(); }

    @Override public boolean setEntityInvulnerable(UUID uuid, boolean value) {
        // 26.3 改名了 setter：走 EntityHooks 的版本分叉
        EntityHooks.setInvulnerable(requireEntity(uuid), value);
        return true;
    }

    @Override public boolean entitySilent(UUID uuid) { return requireEntity(uuid).isSilent(); }

    @Override public boolean setEntitySilent(UUID uuid, boolean value) {
        requireEntity(uuid).setSilent(value);
        return true;
    }

    @Override public boolean entityHasGravity(UUID uuid) { return !requireEntity(uuid).isNoGravity(); }

    @Override public boolean setEntityGravity(UUID uuid, boolean value) {
        requireEntity(uuid).setNoGravity(!value);
        return true;
    }

    @Override public List<String> entityPassengers(UUID uuid) {
        return requireEntity(uuid).getPassengers().stream().map(x -> x.getUUID().toString()).toList();
    }

    @Override public String entityVehicle(UUID uuid) {
        var v = requireEntity(uuid).getVehicle();
        return v != null ? v.getUUID().toString() : null;
    }

    @Override public Map<String, Object> entityBoundingBox(UUID uuid) {
        var b = requireEntity(uuid).getBoundingBox();
        var m = new LinkedHashMap<String, Object>();
        m.put("minX", b.minX); m.put("minY", b.minY); m.put("minZ", b.minZ);
        m.put("maxX", b.maxX); m.put("maxY", b.maxY); m.put("maxZ", b.maxZ);
        return m;
    }

    @Override public boolean entityRemove(UUID uuid) {
        requireEntity(uuid).discard();
        return true;
    }

    @Override public boolean entityDead(UUID uuid) { return requireEntity(uuid).isRemoved(); }

    @Override public Double entityHealth(UUID uuid) { return (double) requireLiving(uuid).getHealth(); }

    @Override public boolean setEntityHealth(UUID uuid, double value) {
        requireLiving(uuid).setHealth((float) value);
        return true;
    }

    @Override public Double entityMaxHealth(UUID uuid) { return (double) requireLiving(uuid).getMaxHealth(); }

    @Override public boolean addPotionEffect(UUID uuid, String type, int duration, int amplifier,
                                             boolean ambient, boolean particles, boolean icon) {
        var le = requireLiving(uuid);
        var holder = effectHolder(type);
        le.addEffect(new net.minecraft.world.effect.MobEffectInstance(holder, duration, amplifier, ambient, particles, icon));
        return true;
    }

    @Override public boolean removePotionEffect(UUID uuid, String type) {
        requireLiving(uuid).removeEffect(effectHolder(type));
        return true;
    }

    @Override public boolean clearPotionEffects(UUID uuid) {
        requireLiving(uuid).removeAllEffects();
        return true;
    }

    @Override public List<Map<String, Object>> entityActivePotionEffects(UUID uuid) {
        var out = new ArrayList<Map<String, Object>>();
        for (var inst : requireLiving(uuid).getActiveEffects()) {
            var m = new LinkedHashMap<String, Object>();
            m.put("type", BuiltInRegistries.MOB_EFFECT.getKey(inst.getEffect().value()).toString());
            m.put("duration", inst.getDuration());
            m.put("amplifier", inst.getAmplifier());
            m.put("ambient", inst.isAmbient());
            m.put("particles", inst.isVisible());
            m.put("icon", inst.showIcon());
            out.add(m);
        }
        return out;
    }

    @Override public Map<String, Object> entityVelocity(UUID uuid) {
        var v = requireEntity(uuid).getDeltaMovement();
        return Map.of("x", v.x, "y", v.y, "z", v.z);
    }

    @Override public boolean setEntityVelocity(UUID uuid, double x, double y, double z) {
        var e = requireEntity(uuid);
        e.setDeltaMovement(new net.minecraft.world.phys.Vec3(x, y, z));
        return true;
    }

    @Override public int entityFireTicks(UUID uuid) { return requireEntity(uuid).getRemainingFireTicks(); }

    @Override public boolean setEntityFireTicks(UUID uuid, int value) {
        requireEntity(uuid).setRemainingFireTicks(value);
        return true;
    }

    @Override public int entityTicksLived(UUID uuid) { return requireEntity(uuid).tickCount; }

    @Override public boolean setEntityTicksLived(UUID uuid, int value) {
        requireEntity(uuid).tickCount = value;
        return true;
    }

    @Override public boolean entityOnGround(UUID uuid) { return requireEntity(uuid).onGround(); }

    @Override public boolean damageEntity(UUID uuid, double amount, UUID damager) {
        var e = requireEntity(uuid);
        var lvl = (ServerLevel) e.level();
        DamageSource src;
        if (damager != null) {
            var d = findEntity(damager);
            if (d instanceof ServerPlayer sp) src = lvl.damageSources().playerAttack(sp);
            else if (d instanceof LivingEntity le) src = lvl.damageSources().mobAttack(le);
            else src = lvl.damageSources().generic();
        } else {
            src = lvl.damageSources().generic();
        }
        e.hurtServer(lvl, src, (float) amount);
        return true;
    }

    @Override public boolean setEntityTarget(UUID uuid, String targetUuid, String world,
                                             Double x, Double y, Double z, Double speed) {
        var e = requireEntity(uuid);
        if (targetUuid != null && !targetUuid.isEmpty()) {
            var t = findEntity(UUID.fromString(targetUuid));
            if (e instanceof net.minecraft.world.entity.Mob mob && t instanceof LivingEntity le) {
                mob.setTarget(le);
            }
            return true;
        }
        if (x != null && y != null && z != null) {
            var lvl = world == null || world.isEmpty() ? (ServerLevel) e.level() : level(world);
            if (e instanceof net.minecraft.world.entity.PathfinderMob pm) {
                pm.getNavigation().moveTo(x, y, z, speed != null ? speed : 1.0);
            }
        }
        return true;
    }

    // ── 解析辅助 ───────────────────────────────────────────────────

    /** 实体查找：跨维度（`Level#getEntityInAnyDimension`）。 */
    private static net.minecraft.world.entity.Entity findEntity(UUID uuid) {
        // 玩家优先：26.x 的 Level#getEntityInAnyDimension 对 ServerPlayer 不保证可见（玩家由 PlayerList 管理），
        // 回退到玩家列表，避免 pdc/entity.* 对玩家报 "Entity not found"。
        var player = server().getPlayerList().getPlayer(uuid);
        if (player != null) return player;
        for (var lvl : server().getAllLevels()) {
            var e = lvl.getEntityInAnyDimension(uuid);
            if (e != null) return e;
        }
        return null;
    }

    private static net.minecraft.world.entity.Entity requireEntity(UUID uuid) {
        var e = findEntity(uuid);
        if (e == null) throw new IllegalArgumentException("Entity not found: " + uuid);
        return e;
    }

    private static net.minecraft.world.entity.LivingEntity requireLiving(UUID uuid) {
        var e = requireEntity(uuid);
        if (!(e instanceof net.minecraft.world.entity.LivingEntity le)) {
            throw new IllegalArgumentException("Entity is not living: " + uuid);
        }
        return le;
    }

    /** 实体类型解析：`minecraft:zombie` 或旧式 `ZOMBIE`。 */
    private static net.minecraft.world.entity.EntityType<?> entityType(String type) {
        var id = Identifier.tryParse(normalizeKey(type));
        if (id == null) throw new IllegalArgumentException("Invalid entity type: " + type);
        var t = BuiltInRegistries.ENTITY_TYPE.getValue(id);
        if (t == null) throw new IllegalArgumentException("Unknown entity type: " + type);
        return t;
    }

    /** 命名空间键归一：无 `:` 时补 `minecraft:` 并小写（兼容旧式 Bukkit 枚举名）。 */
    private static String normalizeKey(String s) {
        if (s == null || s.isEmpty()) throw new IllegalArgumentException("Empty type");
        return s.contains(":") ? s : "minecraft:" + s.toLowerCase(java.util.Locale.ROOT);
    }

    /** 药水效果解析（规格用小写名，如 speed / poison）。 */
    private static net.minecraft.core.Holder<net.minecraft.world.effect.MobEffect> effectHolder(String type) {
        var id = Identifier.tryParse(normalizeKey(type));
        if (id == null) throw new IllegalArgumentException("Invalid effect type: " + type);
        var h = BuiltInRegistries.MOB_EFFECT.get(id);
        if (h == null || h.isEmpty()) throw new IllegalArgumentException("Unknown effect type: " + type);
        return h.get();
    }

    private static Map<String, Object> loc(net.minecraft.world.entity.Entity e) {
        var m = new LinkedHashMap<String, Object>();
        m.put("x", e.getX()); m.put("y", e.getY()); m.put("z", e.getZ());
        m.put("yaw", (double) e.getYRot()); m.put("pitch", (double) e.getXRot());
        m.put("world", levelName(e.level()));
        return m;
    }

    /** 实体公共字段（与 Paper 的 `TaskValues.putEntityFields` 逐字段一致）。 */
    private static void putEntityFields(Map<String, Object> m, net.minecraft.world.entity.Entity e) {
        m.put("type", BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString());
        m.put("name", e.getName().getString());
        m.put("customName", e.getCustomName() != null ? e.getCustomName().getString() : "");
        m.put("world", levelName(e.level()));
        m.put("location", loc(e));
        m.put("isGlowing", e.isCurrentlyGlowing());
        m.put("isInvulnerable", e.isInvulnerable());
        m.put("isSilent", e.isSilent());
        m.put("hasGravity", !e.isNoGravity());
        m.put("passengers", e.getPassengers().stream().map(x -> x.getUUID().toString()).toList());
        var v = e.getVehicle();
        m.put("vehicle", v != null ? v.getUUID().toString() : null);
        var b = e.getBoundingBox();
        var box = new LinkedHashMap<String, Object>();
        box.put("minX", b.minX); box.put("minY", b.minY); box.put("minZ", b.minZ);
        box.put("maxX", b.maxX); box.put("maxY", b.maxY); box.put("maxZ", b.maxZ);
        m.put("boundingBox", box);
        var vel = e.getDeltaMovement();
        m.put("velocity", Map.of("x", vel.x, "y", vel.y, "z", vel.z));
        m.put("fireTicks", e.getRemainingFireTicks());
        m.put("ticksLived", e.tickCount);
        m.put("isOnGround", e.onGround());
        if (e instanceof net.minecraft.world.entity.LivingEntity le) {
            m.put("health", (double) le.getHealth());
            m.put("maxHealth", (double) le.getMaxHealth());
            m.put("isDead", le.isDeadOrDying());
        }
    }

    /** 物品 → `{type, amount, meta?}`；空手/空气返回 null。 */
    private static Map<String, Object> itemMap(ItemStack stack) {
        if (stack == null || stack.isEmpty() || stack.getItem() == Items.AIR) return null;
        var m = new LinkedHashMap<String, Object>();
        m.put("type", BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
        m.put("amount", stack.getCount());
        var meta = new LinkedHashMap<String, Object>();
        var name = stack.get(DataComponents.CUSTOM_NAME);
        if (name != null) meta.put("displayName", name.getString());
        var lore = stack.get(DataComponents.LORE);
        if (lore != null) meta.put("lore", lore.lines().stream().map(Component::getString).toList());
        var dmg = stack.get(DataComponents.DAMAGE);
        if (dmg != null) meta.put("damage", dmg);
        if (stack.has(DataComponents.UNBREAKABLE)) meta.put("unbreakable", true);
        if (!meta.isEmpty()) m.put("meta", meta);
        return m;
    }

    /** type/amount/meta → ItemStack；type 为空/air → 空气。meta 支持 displayName/lore/damage。 */
    private static ItemStack buildItem(String type, int amount, Map<String, Object> meta) {
        if (type == null || type.isEmpty()) return ItemStack.EMPTY;
        var id = Identifier.tryParse(type);
        if (id == null) throw new IllegalArgumentException("Invalid item id: " + type);
        Item item = BuiltInRegistries.ITEM.getValue(id);
        if (item == null || item == Items.AIR) {
            if (!"minecraft:air".equals(id.toString())) throw new IllegalArgumentException("Unknown item type: " + type);
            return ItemStack.EMPTY;
        }
        var stack = new ItemStack(item, Math.max(1, amount));
        if (meta != null) {
            if (meta.get("displayName") instanceof String s) stack.set(DataComponents.CUSTOM_NAME, Component.literal(s));
            if (meta.get("lore") instanceof List<?> lore) {
                var lines = new ArrayList<Component>(lore.size());
                for (var l : lore) lines.add(Component.literal(String.valueOf(l)));
                stack.set(DataComponents.LORE, new ItemLore(lines));
            }
            if (meta.get("damage") instanceof Number n) stack.set(DataComponents.DAMAGE, n.intValue());
        }
        return stack;
    }

    /** 26.x 把部分 Bukkit 规则名改了（doDaylightCycle → advanceTime 等）：保留旧名别名。 */
    private static final Map<String, String> RULE_ALIASES = Map.of(
        "dodaylightcycle", "advanceTime",
        "doweathercycle", "advanceWeather",
        "dotiledrops", "blockDrops",
        "doentitydrops", "entityDrops",
        "domobloot", "entityDrops");

    private static GameRule<?> findRule(ServerLevel lvl, String rule) {
        if (rule == null) return null;
        var wanted = rule.replace("_", "").toLowerCase(java.util.Locale.ROOT);
        wanted = RULE_ALIASES.getOrDefault(wanted, wanted).replace("_", "").toLowerCase(java.util.Locale.ROOT);
        for (var r : lvl.getGameRules().availableRules().toList()) {
            if (r.id().replace("_", "").equalsIgnoreCase(wanted)) return r;
        }
        return null;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static Object coerce(GameRule<?> rule, Object value) {
        var cls = rule.valueClass();
        if (cls == Boolean.class) {
            return value instanceof Boolean b ? b : Boolean.parseBoolean(String.valueOf(value));
        }
        if (cls == Integer.class) {
            return value instanceof Number n ? n.intValue() : Integer.parseInt(String.valueOf(value).trim());
        }
        if (cls == Double.class) {
            return value instanceof Number n ? n.doubleValue() : Double.parseDouble(String.valueOf(value).trim());
        }
        var parsed = ((GameRule) rule).deserialize(String.valueOf(value));
        return parsed.result().orElse(null);
    }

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
















































