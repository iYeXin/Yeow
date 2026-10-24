package yeow.neoforge.v26;

import net.neoforged.fml.ModContainer;
import net.neoforged.fml.loading.FMLPaths;
import net.minecraft.server.MinecraftServer;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.RegisterCommandsEvent;
import net.neoforged.neoforge.event.server.ServerStartedEvent;
import net.neoforged.neoforge.event.server.ServerStoppingEvent;
import net.neoforged.neoforge.event.tick.ServerTickEvent;
import yeow.YeowConfig;
import yeow.neoforge.common.Logging;
import yeow.neoforge.common.NeoForgePlatform;
import yeow.neoforge.common.YeowRuntime;

/**
 * Yeow NeoForge 运行时入口（**26.x 版本层**，念念验证，仅服务端）。
 *
 * <p>这里只做"宿主生命周期 + 构造适配器"，业务全在 {@code yeow.neoforge.common}：
 * <ul>
 *   <li>{@link V26ServerAccess}：数据目录/线程/OP 判定等最小访问面；</li>
 *   <li>{@link V26McOps}：任务用到的 MC 调用（玩家/世界/方块/时间）；</li>
 *   <li>{@link V26Events}：把 NeoForge 事件翻译成 Yeow 事件；</li>
 *   <li>{@link V26Commands}：Brigadier 注册/派发/同步。</li>
 * </ul>
 *
 * <p>版本差异集中在本目录（`versions/_family26`）。升级到新 MC 行时：改 `neo_version` 重新编译，
 * 编译错误就是升级清单；只有真正分叉的类才需要拆到版本自己的目录（见 README）。
 */
@Mod("yeow")
public final class YeowNeoForge {
    public static final String MOD_ID = "yeow";

    private static volatile YeowNeoForge instance;
    private static volatile MinecraftServer server;
    private static volatile YeowRuntime runtime;

    private final ModContainer container;
    private final V26Commands commands = new V26Commands();
    private int tickCount;

    public YeowNeoForge(IEventBus modBus, ModContainer container) {
        instance = this;
        this.container = container;
        // 宿主日志（log4j2）：JUL → log4j，避免与 ConsoleAppender 抢 stdout 截断行
        Logging.install(new Log4jSink());

        var gameDir = FMLPaths.GAMEDIR.get();
        var cfg = new YeowConfig(gameDir.resolve(NeoForgePlatform.DATA_DIR).toFile());
        var mcOps = new V26McOps();
        runtime = new YeowRuntime(cfg, gameDir, versionOf(container),
            new V26ServerAccess(), mcOps, new V26Events(), commands);
        // 自定义 Inventory 的点击事件需要事件桥：装配完成后注入
        mcOps.setEventSink(runtime.events());
        mcOps.setInstanceRegistry(runtime.core().instances());

        NeoForge.EVENT_BUS.addListener(this::onServerStarted);
        NeoForge.EVENT_BUS.addListener(this::onServerStopping);
        NeoForge.EVENT_BUS.addListener(this::onServerTick);
        NeoForge.EVENT_BUS.addListener(this::onRegisterCommands);
    }

    static YeowNeoForge instance() { return instance; }

    /** 当前服务端（未启动/已停止时为 null）；版本层适配器用它读 MC 状态。 */
    public static MinecraftServer server() { return server; }

    static YeowRuntime runtime() { return runtime; }

    private static String versionOf(ModContainer c) {
        try { return c.getModInfo().getVersion().toString(); } catch (Exception e) { return null; }
    }

    // ── 生命周期 ───────────────────────────────────────────────────

    private void onServerStarted(ServerStartedEvent event) {
        server = event.getServer();
        runtime.onServerStarted();
    }

    private void onServerStopping(ServerStoppingEvent event) {
        try { runtime.onServerStopping(); } finally { server = null; }
    }

    private void onServerTick(ServerTickEvent.Post event) {
        if (tickCount++ == 0) Logging.logger().info("server tick pump active");
        runtime.tick();
    }

    private void onRegisterCommands(RegisterCommandsEvent event) {
        commands.setDispatcher(event.getDispatcher());
        runtime.onRegisterCommands();
    }
}




