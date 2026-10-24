package yeow.neoforge.common;

import yeow.PlatformHost;

import java.io.File;
import java.nio.file.Path;
import java.util.function.Consumer;
import java.util.logging.Logger;

/**
 * 平台桥的实现（`PlatformHost`）：把 core 需要的宿主能力映射到版本中立接口。
 *
 * <p>版本差异全部收敛在 {@link ServerAccess}：数据目录是 {@code <gameDir>/yeow}（NeoForge 没有
 * "插件数据目录"概念，与 {@code mods/} 同级最自然），日志走 {@link Logging}，其余交给版本层。
 */
public final class NeoForgePlatform implements PlatformHost {

    /** Yeow 数据根（gameDir/yeow）：插件包 + runtime/config.yml + 报告。 */
    public static final Path DATA_DIR = Path.of("yeow");

    private final Path gameDir;
    private final String runtimeVersion;
    private final ServerAccess server;
    private volatile Consumer<String> purgeAction = name -> { };

    public NeoForgePlatform(Path gameDir, String runtimeVersion, ServerAccess server) {
        this.gameDir = gameDir;
        this.runtimeVersion = runtimeVersion;
        this.server = server;
        dataFolder().mkdirs();
    }

    /** 绑定插件卸载回调（由 {@link YeowRuntime} 装配到各桥）。 */
    public void bindPurge(Consumer<String> purge) { this.purgeAction = purge; }

    public ServerAccess server() { return server; }

    // ── PlatformHost ───────────────────────────────────────────────

    @Override public Logger logger() { return Logging.logger(); }

    @Override public String minecraftVersion() { return server.mcVersion(); }

    @Override public String runtimeVersion() { return runtimeVersion; }

    @Override public String platformName() { return "neoforge"; }

    @Override public File dataFolder() { return gameDir.resolve(DATA_DIR).toFile(); }

    @Override public boolean isGameThread() { return server.isSameThread(); }

    @Override public void onGameThread(Runnable r) {
        if (server.isSameThread()) r.run(); else server.execute(r);
    }

    @Override public void purgePlatformResources(String pluginName) {
        purgeAction.accept(pluginName);
    }

    @Override public void syncCommands() {
        // 命令树只能在服务端线程构造/发送
        server.execute(server::syncCommands);
    }
}
