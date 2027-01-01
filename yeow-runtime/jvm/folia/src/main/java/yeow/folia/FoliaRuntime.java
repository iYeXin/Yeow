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
    private static final Logger LOG = Logger.getLogger("Yeow");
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

    @Override public void onGameThread(Runnable r) {
        // 停用阶段（服务器关闭 / 重载运行时）无法再注册调度任务（IllegalPluginAccessException）：
        // 此时**就地执行**——清理动作（退订事件、摘命令、丢弃句柄）都是数据结构操作，不需要区域上下文。
        // 此前的行为是抛异常 + 打一条 WARN，平台资源（事件订阅 / 命令表 / BossBar）留在原地未清理。
        if (!isEnabled()) {
            r.run();
            return;
        }
        Bukkit.getGlobalRegionScheduler().run(this, t -> r.run());
    }

    @Override
    public void purgePlatformResources(String pluginName) {
        // 命令表是全局结构、GUI/BossBar 释放需区域上下文；卸载与重载可能从非游戏线程发起
        //（见 PlatformHost#onGameThreadAndWait）。已在全局 tick 线程时就地执行。
        onGameThreadAndWait(() -> {
            // **先退订事件**再做破坏性清理（同 Paper）：关闭自定义容器会派发 inventoryClose，
            // 而插件正在被卸载/重载，投递只会让宿主线程在事件自旋里干等到超时。
            FoliaEventBridge.unsubscribeAll(pluginName);
            // 权限检查订阅同样按插件持有：不清理会让重载后的 `permission.subscribeCheck` 与旧回调串线
            FoliaPermissionBridge.unsubscribeAll(pluginName);
            FoliaCommandBridge.unregisterAll(pluginName);
            // GUI/BossBar 实例清理（Scoreboard 无归属，同 Paper 不清理）
            FoliaTasks.purgePlugin(pluginName);
        }, HOST_HOP_TIMEOUT_MS, "purge platform resources for " + pluginName);
    }

    @Override
    public void syncCommands() {
        onGameThreadAndWait(FoliaCommandBridge::syncCommands, HOST_HOP_TIMEOUT_MS, "sync command tree");
    }

    // 测试桥（默认关闭）：控制台命令在全局 tick 线程执行。
    @Override public boolean supportsConsoleCommands() { return true; }

    @Override public boolean dispatchConsoleCommand(String command) {
        final boolean[] result = new boolean[1];
        Runnable task = () -> {
            try {
                result[0] = Bukkit.dispatchCommand(Bukkit.getConsoleSender(), command);
            } catch (Throwable t) {
                LOG.warning("[Yeow] test bridge console command failed: " + t);
            }
        };
        if (isGameThread()) task.run(); else onGameThreadAndWait(task, HOST_HOP_TIMEOUT_MS, "test bridge console command");
        return result[0];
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
        // 插桩装配（与 Paper 对齐）：事件/补全耗时进 Profiler —— 缺这两处时 Folia 上
        // event.slow / event.timeout / tab.slow / tab.timeout 永不触发，/yeow profile 也没有事件/命令数据。
        FoliaEventBridge.setSink(core.profiler().sink());
        FoliaCommandBridge.setProfileSink(core.profiler().sink());
        core.scanPluginDirectory();
        registerYeowCommand();
        core.loadAllPlugins();
    }

    @Override public void onDisable() {
        core.shutdown();
        instance = null;
    }

    // ── /yeow 管理命令（逻辑在 core 的 AdminCommand；与 Paper 共用一份实现） ──

    private void registerYeowCommand() {
        var map = Bukkit.getCommandMap();
        if (map == null) {
            LOG.warning("[Yeow] command map unavailable - /yeow not registered");
            return;
        }
        var admin = new yeow.AdminCommand(core, getDataFolder(), this::syncCommands);
        var cmd = new org.bukkit.command.defaults.BukkitCommand("yeow") {
            @Override public boolean execute(org.bukkit.command.CommandSender s, String l, String[] a) {
                return admin.execute(senderOf(s), a);
            }

            @Override public java.util.List<String> tabComplete(org.bukkit.command.CommandSender s, String l, String[] a) {
                return admin.complete(senderOf(s), a);
            }
        };
        cmd.setDescription("Yeow plugin management");
        cmd.setUsage("/yeow <load|install|update|unload|uninstall|reload|profile|track>");
        cmd.setPermission("yeow.admin");
        map.register("yeow", cmd);
        // 与 FoliaCommandBridge 的插件命令注册对称：注册后立即同步建议树
        //（旧版客户端否则看不到 /yeow 的建议；Folia 的 syncCommands 内部会回到全局 tick 线程）
        syncCommands();
    }

    /** Bukkit 发送者 → 平台无关的 {@link yeow.AdminCommand.Sender}。 */
    private static yeow.AdminCommand.Sender senderOf(org.bukkit.command.CommandSender s) {
        return new yeow.AdminCommand.Sender() {
            @Override public boolean hasPermission(String node) { return s.hasPermission(node); }
            @Override public void sendMessage(String msg) { s.sendMessage(msg); }
        };
    }

    // ── debug 通道 command 节点（开发基准；仅开发模式开放，见 PluginThread） ──

    /** fill 指令的方块数上限（防手滑巨型区域），与 Paper 同值。 */
    private static final long MAX_FILL_BLOCKS = 1_000_000;
    /** debug command 超时（ms）：fill 等基准指令可能执行很久（百万方块级）。 */
    private static final long DEBUG_COMMAND_TIMEOUT_MS = 600_000;

    /**
     * debug 通道 command 节点（Paper 侧有同名实现，语义一致）。
     *
     * <p>Folia 的差异：世界修改**必须在拥有该区块的 region 线程**上做——按区块把 fill 区域分组，
     * 逐区块投递到 {@code RegionScheduler}，全部完成（或超时）后返回统计。调用方是插件 JS 线程
     * （dev 专用的一次性基准），因此这里同步等待；与 Paper 一样返回 {count, elapsedMs, blocksPerSec}。
     */
    @Override
    public Object debugCommand(com.google.gson.JsonObject p) {
        var cmd = p != null && p.has("cmd") ? p.get("cmd").getAsString() : "";
        if (!"fill".equals(cmd)) return java.util.Map.of("err", "unknown debug command: " + cmd);
        try {
            return fillBlocks(p);
        } catch (Exception e) {
            return java.util.Map.of("err", e.getMessage() != null ? e.getMessage() : e.toString());
        }
    }

    /** 性能基准 fill（Folia 版）：按区块分组后投递到各 region 线程执行。 */
    private Object fillBlocks(com.google.gson.JsonObject p) throws InterruptedException {
        var world = Bukkit.getWorld(p.get("world").getAsString());
        if (world == null) return java.util.Map.of("err", "world not found: " + p.get("world").getAsString());
        var mat = org.bukkit.Material.matchMaterial(p.get("type").getAsString());
        if (mat == null || !mat.isBlock()) {
            return java.util.Map.of("err", "invalid block type: " + p.get("type").getAsString());
        }
        int x1 = p.get("x1").getAsInt(), y1 = p.get("y1").getAsInt(), z1 = p.get("z1").getAsInt();
        int x2 = p.get("x2").getAsInt(), y2 = p.get("y2").getAsInt(), z2 = p.get("z2").getAsInt();
        if (x1 > x2) { int t = x1; x1 = x2; x2 = t; }
        if (y1 > y2) { int t = y1; y1 = y2; y2 = t; }
        if (z1 > z2) { int t = z1; z1 = z2; z2 = t; }
        long count = (long) (x2 - x1 + 1) * (y2 - y1 + 1) * (z2 - z1 + 1);
        if (count > MAX_FILL_BLOCKS) {
            return java.util.Map.of("err", "fill region too large: " + count + " > " + MAX_FILL_BLOCKS);
        }

        // 按所属区块分组（key = chunkX<<32 ^ chunkZ）
        var byChunk = new java.util.LinkedHashMap<Long, java.util.List<int[]>>();
        for (int x = x1; x <= x2; x++) {
            for (int y = y1; y <= y2; y++) {
                for (int z = z1; z <= z2; z++) {
                    long key = ((long) (x >> 4) << 32) ^ ((z >> 4) & 0xffffffffL);
                    byChunk.computeIfAbsent(key, k -> new java.util.ArrayList<>()).add(new int[]{x, y, z});
                }
            }
        }

        var latch = new java.util.concurrent.CountDownLatch(byChunk.size());
        var done = new java.util.concurrent.atomic.AtomicInteger();
        var failure = new java.util.concurrent.atomic.AtomicReference<String>();
        long start = System.nanoTime();
        for (var entry : byChunk.entrySet()) {
            int cx = (int) (entry.getKey() >> 32);
            int cz = (int) (long) entry.getKey();
            var blocks = entry.getValue();
            Bukkit.getRegionScheduler().run(this, world, cx, cz, t -> {
                try {
                    for (var b : blocks) {
                        world.getBlockAt(b[0], b[1], b[2]).setType(mat);
                        done.incrementAndGet();
                    }
                } catch (Exception e) {
                    failure.compareAndSet(null, e.getMessage() != null ? e.getMessage() : e.toString());
                } finally {
                    latch.countDown();
                }
            });
        }
        if (!latch.await(DEBUG_COMMAND_TIMEOUT_MS, java.util.concurrent.TimeUnit.MILLISECONDS)) {
            return java.util.Map.of("err", "fill timed out (" + DEBUG_COMMAND_TIMEOUT_MS + "ms, "
                + done.get() + "/" + count + " blocks)");
        }
        var err = failure.get();
        if (err != null) return java.util.Map.of("err", err);
        long elapsedNs = System.nanoTime() - start;
        double secs = elapsedNs / 1_000_000_000.0;
        return java.util.Map.of(
            "count", done.get(),
            "elapsedMs", elapsedNs / 1_000_000,
            "blocksPerSec", secs > 0 ? (long) (done.get() / secs) : 0L);
    }
}
