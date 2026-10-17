package yeow.task;

import org.bukkit.Location;
import org.bukkit.entity.Entity;
import org.bukkit.entity.LivingEntity;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 任务执行器共用的小型值转换（**只放跨任务类复用、且形状唯一**的东西）。
 *
 * <p>目前两项：位置对象（事件载荷 / `*.snap` / 若干 getter 必须同形）与实体字段
 * （`entity.snap` 与 `player.snap` 的前半段**必须逐字段一致**——`PlayerSnapshot` 在
 * 类型层继承了 `EntitySnapshot`，形状一旦分叉，插件侧就会出现"同一个字段两种类型"）。
 */
final class TaskValues {
    private TaskValues() {}

    /** Location → 协议位置对象（world 缺失时为 null，其余字段恒存在）。 */
    static Map<String, Object> loc(Location l) {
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
     * 实体快照的公共字段（`entity.snap` 与 `player.snap` 共用）。
     *
     * <p>基础字段恒存在；`LivingEntity` 额外 `health/maxHealth/isDead`。
     * 调用方负责先放 `uuid`（玩家与实体的解析方式不同）。
     */
    static void putEntityFields(Map<String, Object> m, Entity e) {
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
}
