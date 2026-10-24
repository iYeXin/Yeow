package yeow.neoforge.common;

/**
 * PDC 的持有者寻址（**平台中立**）：玩家/实体按 UUID，方块按世界+坐标，世界按名字。
 *
 * <p>解析顺序与规范一致：uuid（玩家 → 已加载实体）→ world+x+y+z（方块）→ world（世界）。
 */
public record PdcTarget(String uuid, String world, Integer x, Integer y, Integer z) {

    public static PdcTarget ofEntity(String uuid) { return new PdcTarget(uuid, null, null, null, null); }

    public static PdcTarget ofBlock(String world, int x, int y, int z) {
        return new PdcTarget(null, world, x, y, z);
    }

    public static PdcTarget ofWorld(String world) { return new PdcTarget(null, world, null, null, null); }

    public boolean isEntity() { return uuid != null; }

    public boolean isBlock() { return x != null && y != null && z != null; }

    public boolean isWorld() { return uuid == null && !isBlock(); }
}
