package yeow.task;

import com.google.gson.JsonObject;
import org.bukkit.Bukkit;
import org.bukkit.NamespacedKey;
import org.bukkit.persistence.PersistentDataType;
import java.util.*;
import java.util.logging.Logger;

public class PdcTasks {
    private static final Logger LOG = Logger.getLogger("Yeow");

    public static Object get(JsonObject p) {
        try {
            var holder = resolveHolder(p);
            if (holder == null) return null;
            var pdc = holder.getPersistentDataContainer();
            if (pdc == null) return null;
            var el = p.get("key");
            if (el == null) return null;
            return pdc.get(makeKey(p, el.getAsString()), PersistentDataType.STRING);
        } catch (IllegalArgumentException e) {
            // 目标不合法（world 缺失 / 方块非 tile entity）：显式失败 → 上层变成 JS 异常，
            // 绝不静默返回 null/false（那会让插件误以为"键不存在"）。
            throw e;
        } catch (Exception e) {
            LOG.warning("[PDC.get] " + e.getClass().getSimpleName() + ": " + e.getMessage());
            e.printStackTrace();
            return null;
        }
    }

    public static Object set(JsonObject p) {
        try {
            var holder = resolveHolder(p);
            if (holder == null) return false;
            var pdc = holder.getPersistentDataContainer();
            if (pdc == null) return false;
            var elKey = p.get("key");
            var elVal = p.get("value");
            if (elKey == null || elVal == null) return false;
            pdc.set(makeKey(p, elKey.getAsString()), PersistentDataType.STRING, elVal.getAsString());
            // 方块持有者（TileState 快照）：不 update() 修改不会写回世界（2026-08-13 审计修复）
            if (holder instanceof org.bukkit.block.TileState ts) { try { ts.update(); } catch (Exception ignored) {} }
            return true;
        } catch (IllegalArgumentException e) {
            // 目标不合法（world 缺失 / 方块非 tile entity）：显式失败 → 上层变成 JS 异常，
            // 绝不静默返回 null/false（那会让插件误以为"键不存在"）。
            throw e;
        } catch (Exception e) {
            LOG.warning("[PDC.set] " + e.getClass().getSimpleName() + ": " + e.getMessage());
            e.printStackTrace();
            return false;
        }
    }

    public static Object has(JsonObject p) {
        try {
            var holder = resolveHolder(p);
            if (holder == null) return false;
            var pdc = holder.getPersistentDataContainer();
            if (pdc == null) return false;
            var el = p.get("key");
            if (el == null) return false;
            return pdc.has(makeKey(p, el.getAsString()), PersistentDataType.STRING);
        } catch (IllegalArgumentException e) {
            // 目标不合法（world 缺失 / 方块非 tile entity）：显式失败 → 上层变成 JS 异常，
            // 绝不静默返回 null/false（那会让插件误以为"键不存在"）。
            throw e;
        } catch (Exception e) {
            LOG.warning("[PDC.has] " + e.getClass().getSimpleName() + ": " + e.getMessage());
            e.printStackTrace();
            return false;
        }
    }

    public static Object remove(JsonObject p) {
        try {
            var holder = resolveHolder(p);
            if (holder == null) return false;
            var pdc = holder.getPersistentDataContainer();
            if (pdc == null) return false;
            var el = p.get("key");
            if (el == null) return false;
            pdc.remove(makeKey(p, el.getAsString()));
            if (holder instanceof org.bukkit.block.TileState ts) { try { ts.update(); } catch (Exception ignored) {} }
            return true;
        } catch (IllegalArgumentException e) {
            // 目标不合法（world 缺失 / 方块非 tile entity）：显式失败 → 上层变成 JS 异常，
            // 绝不静默返回 null/false（那会让插件误以为"键不存在"）。
            throw e;
        } catch (Exception e) {
            LOG.warning("[PDC.remove] " + e.getClass().getSimpleName() + ": " + e.getMessage());
            e.printStackTrace();
            return false;
        }
    }

    public static Object keys(JsonObject p) {
        try {
            var holder = resolveHolder(p);
            if (holder == null) return List.of();
            var pdc = holder.getPersistentDataContainer();
            if (pdc == null) return List.of();
            return pdc.getKeys().stream().map(NamespacedKey::toString).toList();
        } catch (IllegalArgumentException e) {
            // 目标不合法（world 缺失 / 方块非 tile entity）：显式失败 → 上层变成 JS 异常，
            // 绝不静默返回 null/false（那会让插件误以为"键不存在"）。
            throw e;
        } catch (Exception e) {
            LOG.warning("[PDC.keys] " + e.getClass().getSimpleName() + ": " + e.getMessage());
            e.printStackTrace();
            return List.of();
        }
    }

    /** 全量读取：{ key → value }（仅本插件命名空间的键）。 */
    public static Object getAll(JsonObject p) {
        try {
            var holder = resolveHolder(p);
            if (holder == null) return Map.of();
            var pdc = holder.getPersistentDataContainer();
            if (pdc == null) return Map.of();
            var ns = pluginNamespace(p);
            var out = new LinkedHashMap<String, Object>();
            for (var k : pdc.getKeys()) {
                if (!k.getNamespace().equals(ns)) continue;
                var v = pdc.get(k, PersistentDataType.STRING);
                // 仅本插件命名空间；键为**裸键**（与 get/has/remove 的裸键语义对称，可直接回传）
                if (v != null) out.put(k.getKey(), v);
            }
            return out;
        } catch (IllegalArgumentException e) {
            // 目标不合法（world 缺失 / 方块非 tile entity）：显式失败 → 上层变成 JS 异常，
            // 绝不静默返回 null/false（那会让插件误以为"键不存在"）。
            throw e;
        } catch (Exception e) {
            LOG.warning("[PDC.getAll] " + e.getClass().getSimpleName() + ": " + e.getMessage());
            return Map.of();
        }
    }

    /**
     * key → NamespacedKey：无冒号的 key 使用**插件命名空间**（任务参数 `_plugin`，
     * 运行时注入）——不同插件的裸 key 互不冲突（原默认 "yeow" 命名空间为共享空间）。
     */
    static NamespacedKey makeKey(JsonObject p, String key) {
        var namespaced = key.contains(":");
        if (!namespaced) {
            return new NamespacedKey(pluginNamespace(p), key.toLowerCase());
        }
        var parts = key.split(":", 2);
        return new NamespacedKey(parts[0].toLowerCase(), parts[1].toLowerCase());
    }

    /** 插件命名空间（`_plugin` 任务参数，运行时注入）；缺失时回退 "yeow"。 */
    private static String pluginNamespace(JsonObject p) {
        var el = p.get("_plugin");
        return el != null && !el.isJsonNull() && !el.getAsString().isEmpty() ? el.getAsString().toLowerCase() : "yeow";
    }

    static org.bukkit.persistence.PersistentDataHolder resolveHolder(JsonObject p) {
        var idEl = p.get("uuid");
        if (idEl != null && !idEl.isJsonNull()) {
            var id = idEl.getAsString();
            if (!id.isEmpty()) {
                try {
                    var uuid = java.util.UUID.fromString(id);
                    var pl = Bukkit.getPlayer(uuid);
                    if (pl != null) return pl;
                    var ent = Bukkit.getEntity(uuid);
                    if (ent != null) return ent; // 无条件模式（Entity 已实现 PersistentDataHolder）⇒ 判空等价（Java 17 兼容）
                    // 离线回退：离线玩家 PDC（Paper 1.20.4+ 支持读写；旧版本写入抛错由调用方 catch）
                    var off = Bukkit.getOfflinePlayer(uuid);
                    if (off.hasPlayedBefore() && off instanceof org.bukkit.persistence.PersistentDataHolder h2) return h2;
                } catch (IllegalArgumentException ignored) {}
            }
        }
        if (p.has("x")) {
            var worldEl = p.get("world");
            if (worldEl == null || worldEl.isJsonNull()) throw new IllegalArgumentException("block PDC requires 'world'");
            var wname = worldEl.getAsString();
            var world = Bukkit.getWorld(wname);
            if (world == null) throw new IllegalArgumentException("world not found: " + wname);
            var x = p.get("x").getAsInt();
            var y = p.get("y").getAsInt();
            var z = p.get("z").getAsInt();
            var state = world.getBlockAt(x, y, z).getState();
            // **只有 tile entity（TileState）能承载 PDC**——BlockState 本身不是 PersistentDataHolder。
            // 注意 World 是 PersistentDataHolder：早期实现从方块分支落空后会落到 world 分支，
            // 把方块 PDC 静默写进**世界 PDC**（跨坐标共享、读回假值）。此处显式报错，绝不静默降级。
            if (state instanceof org.bukkit.persistence.PersistentDataHolder h) return h;
            throw new IllegalArgumentException("block " + wname + " (" + x + "," + y + "," + z + ") is "
                    + state.getType() + ", which is not a tile entity — block PDC requires a tile entity "
                    + "(chest / furnace / sign / barrel / …)");
        }
        if (p.has("world")) {
            var world = Bukkit.getWorld(p.get("world").getAsString());
            if (world != null) return world; // 无条件模式（World 已实现 PersistentDataHolder）⇒ 判空等价（Java 17 兼容）
        }
        return null;
    }
}
