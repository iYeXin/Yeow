package yeow.neoforge.common;

/**
 * Inventory 的持有者寻址（**平台中立**），与规范一致的三寻址：
 * 玩家物品栏（uuid）/ 容器方块（world+x+y+z）/ 自定义 Inventory（id）。
 */
public record InvTarget(String uuid, String world, Integer x, Integer y, Integer z, String id) {

    public static InvTarget ofPlayer(String uuid) { return new InvTarget(uuid, null, null, null, null, null); }

    public static InvTarget ofBlock(String world, int x, int y, int z) {
        return new InvTarget(null, world, x, y, z, null);
    }

    public static InvTarget ofCustom(String id) { return new InvTarget(null, null, null, null, null, id); }

    public boolean isPlayer() { return uuid != null; }

    public boolean isBlock() { return x != null && y != null && z != null; }

    public boolean isCustom() { return id != null; }
}
