package yeow.neoforge;

import net.minecraft.server.MinecraftServer;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.loading.FMLPaths;
import yeow.PlatformHost;

import java.io.File;
import java.nio.file.Path;
import java.util.function.Consumer;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

/**
 * NeoForge 平台桥：{@link PlatformHost} 的实现（core 对宿主的**唯一**逆依赖面）。
 *
 * <p>与 Bukkit 系的差异（本 PoC 的适配点）：
 * <ul>
 *   <li><b>数据目录</b>：没有「插件数据目录」概念。Yeow 用 {@code <gameDir>/yeow/}（与 {@code mods/}
 *       同级）：插件包 {@code *.yeow.zip} 放在这里，core 的 {@code runtime/config.yml} 与报告也在其下。
 *       不放进 {@code config/}（那是 NeoForge 的配置文件约定，yeow 需要的是可写的插件安装目录）。</li>
 *   <li><b>日志</b>：NeoForge 用 log4j；core 只依赖 {@code java.util.logging.Logger}，这里给
 *       {@code "Yeow"} 配一个单行输出到 stdout 的 handler，避免默认两行格式刷屏。</li>
 *   <li><b>游戏线程</b>：{@code server.isSameThread()}；投递用 {@code server.execute}（Minecraft
 *       的 {@code BlockableEventLoop} 自带任务队列 + 同线程直执行）。</li>
 *   <li><b>权限</b>：NeoForge 没有权限系统；本 PoC 由命令层用 {@code hasPermission(2)}（OP）代替，
 *       插件侧的 {@code permission.*} 通道不接入任何真实判定（见 README「已知限制」）。</li>
 * </ul>
 */
final class NeoForgeHost implements PlatformHost {

    /** Yeow 数据根（gameDir/yeow）：插件包 + runtime/config.yml + 报告。 */
    static final Path DATA_DIR = Path.of("yeow");

    private final ModContainer container;
    private final Logger log;
    private volatile MinecraftServer server;
    /** core 卸载/重载插件时回调（由 {@link YeowNeoForge} 装配到事件桥）。 */
    private volatile Consumer<String> purgeAction = name -> { };
    private volatile Runnable syncCommandsAction = () -> { };

    NeoForgeHost(ModContainer container) {
        this.container = container;
        // 确保数据目录存在（YeowConfig 会再建 runtime/ 子目录）
        FMLPaths.GAMEDIR.get().resolve(DATA_DIR).toFile().mkdirs();
        this.log = buildLogger();
    }

    /**
     * JUL → **log4j2** 转发（core 只依赖 {@code java.util.logging.Logger}）。
     *
     * <p>为什么不直接写 {@code System.out}：NeoForge 的控制台由 log4j 的 ConsoleAppender 独占，
     * 两个 writer 并发写同一 stdout 会**互相截断**（实测：日志行在句子中间被切掉，甚至整行丢失）。
     * 转发到同名 log4j logger 后，输出走宿主同一套 appender：格式统一、线程安全、编码一致。
     */
    private static final class Log4jHandler extends Handler {
        private final org.apache.logging.log4j.Logger log = org.apache.logging.log4j.LogManager.getLogger("Yeow");

        @Override public void publish(LogRecord r) {
            if (r == null) return;
            var msg = r.getMessage();
            var thrown = r.getThrown();
            int level = r.getLevel() != null ? r.getLevel().intValue() : Level.INFO.intValue();
            if (level >= Level.SEVERE.intValue()) log.error(msg, thrown);
            else if (level >= Level.WARNING.intValue()) log.warn(msg, thrown);
            else if (level >= Level.INFO.intValue()) log.info(msg, thrown);
            else if (level >= Level.FINE.intValue()) log.debug(msg, thrown);
            else log.trace(msg, thrown);
        }

        @Override public void flush() { }
        @Override public void close() { }
    }

    private static Logger buildLogger() {
        var logger = Logger.getLogger("Yeow");
        logger.setUseParentHandlers(false);
        logger.addHandler(new Log4jHandler());
        logger.setLevel(Level.INFO);
        return logger;
    }

    void bind(Consumer<String> purge, Runnable syncCommands) {
        this.purgeAction = purge;
        this.syncCommandsAction = syncCommands;
    }

    void attach(MinecraftServer server) { this.server = server; }

    MinecraftServer server() { return server; }

    // ── PlatformHost ───────────────────────────────────────────────

    @Override public Logger logger() { return log; }

    @Override public String minecraftVersion() {
        var s = server;
        // 26.1 起服务端版本串就是 MC 版本（如 "26.1.2"）；未启动时回落到编译期常量
        return s != null ? s.getServerVersion() : "26.1";
    }

    @Override public String runtimeVersion() {
        try { return container.getModInfo().getVersion().toString(); } catch (Exception e) { return null; }
    }

    @Override public String platformName() { return "neoforge"; }

    @Override public File dataFolder() { return FMLPaths.GAMEDIR.get().resolve(DATA_DIR).toFile(); }

    @Override public boolean isGameThread() {
        var s = server;
        return s != null && s.isSameThread();
    }

    @Override public void onGameThread(Runnable r) {
        var s = server;
        if (s == null) { r.run(); return; }
        if (s.isSameThread()) r.run(); else s.execute(r);
    }

    @Override public void purgePlatformResources(String pluginName) {
        purgeAction.accept(pluginName);
    }

    @Override public void syncCommands() {
        syncCommandsAction.run();
    }
}

