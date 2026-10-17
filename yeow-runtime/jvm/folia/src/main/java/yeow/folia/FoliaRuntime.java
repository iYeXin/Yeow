package yeow.folia;

import org.bukkit.Bukkit;
import org.bukkit.plugin.java.JavaPlugin;
import yeow.PlatformHost;
import yeow.RuntimeCore;
import yeow.YeowConfig;

import java.io.File;
import java.util.logging.Logger;

/**
 * Folia 平台适配层（实验性）。与 Paper 的差异：
 * - 无全局主线程：任务经 region/entity/global 调度器投递（FoliaScheduler）
 * - 事件桥在 region 线程自旋 pump（FoliaEventBridge）
 * - 任务执行器独立实现（FoliaTasks），不与 Paper 共享
 */
public class FoliaRuntime extends JavaPlugin implements PlatformHost {
    private static FoliaRuntime instance;
    private RuntimeCore core;
    private FoliaScheduler scheduler;

    public static FoliaRuntime inst() { return instance; }

    // ── PlatformHost ────────────────────────────────────────────────

    // 根 logger（非插件 getLogger()）：控制台输出不带 [Yeow] 前缀，与拆分前一致
    @Override public Logger logger() { return Bukkit.getLogger(); }
    @Override public String minecraftVersion() { return Bukkit.getMinecraftVersion(); }
    @Override public String runtimeVersion() { return getDescription() != null ? getDescription().getVersion() : null; }
    @Override public String platformName() { return "folia"; }
    @Override public File dataFolder() { return getDataFolder(); }
    @Override public boolean isGameThread() { return Bukkit.isGlobalTickThread(); }
    @Override public void onGameThread(Runnable r) { Bukkit.getGlobalRegionScheduler().run(this, t -> r.run()); }

    @Override
    public void purgePlatformResources(String pluginName) {
        // 命令表是全局结构、GUI/BossBar 释放需区域上下文；卸载与重载可能从非游戏线程发起
        //（见 PlatformHost#onGameThreadAndWait）。已在全局 tick 线程时就地执行。
        onGameThreadAndWait(() -> {
            // **先退订事件**再做破坏性清理（同 Paper）：关闭自定义容器会派发 inventoryClose，
            // 而插件正在被卸载/重载，投递只会让宿主线程在事件自旋里干等到超时。
            FoliaEventBridge.unsubscribeAll(pluginName);
            FoliaCommandBridge.unregisterAll(pluginName);
            // GUI/BossBar 实例清理（Scoreboard 无归属，同 Paper 不清理）
            FoliaTasks.purgePlugin(pluginName);
        }, HOST_HOP_TIMEOUT_MS, "purge platform resources for " + pluginName);
    }

    @Override
    public void syncCommands() {
        onGameThreadAndWait(FoliaCommandBridge::syncCommands, HOST_HOP_TIMEOUT_MS, "sync command tree");
    }

    /** 宿主线程 hop 的等待上限：需长于事件自旋的最坏情况（事件超时默认 5s），避免误判为失败。 */
    private static final long HOST_HOP_TIMEOUT_MS = 10_000;

    // ── 访问入口 ────────────────────────────────────────────────────

    public RuntimeCore core() { return core; }
    public FoliaScheduler getScheduler() { return scheduler; }

    // ── 生命周期 ────────────────────────────────────────────────────

    @Override public void onLoad() {
        instance = this;
        // Folia 平台专用配置（folia: section：调度预算/in-flight/空闲阻塞等待）
        var cfg = new YeowConfig(getDataFolder(), true);
        this.scheduler = new FoliaScheduler(cfg, this);
        this.core = new RuntimeCore(this, cfg, scheduler);
        scheduler.setProfileSink(core.profiler().sink());
    }

    @Override public void onEnable() {
        core.start();
        FoliaTasks.init(scheduler);
        // 句柄实例注册表装配：BossBar/自定义 Inventory 的 JS GC 自动回收（与 Paper 对齐）
        FoliaTasks.setInstances(core.instances());
        FoliaEventBridge.init(this, scheduler);
        FoliaCommandBridge.init(this, scheduler);
        FoliaCommandBridge.setTimeoutMs(core.config().profileCallbackTimeoutTabCompleteMs());
        core.scanPluginDirectory();
        core.loadAllPlugins();
    }

    @Override public void onDisable() {
        core.shutdown();
        instance = null;
    }
}
