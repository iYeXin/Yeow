package yeow.neoforge.common;

import java.util.UUID;

/**
 * 版本层对服务端的**最小访问面**（common 不 import 任何 MC 类）。
 *
 * <p>实现放在 `versions/_familyXX`：它持有该版本的 `MinecraftServer` 引用，把这里的调用翻译成
 * 该版本的 MC API。新增一个 MC 版本时，只需要重新实现这几个方法。
 */
public interface ServerAccess {

    /** 服务端/MC 版本串（如 26.1.2）；服务端未就绪时返回可读的占位。 */
    String mcVersion();

    /** 当前线程是否服务端主线程（26.x: {@code server.isSameThread()}）。 */
    boolean isSameThread();

    /** 投递到服务端主线程（26.x: {@code server.execute(r)}）。 */
    void execute(Runnable r);

    /** 把当前命令树推给所有在线玩家（26.x: {@code Commands#sendCommands}）。 */
    void syncCommands();

    /** 玩家是否具备 OP 级权限（26.x: {@code permissions().hasPermission(COMMANDS_GAMEMASTER)}）。 */
    boolean isOp(UUID uuid);
}
