package yeow.neoforge;

import net.minecraft.server.MinecraftServer;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.RegisterCommandsEvent;
import net.neoforged.neoforge.event.server.ServerStartedEvent;
import net.neoforged.neoforge.event.server.ServerStoppingEvent;
import net.neoforged.neoforge.event.tick.ServerTickEvent;
import yeow.RuntimeCore;
import yeow.YeowConfig;

/**
 * Yeow NeoForge 运行时（概念验证，仅服务端；Minecraft 26.1 / NeoForge 26.1.2.x）。
 *
 * <p>结构对齐 Paper/Folia：本包只做**平台适配**（生命周期、调度器、任务、事件、命令、数据目录），
 * 引擎逻辑全部在平台无关的 {@code yeow-runtime-core}（{@link RuntimeCore}）。
 *
 * <p>与 Bukkit 系的关键差异（见 README）：
 * <ul>
 *   <li><b>没有插件管理器</b>：模组由 FML 加载；Yeow 的「插件包」是 {@code .yeow.zip}，由本模组扫描
 *       {@code <gameDir>/yeow/} 后用 core 直接加载（一个 Yeow 插件 = 一个 JS 线程，与模组加载无关）；</li>
 *   <li><b>没有主线程 tick 定时器</b>：用 {@code ServerTickEvent.Post} 驱动调度器 pump；</li>
 *   <li><b>没有权限系统</b>：命令用 OP 判定，插件侧 {@code permission.*} 通道暂为无操作；</li>
 *   <li><b>没有 Bukkit 事件</b>：把 3 个 NeoForge 事件桥接成 Yeow 的 camelCase 键
 *       （{@code playerJoin} / {@code playerQuit} / {@code blockBreak}）。</li>
 * </ul>
 *
 * <p>生命周期：构造（FML 发现 @Mod）→ {@code ServerStartedEvent}（core.start + 扫描插件 + 发 LOAD）
 * → 每 tick（调度器）→ {@code ServerStoppingEvent}（core.shutdown）。
 */
@Mod("yeow")
public final class YeowNeoForge {
    public static final String MOD_ID = "yeow";

    private static volatile YeowNeoForge instance;
    private static volatile MinecraftServer server;

    private final ModContainer container;
    private final NeoForgeHost host;
    private final YeowConfig config;
    private final NeoForgeScheduler scheduler;
    private final NeoForgeEventBridge events;
    private final NeoForgePermissionBridge permissions;
    private final RuntimeCore core;
    private volatile NeoForgeCommandBridge commands;
    /** 首个 tick 的存活信号（tick 泵是否真的在跑；只在启动时打一行）。 */
    private int tickCount;

    public YeowNeoForge(IEventBus modBus, ModContainer container) {
        instance = this;
        this.container = container;
        this.host = new NeoForgeHost(container);
        this.config = new YeowConfig(host.dataFolder());
        this.scheduler = new NeoForgeScheduler(config);
        this.events = new NeoForgeEventBridge(this);
        this.permissions = new NeoForgePermissionBridge(this);
        this.core = new RuntimeCore(host, config, scheduler);
        this.scheduler.setProfileSink(core.profiler().sink());
        this.events.setSink(core.profiler().sink());
        this.events.setTimeoutMs(config.profileCallbackTimeoutEventMs());
        this.host.bind(this::purgePlatformResources, this::syncCommands);

        NeoForge.EVENT_BUS.addListener(this::onServerStarted);
        NeoForge.EVENT_BUS.addListener(this::onServerStopping);
        NeoForge.EVENT_BUS.addListener(this::onServerTick);
        NeoForge.EVENT_BUS.addListener(this::onRegisterCommands);

        host.logger().info("Yeow NeoForge runtime loaded (PoC) — data dir " + host.dataFolder().getAbsolutePath());
    }

    // ── 静态访问（任务/事件桥/命令桥使用）──────────────────────────

    static YeowNeoForge instance() { return instance; }

    static MinecraftServer server() { return server; }

    RuntimeCore core() { return core; }

    NeoForgeScheduler scheduler() { return scheduler; }

    NeoForgeEventBridge events() { return events; }

    NeoForgePermissionBridge permissions() { return permissions; }

    NeoForgeHost host() { return host; }

    NeoForgeCommandBridge commands() {
        var c = commands;
        if (c == null) {
            synchronized (this) {
                if (commands == null) commands = new NeoForgeCommandBridge(this);
                c = commands;
            }
        }
        return c;
    }

    // ── 生命周期 ───────────────────────────────────────────────────

    private void onServerStarted(ServerStartedEvent event) {
        server = event.getServer();
        host.attach(server);
        core.start();
        // 扫描 <gameDir>/yeow/*.yeow.zip；随后统一发 LOAD（与 Paper 的启动顺序一致：
        // 先注册全部实体，等调度器开始 tick 后再让插件执行 onLoad 的异步部分）
        core.scanPluginDirectory();
        core.loadAllPlugins();
        host.logger().info("ready — " + core.realPluginNames().size() + " plugin(s) loaded");
    }

    private void onServerStopping(ServerStoppingEvent event) {
        try { core.shutdown(); } catch (Exception e) { host.logger().warning("shutdown error: " + e.getMessage()); }
        host.attach(null);
        server = null;
        host.logger().info("stopped");
    }

    private void onServerTick(ServerTickEvent.Post event) {
        if (tickCount++ == 0) host.logger().info("server tick pump active");
        scheduler.tick();
    }

    private void onRegisterCommands(RegisterCommandsEvent event) {
        var bridge = commands();
        bridge.setProfileSink(core.profiler().sink());
        bridge.setTimeoutMs(config.profileCallbackTimeoutTabCompleteMs());
        bridge.registerAdmin(event.getDispatcher());
        // 插件命令由插件加载后经 command.register 注册；这里同步一次让客户端先看到 /yeow
        syncCommands();
    }

    // ── PlatformHost 回调 ─────────────────────────────────────────

    /** 插件卸载/重载：退订事件与权限检查、摘掉它注册的命令（core 已清理调度队列）。 */
    private void purgePlatformResources(String pluginName) {
        events.unsubscribeAll(pluginName);
        permissions.unsubscribeAll(pluginName);
        try { commands().unregisterAll(pluginName); } catch (Exception ignored) { }
        host.logger().info("purged platform resources for " + pluginName);
    }

    /** 命令树变更后同步给在线玩家（由 core 的 AdminCommand / reload 调用，可能在任意线程）。 */
    void syncCommands() {
        host.onGameThread(() -> {
            if (server != null) commands().sync(server);
        });
    }
}


