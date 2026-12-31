package yeow.task;

import yeow.compat.RegistryCompat;
import com.google.gson.JsonObject;
import org.bukkit.*;
import org.bukkit.entity.*;
import org.bukkit.inventory.ItemStack;
import java.util.*;

public class WorldTasks {
    public static Object get(JsonObject p) { var w = Bukkit.getWorld(p.get("name").getAsString()); return w != null ? Map.of("name", w.getName()) : null; }
    public static Object getAll() { return Bukkit.getWorlds().stream().map(w -> Map.of("name", w.getName())).toList(); }

    /**
     * **只读快照**：一次往返取回该世界的常用状态（合并 N 次 getter 往返）。
     *
     * <p>字段：`name/time/fullTime/storm/thundering/difficulty/spawnLocation/seed/
     * environment/worldType/gameRules/border`。`gameRules` 为驼峰名（与 `world.getGameRules` 一致），
     * `border` 形状与 `world.getBorder` 一致。**不含**玩家/实体列表——那会随运行时与平台变化，
     * 且代价不恒定（需要遍历区块）。
     */
    public static Object snap(JsonObject p) {
        var w = world(p);
        var m = new LinkedHashMap<String, Object>();
        m.put("name", w.getName());
        m.put("time", w.getTime());
        m.put("fullTime", w.getFullTime());
        m.put("storm", w.hasStorm());
        m.put("thundering", w.isThundering());
        m.put("difficulty", w.getDifficulty().name().toLowerCase(Locale.ROOT));
        m.put("spawnLocation", TaskValues.loc(w.getSpawnLocation()));
        m.put("seed", w.getSeed());
        m.put("environment", w.getEnvironment().name());
        try { m.put("worldType", w.getWorldType().name()); } catch (Exception e) { m.put("worldType", null); }
        // 规则：驼峰名 → 字符串值（一次快照读全，避免逐条 getGameRule 往返）
        var rules = new LinkedHashMap<String, Object>();
        for (var f : GameRule.class.getFields()) {
            try {
                @SuppressWarnings({"rawtypes", "unchecked"})
                GameRule rule = (GameRule) f.get(null);
                var v = w.getGameRuleValue(rule);
                rules.put(gameRuleCamel(f.getName()), v != null ? String.valueOf(v) : null);
            } catch (Exception ignored) { /* 版本差异字段：跳过而不影响整份快照 */ }
        }
        m.put("gameRules", rules);
        m.put("border", getBorder(p));
        return m;
    }

    public static Object getTime(JsonObject p) { return world(p).getTime(); }
    public static Object setTime(JsonObject p) { world(p).setTime(p.get("value").getAsLong()); return true; }
    public static Object getStorm(JsonObject p) { return world(p).hasStorm(); }
    public static Object setStorm(JsonObject p) { world(p).setStorm(p.get("value").getAsBoolean()); return true; }
    public static Object getThundering(JsonObject p) { return world(p).isThundering(); }
    public static Object setThundering(JsonObject p) { world(p).setThundering(p.get("value").getAsBoolean()); return true; }
    public static Object getDifficulty(JsonObject p) { return world(p).getDifficulty().name().toLowerCase(); }
    public static Object setDifficulty(JsonObject p) { world(p).setDifficulty(Difficulty.valueOf(p.get("value").getAsString().toUpperCase())); return true; }
    public static Object getSpawnLocation(JsonObject p) { var l = world(p).getSpawnLocation(); return Map.of("x",l.getX(),"y",l.getY(),"z",l.getZ(),"yaw",(double)l.getYaw(),"pitch",(double)l.getPitch()); }
    public static Object setSpawnLocation(JsonObject p) { world(p).setSpawnLocation(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt()); return true; }
    @SuppressWarnings({"unchecked","rawtypes"})
    public static Object getGameRule(JsonObject p) {
        var r = gameRuleOf(p.get("rule").getAsString());
        return r != null ? gameRuleRead(world(p), r) : null;
    }
    @SuppressWarnings({"unchecked","rawtypes"})
    public static Object setGameRule(JsonObject p) {
        var r = gameRuleOf(p.get("rule").getAsString());
        if (r == null) return false;
        gameRuleWrite(world(p), r, p.get("value"));
        return true;
    }
    /** 读：按规则**声明类型**归一化（个别版本的类型化 getter 返回 String，需还原为 JSON 原生类型）。 */
    @SuppressWarnings({"unchecked","rawtypes"})
    private static Object gameRuleRead(World w, GameRule rule) {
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
    @SuppressWarnings({"unchecked","rawtypes"})
    private static void gameRuleWrite(World w, GameRule rule, com.google.gson.JsonElement v) {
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
    public static Object getBiome(JsonObject p) {
        // 版本兼容：1.21.4 起 Biome 是接口、更早是枚举类；直接按接口形态调用 getKey() 会在旧服务器
        // 抛 IncompatibleClassChangeError（实测 Paper 1.18.2–1.21.1）。改用 Keyed 判断 + 反射兜底。
        Object biome = world(p).getBiome(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
        if (biome instanceof org.bukkit.Keyed k) return k.getKey().toString();
        try {
            return String.valueOf(biome.getClass().getMethod("getKey").invoke(biome));
        } catch (ReflectiveOperationException e) {
            return String.valueOf(biome);
        }
    }
    public static Object getHighestBlockY(JsonObject p) { return world(p).getHighestBlockYAt(p.get("x").getAsInt(), p.get("z").getAsInt()); }
    // ── 世界信息（2026-08-13） ──
    public static Object getSeed(JsonObject p) { return world(p).getSeed(); }
    public static Object getEnvironment(JsonObject p) { return world(p).getEnvironment().name(); }
    public static Object getWorldType(JsonObject p) {
        try { return world(p).getWorldType().name(); } catch (Exception e) { return null; }
    }
    public static Object getGameRules(JsonObject p) {
        // Bukkit World.getGameRules() 返回 UPPER_SNAKE（如 DO_DAYLIGHT_CYCLE）；
        // R3 值域规范：出参严格为驼峰（doDaylightCycle）——做转换
        return java.util.Arrays.stream(world(p).getGameRules()).map(WorldTasks::gameRuleCamel).toList();
    }
    /** UPPER_SNAKE → camelCase（如 DO_DAYLIGHT_CYCLE → doDaylightCycle）；已是 camelCase 的名称原样返回。 */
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

    /** 规则名 → GameRule（入参宽松：驼峰 keepInventory / UPPER_SNAKE KEEP_INVENTORY / 任意大小写与下划线均接受）。 */
    @SuppressWarnings({"unchecked","rawtypes"})
    private static final java.util.Map<String, GameRule> GAME_RULE_BY_NORM = new java.util.HashMap<>();
    static {
        for (var f : GameRule.class.getFields()) {
            try { GAME_RULE_BY_NORM.put(f.getName().replace("_", "").toLowerCase(java.util.Locale.ROOT), (GameRule) f.get(null)); } catch (Exception ignored) {}
        }
    }
    /** 历史规则名 → 当前规范化名（26.x 改名；与 NeoForge 的 RULE_ALIASES 同表）。 */
    private static final java.util.Map<String, String> GAME_RULE_ALIASES = java.util.Map.of(
            "dodaylightcycle", "advancetime",
            "doweathercycle", "advanceweather",
            "dotiledrops", "blockdrops",
            "doentitydrops", "entitydrops",
            "domobloot", "entitydrops");

    @SuppressWarnings({"unchecked","rawtypes"})
    private static GameRule gameRuleOf(String name) {
        if (name == null) return null;
        var key = name.replace("_", "").toLowerCase(java.util.Locale.ROOT);
        // 先按当前版本规则名匹配；未命中再按历史别名映射一次（入参宽松：兼容改名前的旧名）。
        var direct = GAME_RULE_BY_NORM.get(key);
        if (direct != null) return direct;
        var mapped = GAME_RULE_ALIASES.get(key);
        return mapped != null ? GAME_RULE_BY_NORM.get(mapped) : null;
    }
    // ── WorldBorder（2026-08-13） ──
    public static Object getBorder(JsonObject p) {
        var b = world(p).getWorldBorder();
        var m = new LinkedHashMap<String, Object>();
        m.put("centerX", b.getCenter().getX());
        m.put("centerZ", b.getCenter().getZ());
        m.put("size", b.getSize());
        m.put("damageAmount", b.getDamageAmount());
        m.put("damageBuffer", b.getDamageBuffer());
        m.put("warningDistance", b.getWarningDistance());
        m.put("warningTime", b.getWarningTime());
        return m;
    }
    public static Object setBorderCenter(JsonObject p) { world(p).getWorldBorder().setCenter(p.get("x").getAsDouble(), p.get("z").getAsDouble()); return true; }
    public static Object setBorderSize(JsonObject p) { world(p).getWorldBorder().setSize(p.get("size").getAsDouble()); return true; }
    public static Object setBorderDamage(JsonObject p) {
        var b = world(p).getWorldBorder();
        if (p.has("amount")) b.setDamageAmount(p.get("amount").getAsDouble());
        if (p.has("buffer")) b.setDamageBuffer(p.get("buffer").getAsDouble());
        return true;
    }
    public static Object setBorderWarning(JsonObject p) {
        var b = world(p).getWorldBorder();
        if (p.has("distance")) b.setWarningDistance(p.get("distance").getAsInt());
        if (p.has("time")) b.setWarningTime(p.get("time").getAsInt());
        return true;
    }
    public static Object setBorderMoving(JsonObject p) {
        var b = world(p).getWorldBorder();
        b.setSize(p.get("from").getAsDouble());
        b.setSize(p.get("to").getAsDouble(), p.get("seconds").getAsLong());
        return true;
    }
    public static Object getChunkAt(JsonObject p) { var c = world(p).getChunkAt(p.get("x").getAsInt(), p.get("z").getAsInt()); return Map.of("x", c.getX(), "z", c.getZ(), "world", c.getWorld().getName()); }
    public static Object isChunkLoaded(JsonObject p) { return world(p).isChunkLoaded(p.get("x").getAsInt(), p.get("z").getAsInt()); }
    public static Object isChunkGenerated(JsonObject p) { return world(p).isChunkGenerated(p.get("x").getAsInt(), p.get("z").getAsInt()); }
    public static Object loadChunk(JsonObject p) { return world(p).loadChunk(p.get("x").getAsInt(), p.get("z").getAsInt(), true); }
    public static Object unloadChunk(JsonObject p) { return world(p).unloadChunk(p.get("x").getAsInt(), p.get("z").getAsInt()); }
    public static Object getBlockLightLevel(JsonObject p) { return world(p).getBlockAt(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt()).getLightFromBlocks(); }
    public static Object getSkyLightLevel(JsonObject p) { return world(p).getBlockAt(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt()).getLightFromSky(); }
    public static Object getBlock(JsonObject p) {
        var b = world(p).getBlockAt(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
        // 从 BlockData.getAsString()（如 "minecraft:stone[waterlogged=true,level=8]"）解析结构化状态；
        // 键值层面保留类型：布尔/数字值输出为对应 JSON 类型（非全部字符串）
        var str = b.getBlockData().getAsString();
        var state = new LinkedHashMap<String, Object>();
        var lb = str.indexOf('[');
        if (lb > 0) {
            for (var pair : str.substring(lb + 1, str.length() - 1).split(",")) {
                var eq = pair.indexOf('=');
                if (eq > 0) state.put(pair.substring(0, eq), stateValue(pair.substring(eq + 1)));
            }
        }
        return Map.of("type", b.getType().getKey().toString(), "x", b.getX(), "y", b.getY(), "z", b.getZ(),
            "state", state, "world", world(p).getName());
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
    public static Object setBlock(JsonObject p) {
        var mat = Material.matchMaterial(p.get("blockType").getAsString());
        if (mat == null) throw new IllegalArgumentException("Unknown block type: " + p.get("blockType").getAsString());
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
        return true;
    }
    public static Object getEntities(JsonObject p) { return world(p).getEntities().stream().map(e -> e.getUniqueId().toString()).toList(); }
    public static Object getPlayers(JsonObject p) { return world(p).getPlayers().stream().map(e -> e.getUniqueId().toString()).toList(); }
    public static Object getNearbyEntities(JsonObject p) { var l = new Location(world(p), p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble()); return world(p).getNearbyEntities(l, p.get("radius").getAsDouble(), p.get("radius").getAsDouble(), p.get("radius").getAsDouble()).stream().map(e -> e.getUniqueId().toString()).toList(); }
    public static Object dropItem(JsonObject p) {
        var l = new Location(world(p), p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble());
        org.bukkit.inventory.ItemStack item;
        if (p.has("item") && p.get("item").isJsonObject()) {
            item = InventoryTasks.buildItem(p.getAsJsonObject("item"));   // 统一物品对象（ItemStack 形状）
        } else {
            item = new ItemStack(Material.matchMaterial(p.get("itemType").getAsString()), p.has("amount") ? p.get("amount").getAsInt() : 1); // 旧式 itemType 兼容
        }
        world(p).dropItem(l, item); return true;
    }
    public static Object strikeLightning(JsonObject p) { world(p).strikeLightning(new Location(world(p), p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble())); return true; }
    public static Object strikeLightningEffect(JsonObject p) { world(p).strikeLightningEffect(new Location(world(p), p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble())); return true; }
    public static Object createExplosion(JsonObject p) { world(p).createExplosion(new Location(world(p), p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble()), p.has("power")?(float)p.get("power").getAsDouble():4.0f, p.has("setFire")?p.get("setFire").getAsBoolean():false, p.has("breakBlocks")?p.get("breakBlocks").getAsBoolean():true); return true; }
    public static Object spawnEntity(JsonObject p) {
        var w = world(p);
        var type = entityType(p.get("type").getAsString());
        var x = p.get("x").getAsDouble();
        var y = p.get("y").getAsDouble();
        var z = p.get("z").getAsDouble();
        var loc = new Location(w, x, y, z);
        var e = w.spawnEntity(loc, type);
        return e.getUniqueId().toString();
    }
    public static Object spawnItem(JsonObject p) {
        var w = world(p);
        var item = InventoryTasks.buildItem(p.getAsJsonObject("item"));
        var x = p.get("x").getAsDouble();
        var y = p.get("y").getAsDouble();
        var z = p.get("z").getAsDouble();
        var loc = new Location(w, x, y, z);
        var e = w.dropItem(loc, item);
        return e.getUniqueId().toString();
    }

    private static World world(JsonObject p) { return Bukkit.getWorld(p.get("world").getAsString()); }

    /**
     * 实体类型解析：协议统一使用 minecraft 键（如 `minecraft:zombie`，与 entity.getType 输出一致）；
     * 兼容旧式 Bukkit 枚举名（如 `ZOMBIE`）。
     */
    private static org.bukkit.entity.EntityType entityType(String s) {
        var key = NamespacedKey.fromString(s);
        if (key != null) {
            var t = (org.bukkit.entity.EntityType) RegistryCompat.lookup(key, "ENTITY_TYPE");
            if (t != null) return t;
        }
        var v = (org.bukkit.entity.EntityType) yeow.compat.RegistryCompat.constant(org.bukkit.entity.EntityType.class, s);
        if (v != null) return v;
        throw new IllegalArgumentException("unsupported entity type on this server version: " + s);
    }
}
