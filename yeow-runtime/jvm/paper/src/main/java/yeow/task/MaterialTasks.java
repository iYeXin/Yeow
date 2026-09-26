package yeow.task;

import yeow.compat.RegistryCompat;
import com.google.gson.JsonObject;
import org.bukkit.Bukkit;
import org.bukkit.Registry;
import org.bukkit.Material;
import java.util.*;

public class MaterialTasks {
    /**
     * 全量 Material（顺序 = 注册表迭代顺序）。
     *
     * <p>必须经 {@link yeow.compat.RegistryCompat#iterable} 的 Iterable 视图获取：{@code org.bukkit.Registry}
     * 在 1.18/1.19 是**类**、在 1.20.4+ 是**接口**；直接 {@code for (var m : Registry.MATERIAL)} 会按接口形态
     * 编译出 {@code invokeinterface}，在旧版上抛 {@code IncompatibleClassChangeError}。
     */
    private static java.util.List<org.bukkit.Material> allMaterials() {
        var out = new java.util.ArrayList<org.bukkit.Material>();
        for (var o : yeow.compat.RegistryCompat.iterable(yeow.compat.RegistryCompat.registry("MATERIAL"))) {
            if (o instanceof org.bukkit.Material m) out.add(m);
        }
        return out;
    }

    public static Object getMaterials(JsonObject p) {
        var list = new ArrayList<Map<String, Object>>();
        for (var mat : allMaterials()) {
            var m = new LinkedHashMap<String, Object>();
            m.put("key", mat.getKey().toString());
            m.put("isBlock", mat.isBlock());
            m.put("isItem", mat.isItem());
            list.add(m);
        }
        return list;
    }

    /** 与 ChunkTasks.blockKeys() 共享同一份缓存--getBlocks 的数组下标即方块类型索引基准。 */
    public static Object getBlocks(JsonObject p) {
        return ChunkTasks.blockKeys();
    }

    public static Object getItems(JsonObject p) {
        var list = new ArrayList<String>();
        for (var mat : allMaterials()) {
            if (mat.isItem()) list.add(mat.getKey().toString());
        }
        return list;
    }

    // ── 材料级静态判断（不依赖坐标/状态）──

    public static Object isSolid(JsonObject p) {
        return Material.matchMaterial(p.get("type").getAsString()).isSolid();
    }

    public static Object isAir(JsonObject p) {
        return Material.matchMaterial(p.get("type").getAsString()).isAir();
    }

    public static Object getMaxDurability(JsonObject p) {
        var mat = Material.matchMaterial(p.get("type").getAsString());
        if (mat == null) throw new IllegalArgumentException("Unknown material: " + p.get("type").getAsString());
        return mat.getMaxDurability();
    }
}
