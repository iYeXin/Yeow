package yeow.neoforge.common;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 游戏内操作（任务实现用）的**版本中立接口**：只用 JDK 类型（String / long / Map / UUID），
 * 不出现任何 MC 类。版本层的实现负责把每个方法翻译成该版本 MC API。
 *
 * <p>约定：方法返回 Map 时，字段形状必须与 Paper/Folia 的同名任务**完全一致**
 * （`yeow-api` 按同一套字段解析），否则同一份插件代码在不同平台表现不同。
 */
public interface McOps {

    // ── server ───────────────────────────────────────────────────

    String serverVersion();

    int maxPlayers();

    String motd();

    boolean broadcast(String message);

    /** 全局 TPS；没有该概念的平台返回 null（插件自行降级）。 */
    Object tps();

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
}
