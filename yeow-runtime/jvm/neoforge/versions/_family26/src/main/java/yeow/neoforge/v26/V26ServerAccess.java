package yeow.neoforge.v26;

import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.permissions.Permissions;
import yeow.neoforge.common.ServerAccess;

import java.util.UUID;

/**
 * 26.x 的 {@link ServerAccess} 实现：本项目里全部 MC API 的"最小读写面"之一。
 *
 * <p>注意 NeoForge 26.1 起权限是 {@code PermissionSet}（不再是 int 等级）：
 * OP 判定 = {@code permissions().hasPermission(Permissions.COMMANDS_GAMEMASTER)}。
 */
final class V26ServerAccess implements ServerAccess {

    private static MinecraftServer server() { return YeowNeoForge.server(); }

    @Override public String mcVersion() {
        var s = server();
        return s != null ? s.getServerVersion() : "26.x";
    }

    @Override public boolean isSameThread() {
        var s = server();
        return s != null && s.isSameThread();
    }

    @Override public void execute(Runnable r) {
        var s = server();
        if (s == null) { r.run(); return; }
        if (s.isSameThread()) r.run(); else s.execute(r);
    }

    @Override public void syncCommands() {
        var s = server();
        if (s == null) return;
        for (ServerPlayer p : s.getPlayerList().getPlayers()) s.getCommands().sendCommands(p);
    }

    @Override public boolean isOp(UUID uuid) {
        var s = server();
        if (s == null || uuid == null) return false;
        var pl = s.getPlayerList().getPlayer(uuid);
        return pl != null && pl.permissions().hasPermission(Permissions.COMMANDS_GAMEMASTER);
    }
}
