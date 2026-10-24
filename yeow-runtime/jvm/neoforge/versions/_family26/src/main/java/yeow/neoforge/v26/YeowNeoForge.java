package yeow.neoforge.v26;

import net.minecraft.server.MinecraftServer;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.loading.FMLEnvironment;
import net.neoforged.fml.loading.FMLPaths;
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
 * Yeow NeoForge 运行时入口（**26.x 版本层**，开发预览，仅服务端）。
 *
 * <p>这里只做"宿主生命周期 + 构造适配器"，业务全在 {@code yeow.neoforge.common}：
 * <ul>
 *   <li>{@link V26ServerAccess}：数据目录/线程/OP 判定等最小访问面；</li>
 *   <li>{@link V26McOps}：任务用到的 MC 调用（玩家/世界/方块/时间）；</li>
 *   <li>{@link V26Events}：把 NeoForge 事件翻译成 Yeow 事件；</li>
 *   <li>{@link V26Commands}：Brigadier 注册/派发/同步。</li>
 * </ul>
 *
 * <p><b>纯客户端不加载插件</b>：模组在客户端也会被加载（只是加入别人的服务器），但运行时**延迟到服务端
 * 生命周期事件**才创建——`RegisterCommandsEvent` / `ServerStartedEvent` / `ServerStoppingEvent` /
 * `ServerTickEvent` 只在**专用服务端或集成服务端**存在时触发。因此：
 * <ul>
 *   <li>纯客户端（无集成服务端）：上述事件一个都不会来，运行时（含插件扫描/加载）根本不会初始化；</li>
 *   <li>单人游戏 / 局域网开服：集成服务端启动时照常加载插件；</li>
 *   <li>退出世界 / 关服：`ServerStoppingEvent` 关闭并**丢弃**运行时，下次开服重建。</li>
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
    /** 延迟创建：纯客户端永远不会初始化（见类注释）。 */
    private volatile YeowRuntime runtime;

    private final ModContainer container;
    private final V26Commands commands = new V26Commands();
    private int tickCount;

    public YeowNeoForge(IEventBus modBus, ModContainer container) {
        instance = this;
        this.container = container;
        // 宿主日志（log4j2）：JUL → log4j，避免与 ConsoleAppender 抢 stdout 截断行
        Logging.install(new Log4jSink());
        if (FMLEnvironment.getDist() == Dist.CLIENT) {
            // 纯客户端只是加入别人的服务器：不建目录、不起线程、不扫插件，等集成/专用服务端事件
            Logging.logger().info(
                "client environment — Yeow runtime will initialize only when a server (integrated or dedicated) starts");
        }
        NeoForge.EVENT_BUS.addListener(this::onRegisterCommands);
        NeoForge.EVENT_BUS.addListener(this::onServerStarted);
        NeoForge.EVENT_BUS.addListener(this::onServerStopping);
        NeoForge.EVENT_BUS.addListener(this::onServerTick);
    }

    static YeowNeoForge instance() { return instance; }

    /** 当前服务端（未启动/已停止时为 null）；版本层适配器用它读 MC 状态。 */
    public static MinecraftServer server() { return server; }

    private static String versionOf(ModContainer c) {
        try { return c.getModInfo().getVersion().toString(); } catch (Exception e) { return null; }
    }

    /** 首次服务端生命周期事件时装配运行时（之后复用）。 */
    private YeowRuntime runtime() {
        var r = runtime;
        if (r != null) return r;
        synchronized (this) {
            if (runtime == null) runtime = createRuntime();
            return runtime;
        }
    }

    private YeowRuntime createRuntime() {
        var gameDir = FMLPaths.GAMEDIR.get();
        var cfg = new YeowConfig(gameDir.resolve(NeoForgePlatform.DATA_DIR).toFile());
        var mcOps = new V26McOps();
        var r = new YeowRuntime(cfg, gameDir, versionOf(container),
            new V26ServerAccess(), mcOps, new V26Events(), commands);
        // 自定义 Inventory 的点击事件需要事件桥：装配完成后注入
        mcOps.setEventSink(r.events());
        mcOps.setInstanceRegistry(r.core().instances());
        return r;
    }

    // ── 生命周期（全部只在服务端存在时触发） ─────────────────────────

    private void onRegisterCommands(RegisterCommandsEvent event) {
        commands.setDispatcher(event.getDispatcher());
        // 这是最早的服务端信号：此时才创建运行时（纯客户端不会到这里）
        runtime().onRegisterCommands();
    }

    private void onServerStarted(ServerStartedEvent event) {
        if (event.getServer() == null) {
            Logging.logger().warning("ServerStartedEvent without a server — plugins not loaded");
            return;
        }
        server = event.getServer();
        runtime().onServerStarted();
    }

    private void onServerStopping(ServerStoppingEvent event) {
        var r = runtime;
        try {
            if (r != null) r.onServerStopping();
        } finally {
            // 丢弃运行时：退出世界/关服后再次开服（含单人游戏重进）会重建
            runtime = null;
            server = null;
        }
    }

    private void onServerTick(ServerTickEvent.Post event) {
        var r = runtime;
        if (r == null) return;
        if (tickCount++ == 0) Logging.logger().info("server tick pump active");
        r.tick();
    }
}
