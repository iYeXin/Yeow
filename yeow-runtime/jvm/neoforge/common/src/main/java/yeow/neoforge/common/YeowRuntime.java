package yeow.neoforge.common;

import yeow.RuntimeCore;
import yeow.YeowConfig;

import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicReference;

/**
 * NeoForge 运行时门面（**平台中立**）：装配「平台桥 + 调度器 + 事件/权限/命令 + 任务表 + core」。
 *
 * <p>版本层做两件事，其余全部复用这里：
 * <ol>
 *   <li>提供 {@link ServerAccess} / {@link McOps} / {@link EventAdapter} / {@link CommandAdapter} 四个实现；</li>
 *   <li>在宿主生命周期里调用 {@link #onServerStarted()} / {@link #tick()} /
 *       {@link #onRegisterCommands()} / {@link #onServerStopping()}。</li>
 * </ol>
 */
public final class YeowRuntime {

    private final YeowConfig config;
    private final NeoForgePlatform platform;
    private final SchedulerCore scheduler;
    private final RuntimeCore core;
    private final EventDispatcher events;
    private final PermissionModel permissions;
    private final CommandBridge commands;
    private final TaskTable tasks;
    private final McOps ops;

    public YeowRuntime(YeowConfig config, Path gameDir, String runtimeVersion,
                       ServerAccess server, McOps ops,
                       EventAdapter eventAdapter, CommandAdapter commandAdapter) {
        this.config = config;
        // 任务表依赖 core（插件查找），core 又依赖 scheduler —— 用 holder 打断循环。
        var holder = new AtomicReference<TaskExecutor>();
        this.scheduler = new SchedulerCore(config, (type, params) -> holder.get().execute(type, params));
        this.platform = new NeoForgePlatform(gameDir, runtimeVersion, server);
        this.core = new RuntimeCore(platform, config, scheduler);
        this.events = new EventDispatcher(core::getPlugin, scheduler, eventAdapter);
        this.permissions = new PermissionModel(core::getPlugin, scheduler, server);
        this.commands = new CommandBridge(core, platform.dataFolder(), platform::syncCommands,
            core::getPlugin, scheduler, permissions, server, commandAdapter);
        this.ops = ops;
        this.tasks = new TaskTable(ops, events, permissions, commands);
        holder.set(tasks);

        // Profile 插桩（预警/自恢复/报告的数据源）
        scheduler.setProfileSink(core.profiler().sink());
        events.setSink(core.profiler().sink());
        commands.setSink(core.profiler().sink());
        events.setTimeoutMs(config.profileCallbackTimeoutEventMs());
        permissions.setTimeoutMs(config.profileCallbackTimeoutEventMs());
        commands.setTimeoutMs(config.profileCallbackTimeoutTabCompleteMs());

        // 插件卸载/重载时清理平台侧订阅
        platform.bindPurge(this::purge);
        Logging.logger().info("NeoForge runtime wired — data dir " + platform.dataFolder().getAbsolutePath());
    }

    // ── 生命周期（版本层调用） ─────────────────────────────────────

    /** 服务端就绪：启动 core（服务/调度器）→ 扫描 `<gameDir>/yeow/*.yeow.zip` → 统一发 LOAD。 */
    public void onServerStarted() {
        core.start();
        core.scanPluginDirectory();
        core.loadAllPlugins();
        Logging.logger().info("ready — " + core.realPluginNames().size() + " plugin(s) loaded");
    }

    /** 服务端停止：关闭 core（插件线程/调度器/服务）。 */
    public void onServerStopping() {
        try { core.shutdown(); } catch (Exception e) { Logging.logger().warning("shutdown error: " + e.getMessage()); }
        Logging.logger().info("stopped");
    }

    /** 命令注册阶段：注册 `/yeow`（插件命令随后由插件经 `command.register` 自行注册）。 */
    public void onRegisterCommands() {
        commands.registerAdmin();
    }

    /** 每个服务端 tick 调用（版本层的 `ServerTickEvent.Post`）。 */
    public void tick() {
        scheduler.tick();
    }

    /** 插件卸载/重载：退订事件与权限检查、摘掉它注册的命令。 */
    private void purge(String pluginName) {
        events.unsubscribeAll(pluginName);
        permissions.unsubscribeAll(pluginName);
        commands.unregisterAll(pluginName);
        ops.invDestroyAllOf(pluginName);
        ops.bossbarDestroyAllOf(pluginName);
        Logging.logger().info("purged platform resources for " + pluginName);
    }

    // ── 访问器 ─────────────────────────────────────────────────────

    public RuntimeCore core() { return core; }

    public SchedulerCore scheduler() { return scheduler; }

    public EventDispatcher events() { return events; }

    public PermissionModel permissions() { return permissions; }

    public CommandBridge commands() { return commands; }

    public YeowConfig config() { return config; }

    /** 供诊断（未实现任务列表等）。 */
    public TaskTable tasks() { return tasks; }
}


