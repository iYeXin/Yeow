package yeow.task;
import yeow.paper.TextUtil;

import com.google.gson.JsonObject;
import org.bukkit.*;
import org.bukkit.entity.Player;
import yeow.paper.YeowRuntime;
import java.util.*;

public class PlayerTasks {
    public static Object get(JsonObject p) { var id = p.has("identifier") ? p.get("identifier").getAsString() : null; var pl = resolve(id); return pl != null ? Map.of("uuid",pl.getUniqueId().toString(),"name",pl.getName()) : null; }
    public static Object getAll() { return Bukkit.getOnlinePlayers().stream().map(x->Map.of("uuid",x.getUniqueId().toString(),"name",x.getName())).toList(); }

    /**
     * **只读快照**：一次往返取回该玩家的常用状态。
     *
     * <p>动机：逐个 getter 读取（`health` / `location` / `gamemode` …）是 N 次跨线程往返；
     * 快照把它们合并成一次。快照是**某一时刻的副本**——之后的变化不会反映在对象上，
     * 写操作仍走对应的 setter 任务。
     *
     * <p>字段与 `player.*` 既有 getter 一一对应（形状相同），便于直接替换：
     * `uuid/name/online/ping/gamemode/health/maxHealth/food/saturation/exp/level/
     * totalExperience/isOp/allowFlight/isFlying/isSneaking/isSprinting/walkSpeed/
     * flySpeed/displayName/world/location/bedLocation/mainHand/offHand`。
     */
    public static Object snap(JsonObject p) {
        var pl = player(p);
        var m = new LinkedHashMap<String, Object>();
        m.put("uuid", pl.getUniqueId().toString());
        // 实体公共字段（type/name/customName/world/location/health/maxHealth/…）——
        // 与 entity.snap 共用同一实现：`PlayerSnapshot` 在类型层继承 `EntitySnapshot`，
        // 形状必须逐字段一致。
        TaskValues.putEntityFields(m, pl);
        m.put("online", pl.isOnline());
        m.put("ping", pl.getPing());
        m.put("gamemode", pl.getGameMode().name().toLowerCase(Locale.ROOT));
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
        m.put("bedLocation", bed != null ? TaskValues.loc(bed) : null);
        var main = pl.getInventory().getItemInMainHand();
        m.put("mainHand", main.getType() == Material.AIR ? null : InventoryTasks.serializeItem(main));
        var off = pl.getInventory().getItemInOffHand();
        m.put("offHand", off.getType() == Material.AIR ? null : InventoryTasks.serializeItem(off));
        return m;
    }
    public static Object getPing(JsonObject p) { return player(p).getPing(); }
    public static Object getGamemode(JsonObject p) { return player(p).getGameMode().name().toLowerCase(); }
    public static Object setGamemode(JsonObject p) { player(p).setGameMode(GameMode.valueOf(p.get("value").getAsString().toUpperCase())); return true; }
    public static Object getHealth(JsonObject p) { return player(p).getHealth(); }
    public static Object setHealth(JsonObject p) { player(p).setHealth(p.get("value").getAsDouble()); return true; }
    public static Object sendMessage(JsonObject p) { player(p).sendMessage(TextUtil.parseMessage(p.get("message"))); return true; }
    public static Object kick(JsonObject p) { player(p).kickPlayer(p.has("reason") && !p.get("reason").isJsonNull() ? p.get("reason").getAsString() : null); return true; }
    public static Object getFood(JsonObject p) { return player(p).getFoodLevel(); }
    public static Object setFood(JsonObject p) { player(p).setFoodLevel(p.get("value").getAsInt()); return true; }
    public static Object getExp(JsonObject p) { return (double)player(p).getExp(); }
    public static Object setExp(JsonObject p) { player(p).setExp(p.get("value").getAsFloat()); return true; }
    public static Object getLevel(JsonObject p) { return player(p).getLevel(); }
    public static Object setLevel(JsonObject p) { player(p).setLevel(p.get("value").getAsInt()); return true; }
    public static Object getOp(JsonObject p) { return player(p).isOp(); }
    public static Object getAllowFlight(JsonObject p) { return player(p).getAllowFlight(); }
    public static Object setAllowFlight(JsonObject p) { player(p).setAllowFlight(p.get("value").getAsBoolean()); return true; }
    public static Object getFlying(JsonObject p) { return player(p).isFlying(); }
    public static Object setFlying(JsonObject p) { player(p).setFlying(p.get("value").getAsBoolean()); return true; }
    public static Object isSneaking(JsonObject p) { return player(p).isSneaking(); }
    public static Object isSprinting(JsonObject p) { return player(p).isSprinting(); }
    public static Object getBedLocation(JsonObject p) { var l = player(p).getBedSpawnLocation(); return l != null ? Map.of("x",l.getX(),"y",l.getY(),"z",l.getZ(),"yaw",(double)l.getYaw(),"pitch",(double)l.getPitch(),"world",l.getWorld().getName()) : null; }
    public static Object getWalkSpeed(JsonObject p) { return (double)player(p).getWalkSpeed(); }
    public static Object setWalkSpeed(JsonObject p) { player(p).setWalkSpeed(p.get("value").getAsFloat()); return true; }
    public static Object getFlySpeed(JsonObject p) { return (double)player(p).getFlySpeed(); }
    public static Object setFlySpeed(JsonObject p) { player(p).setFlySpeed(p.get("value").getAsFloat()); return true; }
    public static Object getWorld(JsonObject p) { return player(p).getWorld().getName(); }
    public static Object getLocation(JsonObject p) { var l = player(p).getLocation(); return Map.of("x",l.getX(),"y",l.getY(),"z",l.getZ(),"yaw",(double)l.getYaw(),"pitch",(double)l.getPitch(),"world",l.getWorld().getName()); }
    public static Object getDisplayName(JsonObject p) { return player(p).getDisplayName(); }
    public static Object setDisplayName(JsonObject p) { player(p).setDisplayName(p.has("value")&&!p.get("value").isJsonNull()?p.get("value").getAsString():null); return true; }
    public static Object getSaturation(JsonObject p) { return (double)player(p).getSaturation(); }
    public static Object getTotalExperience(JsonObject p) { return player(p).getTotalExperience(); }
    public static Object sendTitle(JsonObject p) {
        var pl = player(p);
        // 组件管道（MiniMessage）：与 sendMessage 同体系，null 显式传值安全清空
        pl.showTitle(net.kyori.adventure.title.Title.title(
            p.has("title") && !p.get("title").isJsonNull() ? TextUtil.parse(p.get("title").getAsString()) : net.kyori.adventure.text.Component.empty(),
            p.has("subtitle") && !p.get("subtitle").isJsonNull() ? TextUtil.parse(p.get("subtitle").getAsString()) : net.kyori.adventure.text.Component.empty(),
            net.kyori.adventure.title.Title.Times.times(
                java.time.Duration.ofMillis((p.has("fadeIn") ? p.get("fadeIn").getAsInt() : 10) * 50L),
                java.time.Duration.ofMillis((p.has("stay") ? p.get("stay").getAsInt() : 70) * 50L),
                java.time.Duration.ofMillis((p.has("fadeOut") ? p.get("fadeOut").getAsInt() : 20) * 50L))));
        return true;
    }
    public static Object playSound(JsonObject p) {
        var pl = player(p);
        var sound = p.has("sound")?p.get("sound").getAsString():"block.note_block.pling";
        var volume = p.has("volume")?(float)p.get("volume").getAsDouble():1.0f;
        var pitch = p.has("pitch")?(float)p.get("pitch").getAsDouble():1.0f;
        try { pl.playSound(pl.getLocation(), sound, org.bukkit.SoundCategory.MASTER, volume, pitch); } catch(Exception e) { /* sound not found */ }
        return true;
    }
    public static Object giveExp(JsonObject p) { player(p).giveExp(p.get("amount").getAsInt()); return true; }
    public static Object performCommand(JsonObject p) { return player(p).performCommand(p.get("command").getAsString()); }
    public static Object hasPermission(JsonObject p) {
        var pl = player(p);
        // permission 参数兼容：字符串（协议文档格式）或对象 { node }
        var perm = p.get("permission");
        var node = perm != null && perm.isJsonObject() ? perm.getAsJsonObject().get("node").getAsString() : perm.getAsString();
        // Yeow 生态权限检查：permissionCheck 事件结果优先，无处理时回退 Bukkit
        var r = YeowRuntime.inst().getEventBridge().checkPermission(pl.getUniqueId().toString(), node);
        return r != null ? r : pl.hasPermission(node);
    }
    public static Object teleport(JsonObject p) { player(p).teleport(new Location(Bukkit.getWorld(p.get("world").getAsString()),p.get("x").getAsDouble(),p.get("y").getAsDouble(),p.get("z").getAsDouble(),(float)p.get("yaw").getAsDouble(),(float)p.get("pitch").getAsDouble())); return true; }
    public static Object sendBlockChange(JsonObject p) {
        var pl = player(p);
        // world 省略时默认玩家所在世界
        var world = p.has("world") && !p.get("world").isJsonNull() ? Bukkit.getWorld(p.get("world").getAsString()) : pl.getWorld();
        pl.sendBlockChange(new Location(world, p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble()), blockData(p));
        return true;
    }
    public static Object sendActionBar(JsonObject p) { player(p).sendActionBar(TextUtil.parseMessage(p.get("message"))); return true; }
    public static Object sendResourcePack(JsonObject p) {
        var pl = player(p);
        var url = p.get("url").getAsString();
        var hash = p.has("hash") && !p.get("hash").isJsonNull() ? p.get("hash").getAsString() : "";
        var prompt = p.has("prompt") && !p.get("prompt").isJsonNull()
            ? TextUtil.parseMessage(p.get("prompt")) : net.kyori.adventure.text.Component.empty();
        var force = p.has("force") && p.get("force").getAsBoolean();
        try {
            var method = Player.class.getMethod("setResourcePack", String.class, String.class, net.kyori.adventure.text.Component.class, boolean.class);
            method.invoke(pl, url, hash, prompt, force);
        } catch (Exception e) {
            pl.setResourcePack(url, hash);
        }
        return true;
    }
    public static Object isOnline(JsonObject p) {
        return Bukkit.getPlayer(UUID.fromString(p.get("uuid").getAsString())) != null;
    }
    public static Object getItemInMainHand(JsonObject p) {
        var pl = player(p);
        var item = pl.getInventory().getItemInMainHand();
        if (item.getType() == Material.AIR) return null;
        return InventoryTasks.serializeItem(item);
    }
    public static Object getItemInOffHand(JsonObject p) {
        var pl = player(p);
        var item = pl.getInventory().getItemInOffHand();
        if (item.getType() == Material.AIR) return null;
        return InventoryTasks.serializeItem(item);
    }
    // ── 手持设置 / Tab / 列表名 / 客户端边界（2026-08-13） ──
    public static Object setItemInMainHand(JsonObject p) {
        var pl = player(p);
        pl.getInventory().setItemInMainHand(p.has("item") && !p.get("item").isJsonNull() ? InventoryTasks.buildItem(p.getAsJsonObject("item")) : new org.bukkit.inventory.ItemStack(Material.AIR));
        return true;
    }
    public static Object setItemInOffHand(JsonObject p) {
        var pl = player(p);
        pl.getInventory().setItemInOffHand(p.has("item") && !p.get("item").isJsonNull() ? InventoryTasks.buildItem(p.getAsJsonObject("item")) : new org.bukkit.inventory.ItemStack(Material.AIR));
        return true;
    }
    public static Object sendTabHeader(JsonObject p) {
        var pl = player(p);
        var header = p.has("header") && !p.get("header").isJsonNull() ? TextUtil.toLegacy(TextUtil.parse(p.get("header").getAsString())) : "";
        var footer = p.has("footer") && !p.get("footer").isJsonNull() ? TextUtil.toLegacy(TextUtil.parse(p.get("footer").getAsString())) : "";
        pl.setPlayerListHeaderFooter(header, footer);
        return true;
    }
    public static Object setPlayerListName(JsonObject p) {
        player(p).setPlayerListName(p.has("name") && !p.get("name").isJsonNull() ? p.get("name").getAsString() : null);
        return true;
    }
    /** blockType + state 解析（与 world.setBlock 同语义：blockType 宽松匹配，state 构建规范方块数据字符串）。 */
    static org.bukkit.block.data.BlockData blockData(JsonObject p) {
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
    static Player player(JsonObject p) { var pl = Bukkit.getPlayer(UUID.fromString(p.get("uuid").getAsString())); if (pl == null) throw new IllegalArgumentException("Player not found"); return pl; }
    static Player resolve(String id) {
        if (id == null) return null;
        if (id.contains("-")&&id.length()==36) try{return Bukkit.getPlayer(UUID.fromString(id));}catch(Exception ignored){}
        return Bukkit.getPlayer(id);
    }
}
