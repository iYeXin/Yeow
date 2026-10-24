package yeow.folia;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import org.bukkit.Bukkit;
import yeow.TaskScheduler;
import yeow.YeowConfig;
import yeow.profile.instrumentation.ProfileSink;
import yeow.profile.instrumentation.TaskMetric;
import yeow.profile.instrumentation.TaskPriority;
import yeow.profile.instrumentation.TickMetric;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.function.Consumer;
import java.util.logging.Logger;

/**
 * Folia 平台调度器（实验性）：**非阻塞调度器 + 区域驻留 + 迁移**。
 *
 * 设计要点（详见 yeow-doc-website/docs/cn/advanced/folia.md）：
 * - **无独立线程**：调度循环（dispatch cycle）作为任务驻留在某 region 线程上运行，
 *   队列空/预算尽/in-flight 满时退出，由新提交（submit）/完成回调（wake）唤醒
 * - **非阻塞投递**：取到任务立即投递，**绝不等待结果**——目标在驻留区域就地执行
 *   （微秒级），在其他 region 经 Folia 调度器异步执行（区域并行，受 in-flight 上限约束）
 * - **预算**：每 50ms 窗口内调度器活跃的**物理时间**（now - windowStart）超过预算
 *   （复用 tick-budget-ms）即停止投递，窗口滚动后 delayed 恢复。不计各任务耗时累加，
 *   对并行执行友好
 * - **迁移**：连续 migration-threshold（默认 2）个非本区域任务 → **让出驻留标记**（schedRegion=null，不主动让位，
 *   等待下一个任务抢占）——A/B 路径执行前都尝试抢占标记（热点跟随最近任务目标）；
 *   实体下线/世界卸载的过期驻留权自动清理
 * - **事件/补全模式**：计数非零时 cycle 退出；事件线程作为临时调度器（drainForPlugins：
 *   不迁移、只取本事件订阅插件的任务（纯 L 方案，依据是插件 JS 单线程支点）；其他插件
 *   任务等待事件结束后的 cycle 恢复（延迟有界 ≤ 事件超时）
 * - **优先级**：取件规则 = 始终优先更高优先级（HIGH → NORMAL → LOW，各池 FIFO）；
 *   高频 NORMAL 经**提交时自动降级**为 LOW（Paper 同款滑动窗口，防交互洪泛）；
 *   **LOW 饿死保护**：LOW 池非空且超过 LOW_STARVATION_GUARD_NS（1s）未取过 LOW 时
 *   强制取一个 LOW（严格优先级下 HIGH/NORMAL 洪泛会无限饿死 LOW——Paper 有比例保护，
 *   这里用轻量轮转补偿，不引入每插件配额）
 * - **投递兜底**：非阻塞投递带 5s 超时回收（region 调度器无 retired 回调，防 in-flight
 *   泄漏导致调度器停摆）；**排队超时保护**：同步任务在池中等待超过 JS 侧
 *   task-sync-timeout（10s）后调用方已放弃——取件与周期扫描对其补 err 并移除
 *   （幽灵执行防护的最后一段：调用方收到超时错误后任务不得再执行）
 * - **卸载清理**：purgePluginTasks 除清空池外，**同时取消该插件在途投递**
 *   （cancel + 补 err + 回收 in-flight）——插件卸载后其世界副作用不再落地
 *
 * 调度器**对任务类型零认知**，每个任务类型只提供三件事（FoliaTasks，家族共享实现）：
 * <ul>
 *   <li>{@code ownedHere(params)} — 当前线程归属（直接基于原始参数，不经 key 反推）</li>
 *   <li>{@code getScheduler(params)} — 目标调度句柄（marker 驻留标记 + run 惰性调度闭包）</li>
 *   <li>{@code execute(params)} — 任务本体</li>
 * </ul>
 * 处理流程（{@link #processTask}）：ownedHere → true：就地执行；false：经 getScheduler().run
 * 投递（B 路径，目标线程执行）。**连续两次非本区域任务 → 让出驻留标记**（不主动让位，
 * 等待下一个任务抢占）；B 路径/A 路径执行前都尝试抢占标记（热点跟随最近任务目标）。
 */
public class FoliaScheduler implements TaskScheduler {
    private static final Logger LOG = Logger.getLogger("Yeow");
    static final Gson gson = new Gson();

    // ── 常量 ────────────────────────────────────────────────────────
    /** 预算窗口（50ms）：folia.tick-budget-ms 为该窗口内调度器活跃的物理时间上限。 */
    private static final long BUDGET_WINDOW_NS = 50_000_000L;
    /** 事件/补全自旋每轮最多执行的任务数：事件响应延迟敏感，其他插件积压不得拖慢 latch 检查。 */
    private static final int SPIN_DRAIN_BUDGET = 64;

    /** 投递超时兜底：100 ticks = 5s（低于 JS 侧 task-sync-timeout 10s，兜底错误先于调用方超时浮出）。 */
    private static final long DISPATCH_TIMEOUT_TICKS = 100;
    private static final long DISPATCH_TIMEOUT_NS = DISPATCH_TIMEOUT_TICKS * 50_000_000L;
    /** 在途投递超时扫描间隔：每 20 tick（1s）扫一次 → 超时实际触发于 5-6s。 */
    private static final int SWEEP_INTERVAL_TICKS = 20;
    /** 看门狗阈值：1s。正常 cycle 活动间隔远小于此（park ≤2ms、预算 20ms）；长任务误触发无害（恢复投递与在跑 cycle 同一线程串行）。 */
    private static final long CYCLE_STALE_NS = 1_000_000_000L;
    private static final long LOW_QUEUE_WARN_INTERVAL_MS = 60_000;
    private static final long LOW_QUEUE_WARN_THRESHOLD = 100_000;
    /** LOW 饿死保护间隔：LOW 池非空且距上次取 LOW 超过该间隔时，强制优先取一个 LOW。 */
    private static final long LOW_STARVATION_GUARD_NS = 1_000_000_000L;
    /** 调试日志开关（-Dyeow.debug.sched=true）：cycle 启停/迁移/锚定序列，用于定位调度退化。 */
    private static final boolean DBG = "true".equals(System.getProperty("yeow.debug.sched"));

    private final ConcurrentLinkedQueue<PendingTask> highPool = new ConcurrentLinkedQueue<>();
    private final ConcurrentLinkedQueue<PendingTask> normalPool = new ConcurrentLinkedQueue<>();
    private final ConcurrentLinkedQueue<PendingTask> lowPool = new ConcurrentLinkedQueue<>();

    private final YeowConfig config;
    private final FoliaRuntime runtime;

    /** 调度循环互斥 + 状态保护（防双 cycle、迁移原子性、唤醒竞态）。 */
    private final Object cycleLock = new Object();
    private volatile boolean cycleRunning = false;
    /** 调度器驻留区域目标 key（"uuid:x"/"world:y"/null=无主可争抢）。 */
    private volatile String schedRegion = null;
    /** cycle 世代号：每次 dispatchCycle 实际启动时自增（cycleLock 保护）。 */
    private long cycleEpoch = 0;
    /** 当前生效的 cycle 世代；-1 = 无。旧循环的 finishCycle 只有世代匹配时才能收尾。 */
    private long activeCycleEpoch = -1;
    /** 已投递未完成的任务数（就地执行不占用）。 */
    private final java.util.concurrent.atomic.AtomicInteger inflight = new java.util.concurrent.atomic.AtomicInteger();
    /** 预算窗口起点（物理时间）。 */
    private volatile long windowStart = System.nanoTime();
    private final int maxInflight;
    /** 空闲阻塞等待上限（ns，folia.scheduler-idle-wait-us；队列空时 park 而非忙等）。 */
    private final long idleWaitNs;
    private final long budgetNs;

    /** 事件/补全模式计数：非零时通用调度器暂停，事件线程作为临时调度器。 */
    private final java.util.concurrent.atomic.AtomicInteger eventModeCount = new java.util.concurrent.atomic.AtomicInteger();
    /** 队列取任务互斥锁：事件线程按插件扫描 与 通用 poll / purge 互斥。 */
    private final Object queueLock = new Object();
    /** NORMAL 高频任务自动降级（Paper 同款滑动窗口，提交时判定）。 */
    private final TaskFrequencyTracker freqTracker;
    /** 热点迁移阈值（连续非本区域任务数，folia.migration-threshold，默认 2）。 */
    private final int migrationThreshold;
    /** 预算尽 pending 重启标记（cycle 保持占位；每 tick 定时任务在下一个 tick 边界重启）。 */
    private volatile boolean pendingRestart = false;
    /** 每 tick 重启定时任务句柄（start 注册，shutdown 取消）。 */
    private volatile io.papermc.paper.threadedregions.scheduler.ScheduledTask restartTickTask;
    /** 在途投递注册表（**core 任务 id** → 投递时刻/任务信息/完成回调；周期任务粗粒度扫描超时，替代每投递一个定时器）。 */
    private final ConcurrentHashMap<Long, InflightEntry> inflights = new ConcurrentHashMap<>();
    /** cycle 最近一次活跃时刻（循环顶每轮更新；看门狗判定 cycle 意外消失）。 */
    private volatile long cycleLastActiveNs = System.nanoTime();
    /** 看门狗上次恢复动作时刻（防重复重启风暴）。 */
    private volatile long lastCycleRecoveryNs = 0;
    /** 在途投递超时扫描计数（每 SWEEP_INTERVAL_TICKS tick 扫一次）。 */
    private int sweepTickCounter = 0;

    /**
     * 在途投递条目。cancel 在投递后填入（FoliaTasks 各投递函数返回的取消动作）——
     * 超时回收/插件卸载时先取消目标任务（防幽灵执行：调用方已收到超时错误/插件已卸载，
     * 任务不得再执行），再补 err + 回收 in-flight。
     */
    /**
     * 投递守卫：用**原子状态**裁决"谁执行"，因此不再需要 cancel、也不需要论证线程归属。
     *
     * <pre>
     *   PENDING --(Folia 副本 tryStart)--> RUNNING     副本正常执行
     *   PENDING --(事件线程 tryReclaim)--> RECLAIMED   副本醒来直接返回，结果也被丢弃
     * </pre>
     * 只有 CAS 成功的一方能执行任务体 ⇒ **重复执行在构造上不可能**。
     */
    static final class GuardedFinish implements java.util.function.Consumer<Object> {
        static final int PENDING = 0;
        static final int RUNNING = 1;
        static final int RECLAIMED = 2;

        final java.util.concurrent.atomic.AtomicInteger state = new java.util.concurrent.atomic.AtomicInteger(PENDING);
        final java.util.function.Consumer<Object> delegate;

        GuardedFinish(java.util.function.Consumer<Object> delegate) { this.delegate = delegate; }

        /** Folia 副本执行任务体之前调用：抢到执行权才执行。 */
        boolean tryStart() { return state.compareAndSet(PENDING, RUNNING); }

        /** 回收方调用：仅当仍处 PENDING（尚未开始执行）才允许抢回。 */
        public boolean tryReclaim() { return state.compareAndSet(PENDING, RECLAIMED); }

        public boolean isReclaimed() { return state.get() == RECLAIMED; }

        /** 副本交付结果：已被回收则作废（结果由回收方通过正常路径交付）。 */
        @Override public void accept(Object result) { if (isReclaimed()) return; delegate.accept(result); }
    }

    /** in-flight 条目：任务本体 + 投递守卫 + 幂等的完成/释放开关。表键 = `task.id()`（core 任务 id）。 */
    static final class InflightEntry {
        final PendingTask task;
        final long dispatchedAtNs;
        final String taskType;
        final String marker;
        final String pluginName;
        /** 与投递副本共享的守卫（执行权裁决 + 结果作废）。 */
        final GuardedFinish guard;
        /** 完成开关：正常完成 / 超时兜底 / 回收执行，结果只交付一次。 */
        final java.util.concurrent.atomic.AtomicBoolean done;
        /** 释放开关：移表 + 归还 in-flight 名额**只做一次**（回收与完成路径可能并发）。由构造器注入。 */
        final java.util.concurrent.atomic.AtomicBoolean releasedRef;
        final java.util.function.Consumer<Object> finish;
        volatile Runnable cancel;

        InflightEntry(PendingTask task, String marker, java.util.concurrent.atomic.AtomicBoolean done,
                      java.util.function.Consumer<Object> finish, GuardedFinish guard,
                      java.util.concurrent.atomic.AtomicBoolean releasedRef) {
            this.task = task;
            this.dispatchedAtNs = System.nanoTime();
            this.taskType = task.taskType();
            this.marker = marker;
            this.pluginName = task.pluginName();
            this.done = done;
            this.finish = finish;
            this.guard = guard;
            this.releasedRef = releasedRef;
        }
    }

    private volatile ProfileSink sink;
    /** 本 tick 已执行任务的耗时合计（ns，跨区域并行执行；tick 边界上报后清零）。 */
    private final java.util.concurrent.atomic.LongAdder activeNs = new java.util.concurrent.atomic.LongAdder();
    private long lastLowQueueWarnMs;

    private volatile boolean running = false;

    /** 同步任务队列等待超时（ns，JS 侧 future.get 同值）：超过后调用方已放弃，取件/扫描时补 err 并移除。 */
    private final long syncTimeoutNs;
    /** 上次从 LOW 池取任务时刻（LOW 饿死保护用）。 */
    private volatile long lastLowPickNs = System.nanoTime();

    record PendingTask(long id, String taskType, JsonObject params, CompletableFuture<Object> future, Consumer<Object> callback, Priority priority, String pluginName, long enqueuedAtNs) {
        boolean isAsync() { return callback != null; }
    }

    public FoliaScheduler(YeowConfig config, FoliaRuntime runtime) {
        this.config = config;
        this.runtime = runtime;
        this.maxInflight = config.maxInflight();
        this.idleWaitNs = config.schedulerIdleWaitUs() * 1000L;
        this.budgetNs = config.tickBudgetNs();
        this.syncTimeoutNs = config.taskSyncTimeoutMs() * 1_000_000L;
        this.freqTracker = new TaskFrequencyTracker(config.demoteThreshold());
        this.migrationThreshold = Math.max(1, config.migrationThreshold());
    }

    public void setProfileSink(ProfileSink s) { this.sink = s; }

    /** 宿主运行时引用（FoliaTasks 的投递闭包需要 plugin 参数）。 */
    FoliaRuntime runtime() { return runtime; }

    @Override public void start() {
        running = true;
        activeNs.reset();
        // 每 tick 定时任务（全局 region），职责四合一（均借用 Folia 调度器任务，无独立线程）：
        //   ① 预算尽 pending 的 cycle 在**下一个 tick 边界**重启（等待 ≈ 窗口剩余，典型 ~30ms）
        //   ② 看门狗：cycleRunning=true 但超阈值无活动（启动投递丢失/意外消失）→ 强制重启
        //   ③ 粗粒度扫描在途投递超时（替代每投递一个 runDelayed 定时器）
        //   ④ Profiler 插桩（tick 耗时/队列深度——预警与自恢复的时间源，见 tickInstrumentation）
        // **重叠安全性（不变量链）**：pendingRestart 仅在 finishCycle（cycle 循环 finally）置位，
        // 而循环绝不在任务执行中途退出——长任务（如 50ms）期间 pendingRestart 恒 false，定时任务必然
        // no-op；重启经 runCycleOn 投递到下一个 task phase，旧 cycle 线程早已回到区域 tick 循环。
        restartTickTask = Bukkit.getGlobalRegionScheduler().runAtFixedRate(runtime, t -> {
            if (pendingRestart && running) {
                pendingRestart = false;
                runCycleOn(schedRegion);
            } else if (running && cycleRunning && !queueEmpty()
                    && System.nanoTime() - cycleLastActiveNs > CYCLE_STALE_NS
                    && System.nanoTime() - lastCycleRecoveryNs > CYCLE_STALE_NS) {
                // 看门狗：cycle 应运行但超阈值无活动（region 调度器投递被静默丢弃等）→ 强制重启。
                // 长任务误触发无害：恢复投递与在跑 cycle 在同一 region 线程上串行执行，收敛；
                // 若恢复 cycle 抢先启动，它将认领新世代，旧循环的 finishCycle 不再覆盖状态。
                lastCycleRecoveryNs = System.nanoTime();
                if (DBG) LOG.warning("[sched] cycle stalled, force restart region=" + schedRegion);
                runCycleOn(schedRegion);
            }
            // ③ 粗粒度扫描：在途投递超时（每 SWEEP_INTERVAL_TICKS tick 一次）+ 池中排队超时的同步任务
            if (++sweepTickCounter >= SWEEP_INTERVAL_TICKS) {
                sweepTickCounter = 0;
                sweepInflights();
                sweepStaleQueued();
            }
            // ④ 插桩：把本 tick 的任务执行时间与队列深度交给 Profiler（预警/自恢复/报告的时间源）
            tickInstrumentation();
        }, 1, 1);
    }

    @Override public void shutdown() {
        running = false;
        activeNs.reset();
        pendingRestart = false;
        if (restartTickTask != null) {
            try { restartTickTask.cancel(); } catch (Exception ignored) {}
            restartTickTask = null;
        }
        inflights.clear();
        synchronized (cycleLock) {
            cycleRunning = false;
            activeCycleEpoch = -1;
            schedRegion = null;
            cycleLock.notifyAll();
        }
    }

    // ── 提交 ───────────────────────────────────────────────────────

    @Override
    public void submitGameSync(long taskId, String taskType, JsonObject params, CompletableFuture<Object> future, Priority priority, String pluginName) {
        submit(taskId, taskType, params, future, null, priority, pluginName);
    }

    @Override
    public void submitGameAsync(long taskId, String taskType, JsonObject params, Consumer<Object> callback, Priority priority, String pluginName) {
        submit(taskId, taskType, params, null, callback, priority, pluginName);
    }

    /** 入队 + 唤醒（驻留标记由 FoliaTasks.getScheduler 计算——纯字符串，任意线程可算）。 */
    private void submit(long taskId, String taskType, JsonObject params, CompletableFuture<Object> future, Consumer<Object> callback, Priority priority, String pluginName) {
        var effective = effectivePriority(priority, pluginName, taskType);
        pool(effective).add(new PendingTask(taskId, taskType, params, future, callback, effective, pluginName, System.nanoTime()));
        wake(FoliaTasks.getScheduler(taskType, params).marker());
    }

    /**
     * 提交时自动降级（Paper 同款）：NORMAL 任务调用频率超过 demote-threshold（默认 200 次/秒）
     * 即降为 LOW——高频批量任务不挤占交互，频率回落后自然恢复。仅影响提交行为，入队后不变。
     */
    private Priority effectivePriority(Priority priority, String pluginName, String taskType) {
        if (!config.autoDemote() || priority != Priority.NORMAL || pluginName == null) return priority;
        if (freqTracker.shouldDemote(pluginName, taskType)) return Priority.LOW;
        return priority;
    }

    private ConcurrentLinkedQueue<PendingTask> pool(Priority p) {
        return switch (p) { case HIGH -> highPool; case LOW -> lowPool; default -> normalPool; };
    }

    // ── 唤醒与调度循环 ─────────────────────────────────────────────

    /**
     * 唤醒调度循环（submit / 任务完成回调 / 事件模式结束调用）。
     * **只有非全局目标能抢占驻留权**（schedRegion 无主时）——全局任务只触发全局瞬态
     * （runCycleOn(null)），避免 GLOBAL 污染驻留导致所有任务走投递。
     */
    private void wake(String target) {
        String toRun;
        synchronized (cycleLock) {
            cycleLock.notifyAll(); // 唤醒空闲 park 的调度循环（所有提前返回路径都要唤醒）
            if (!running || cycleRunning || eventModeCount.get() > 0) return;
            if (schedRegion == null && target != null && !TargetKey.isGlobal(target)) {
                schedRegion = target; // 争抢驻留权（区域任务）
                if (DBG) LOG.info("[sched] claim region=" + target);
            }
            cycleRunning = true;
            toRun = schedRegion; // null → 全局瞬态（仅剩全局任务时）
        }
        runCycleOn(toRun);
    }

    /**
     * 投递调度循环到驻留区域线程。
     * - world 目标：解析（注册表查询）与投递（region 调度器）均线程安全，**直接在当前线程
     *   完成，无需全局线程中转**（省一跳）；实体引用解析受 AsyncCatcher 约束，才需全局线程
     * - 解析失败：清掉过期驻留权（实体已下线/世界已卸载）——否则每次 cycle 启动
     *   都白付一次失败解析 + 全局瞬态，且新热点无法抢占（wake 只在 schedRegion==null 时抢占）
     * - null/GLOBAL → 全局瞬态（驻留标记无主或全局目标）
     */
    private void runCycleOn(String region) {
        Runnable global = () -> Bukkit.getGlobalRegionScheduler().run(runtime, t -> dispatchCycle());
        if (TargetKey.isGlobal(region)) { global.run(); return; }
        if (region.startsWith(TargetKey.WORLD_PREFIX)) {
            // world 目标：免全局跳（getWorld 是注册表查询；region 调度器投递任意线程可调）
            try {
                var w = TargetKey.resolveWorld(region);
                if (w != null) {
                    var c = TargetKey.chunkCoords(region);
                    Bukkit.getRegionScheduler().run(runtime, w, c[0], c[1], t -> dispatchCycle());
                    return;
                }
            } catch (Exception ignored) {}
            clearStaleResidency(region);
            global.run();
            return;
        }
        // uuid 目标：实体引用只能在 owned/全局 region 线程解析（AsyncCatcher 约束）
        Bukkit.getGlobalRegionScheduler().run(runtime, t -> {
            try {
                var entity = TargetKey.resolveEntity(region);
                if (entity != null) {
                    entity.getScheduler().run(runtime, t2 -> dispatchCycle(),
                        () -> { /* retired：回退全局瞬态 */ global.run(); });
                    return;
                }
            } catch (Exception ignored) {}
            clearStaleResidency(region);
            global.run();
        });
    }

    /** 解析失败：实体/世界已不存在——清除过期驻留权（仅当未被并发抢占时才清）。 */
    private void clearStaleResidency(String region) {
        synchronized (cycleLock) {
            if (region.equals(schedRegion)) schedRegion = null;
        }
    }

    /**
     * 调度循环（驻留区域线程上运行）：**队列非空时持续处理**，
     * **队列空后阻塞等待 idleWaitNs**（folia.scheduler-idle-wait-us，park 而非忙等）——
     * 新任务经 wake() notifyAll 提前唤醒，仍空才退出，由 wake / delayed 恢复。
     * 预算（folia.tick-budget-ms / 50ms 窗口，物理时间）防止常驻饿死区域。
     * 驻留让出：**连续 migration-threshold 个（默认 2）非本区域任务（ownedHere=false）
     * → 让出驻留标记**（不主动让位，等待下一个任务的抢占）；任务处理统一走 {@link #processTask}。
     */
    private void dispatchCycle() {
        // 启动即认领当前世代：看门狗可能在同一线程排队了恢复用 cycle，旧循环收尾时
        // 世代已过期 → finishCycle 不覆盖新循环状态（防双 cycle 状态互相踩踏）。
        long epoch;
        synchronized (cycleLock) {
            epoch = ++cycleEpoch;
            activeCycleEpoch = epoch;
        }
        if (DBG) LOG.info("[sched] cycle start thread=" + Thread.currentThread().getName()
            + " epoch=" + epoch + " schedRegion=" + schedRegion);
        try {
            long idleSince = 0; // 空闲等待起点（0 = 队列非空状态）
            int foreignCount = 0;
            while (running) {
                cycleLastActiveNs = System.nanoTime(); // 看门狗活性信号（每轮更新）
                if (!running || eventModeCount.get() > 0) return;
                if (inflight.get() >= maxInflight) return;
                long now = System.nanoTime();
                if (now - windowStart >= BUDGET_WINDOW_NS) windowStart = now; // 滚动窗口
                if (now - windowStart >= budgetNs) return;                     // 预算尽（物理时间）
                long iterStart = now;
                var t = pollAny();
                if (t == null) {
                    if (idleSince == 0) idleSince = now;
                    else if (now - idleSince >= idleWaitNs) return;            // 空闲累计超时 → 退出
                    idlePark(now + (idleWaitNs - (now - idleSince)), windowStart + budgetNs);
                    continue;
                }
                idleSince = 0; // 有任务：重置空闲计时，持续处理
                var o = processTask(t);
                if (DBG) {
                    var iterMs = (System.nanoTime() - iterStart) / 1_000_000;
                    if (iterMs > 200) LOG.info("[sched] SLOW iter=" + iterMs + "ms task=" + t.taskType()
                        + " local=" + o.local() + " marker=" + o.marker());
                }
                if (o.local()) {
                    foreignCount = 0;
                } else if (!TargetKey.isGlobal(o.marker())) {
                    foreignCount++;
                    if (foreignCount >= migrationThreshold) {
                        // 让出驻留标记：本区域不再是热点——等待下一个任务抢占
                        synchronized (cycleLock) {
                            schedRegion = null;
                        }
                        if (DBG) LOG.info("[sched] yield residency");
                        foreignCount = 0;
                    }
                }
            }
        } catch (Exception e) {
            LOG.warning("[Yeow] scheduler cycle error: " + e.getMessage());
        } finally {
            finishCycle(epoch);
        }
    }

    /**
     * 循环退出收尾（cycleLock 内）：仅当前 cycle 世代（{@code epoch == activeCycleEpoch}）
     * 可收尾——看门狗恢复的更新 cycle 已认领世代时，旧循环直接退出、不改任何状态。
     * 否则：释放驻留权（等 wake 恢复），或预算尽时保持占位
     * 并 **pending 重启**——每 tick 定时任务在下一个 tick 边界重启（等待 ≈ 窗口剩余
     * 时间，典型 ~30ms；周期任务与 tick 对齐，无需 runDelayed 的整 tick 等待）。
     * 竞态兜底：空闲退出窗口内新任务入队且预算未耗尽 → **立即重启**，防止丢失唤醒
     * （否则任务滞留直到 10s 同步超时）。
     */
    private void finishCycle(long epoch) {
        boolean immediateRestart = false;
        synchronized (cycleLock) {
            // 看门狗已启动更新的 cycle：本循环属旧世代，状态归新循环管理，不得覆盖。
            if (epoch != activeCycleEpoch) {
                if (DBG) LOG.info("[sched] cycle exit: stale epoch=" + epoch
                    + " (active=" + activeCycleEpoch + ")");
                return;
            }
            if (!running || eventModeCount.get() > 0 || inflight.get() >= maxInflight || queueEmpty()) {
                // 事件模式 / in-flight 满（等 complete 唤醒）/ 队列空（等 submit 唤醒）
                cycleRunning = false;
                if (DBG) LOG.info("[sched] cycle exit: release (queueEmpty=" + queueEmpty() + ")");
                return;
            }
            // 到这里：队列非空且预算未耗尽（空闲退出窗口内新任务入队）→ 立即重启；
            // 或预算尽 → pending 重启（保持 cycleRunning=true 占位，阻止他人争抢避免双 cycle）。
            long now = System.nanoTime();
            if (now - windowStart >= BUDGET_WINDOW_NS) windowStart = now;
            if (now - windowStart >= budgetNs) {
                pendingRestart = true;
                if (DBG) LOG.info("[sched] cycle exit: budget exhausted, pending restart region=" + schedRegion);
            } else {
                immediateRestart = true; // 保持 cycleRunning=true，立即重启（见类注释竞态）
                if (DBG) LOG.info("[sched] cycle exit: immediate restart region=" + schedRegion);
            }
        }
        if (immediateRestart) runCycleOn(schedRegion);
    }

    /**
     * 空闲等待：**阻塞（park）而非忙等**。region 线程满核饱和下 OS 唤醒延迟本身即
     * 100µs~ms 级——忙等的微秒级响应优势消失，park 释放 CPU，且区域 tick 停顿
     * 语义与自旋一致（cycle 任务占据区域线程期间 tick 本就暂停）。
     *
     * 至多等待 min(空闲剩余额度 idleWaitNs, 预算剩余)；新任务经 wake() notifyAll
     * 提前唤醒（submit / 任务完成 / 事件模式结束均触发）。注意 OS 定时器粒度
     * （Windows 上 ~1-15.6ms）可能使实际阻塞略超设定值——仍空即退出，仅周期尾一次。
     */
    private void idlePark(long parkEnd, long budgetDeadline) {
        if (parkEnd > budgetDeadline) parkEnd = budgetDeadline;
        synchronized (cycleLock) {
            long remaining = parkEnd - System.nanoTime();
            if (remaining <= 0 || !running) return;
            long ms = remaining / 1_000_000;
            int ns = (int) (remaining % 1_000_000);
            try {
                cycleLock.wait(ms, ns);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }

    // ── 任务处理（调度器对任务类型零认知，只消费三件事） ─────────────

    /** 任务处理结果：是否就地执行 + 驻留标记（foreign 让出统计用）。 */
    private record TaskOutcome(boolean local, String marker) {}

    /**
     * 统一任务处理（调度循环与事件自旋 pump 共用）：
     * <ol>
     *   <li>{@code ownedHere}（FoliaTasks，按任务类型基于原始参数判定）→ true：A 路径
     *       **就地执行**（不占 in-flight）；false：B 路径 {@link #dispatch} 投递</li>
     *   <li>两条路径执行前都**尝试抢占驻留标记**（标记为空才抢占——让出后等待被抢占的语义）</li>
     * </ol>
     */
    private TaskOutcome processTask(PendingTask t) {
        var taskType = t.taskType();
        var params = t.params();
        var dt = FoliaTasks.getScheduler(taskType, params);
        var startNs = System.nanoTime();
        // A/B 路径执行前都尝试抢占（标记为空才抢占——让出后等待被抢占的语义）。
        // B 路径抢占尤为重要：纯外来流量下让出后若无抢占，cycle 无法恢复驻留，
        // 预算尽重启会退化为全局瞬态（全投递）直到出现空闲间隙。
        // 就地执行条件：目标在当前线程（ownedHere）或 GLOBAL 任务在全局线程
        // （全局瞬态下 cycle 跑在全局线程，GLOBAL 任务免二次投递的双跳）
        // A/B 路径执行前都尝试抢占（标记为空才抢占——让出后等待被抢占的语义）。
        // B 路径抢占尤为重要：纯外来流量下让出后若无抢占，cycle 无法恢复驻留，
        // 预算尽重启会退化为全局瞬态（全投递）直到出现空闲间隙。
        claimResidency(dt.marker());
        // 就地执行条件：目标在当前线程（ownedHere）或 GLOBAL 任务在全局线程
        // （全局瞬态下 cycle 跑在全局线程，GLOBAL 任务免二次投递的双跳）
        if (FoliaTasks.ownedHere(taskType, params)
                || (TargetKey.isGlobal(dt.marker()) && Bukkit.isGlobalTickThread())) {
            var execStart = System.nanoTime();
            var result = executeOrErr(taskType, params);
            if (DBG) {
                var execMs = (System.nanoTime() - execStart) / 1_000_000;
                if (execMs > 200) LOG.info("[sched] SLOW local exec=" + execMs + "ms task=" + taskType + " marker=" + dt.marker());
            }
            onTaskResult(t, startNs, result);
            return new TaskOutcome(true, dt.marker());
        }
        dispatch(t, dt, startNs); // B 路径
        return new TaskOutcome(false, dt.marker());
    }

    /**
     * B 路径：非阻塞投递（in-flight++），经任务类型的 {@code getScheduler().run} 调度到
     * 目标线程执行。**超时兜底（粗粒度）**：投递时刻记入 {@link #inflights} 注册表，
     * 由每 tick 周期任务每 {@link #SWEEP_INTERVAL_TICKS} tick 扫描一次——超过
     * {@link #DISPATCH_TIMEOUT_TICKS}（5s，实际 5-6s）未完成则补 err + 回收 in-flight。
     * region 调度器没有 retired 回调（entity 才有），世界卸载/区域停摆时任务可能永不执行；
     * 无兜底则 in-flight 永久泄漏 → 达 max-inflight 后调度器停摆，且队列继续入队 →
     * 内存无界增长。兜底只触发一次（done 原子开关 + 注册表条件移除）。
     */
    private void dispatch(PendingTask t, FoliaTasks.DispatchTarget dt, long startNs) {
        inflight.incrementAndGet();
        var done = new java.util.concurrent.atomic.AtomicBoolean(false);
        var id = t.id();                                  // core 任务 id：in-flight 表键（全局唯一、单调）
        var release = new java.util.concurrent.atomic.AtomicBoolean(false);
        java.util.function.Consumer<Object> finish = result -> {
            if (!done.compareAndSet(false, true)) return; // 兜底与正常完成互斥，只生效一次
            releaseEntry(id, release);                    // 释放（回收路径可能已释放 → 幂等）
            try { onTaskResult(t, startNs, result); } catch (Exception ignored) {}
            wake(dt.marker());
        };
        var guarded = new GuardedFinish(finish);          // 交给投递副本：执行权由它裁决
        var entry = new InflightEntry(t, dt.marker(), done, finish, guarded, release);
        inflights.put(id, entry);
        // 闭包返回取消动作（各投递函数捕获其 ScheduledTask）；先入注册表再投递，
        // 避免任务同步完成时 finish 先于 put 执行导致 in-flight 计数泄漏。
        // 注意：cancel 仅用于超时/卸载的"尽力而为"防护，**回收不再依赖它**。
        entry.cancel = dt.run().apply(guarded);
    }

    /** in-flight 是否已饱和（SpinPump 据此决定是否再次回收）。 */
    public boolean inflightSaturated() { return inflight.get() >= maxInflight; }

    /**
     * 事件/补全触发时**抢回控制权**：把该插件"已投递、且本线程可合法执行"的 in-flight 任务回收并就地执行。
     *
     * <p>为什么成立（关键不变量）：回收的前提是 {@code ownedHere(taskType, params)} 为真，即该目标只可能由**本线程**
     * 执行；而本线程此刻正忙于派发该事件（在 SpinPump 里），因此 Folia 侧的副本**不可能已经开始执行**。
     * 于是"取消副本 + 自行执行"是安全的，且无需改动 {@code FoliaTasks} 的投递闭包（不必在执行体前插入查表）。
     *
     * <p>不满足该前提的条目**一律不动**：它们的目标线程是空闲的，Folia 会照常执行，不会形成闭环。
     *
     * <p>按 id 升序回收，保持已投递子序列内部的先后次序。
     */
    /** 释放条目：移出表 + 归还 in-flight 名额，**只生效一次**（回收与完成路径可能并发）。 */
    private void releaseEntry(long id, java.util.concurrent.atomic.AtomicBoolean releaseFlag) {
        if (!releaseFlag.compareAndSet(false, true)) return;
        inflights.remove(id);
        inflight.decrementAndGet();
    }

    public int reclaimForPlugins(java.util.Set<String> pluginNames) {
        if (inflights.isEmpty()) return 0;
        var entries = new java.util.ArrayList<InflightEntry>(inflights.values());
        entries.sort(java.util.Comparator.comparingLong(e -> e.task.id()));
        int budget = SPIN_DRAIN_BUDGET;
        int n = 0;
        for (var e : entries) {
            if (budget <= 0) break;
            // 只按插件过滤（纯字符串比较，**不调用 ownedHere**——归属交由正常执行路径判定一次）
            if (!pluginNames.contains(e.pluginName)) continue;
            // 原子裁决执行权：已在执行或已回收 → 跳过
            if (!e.guard.tryReclaim()) continue;
            budget--;
            n++;
            releaseEntry(e.task.id(), e.releasedRef);   // 归还名额并移出表（不再等 Folia，也不依赖 cancel）
            if (DBG) LOG.info("[sched] reclaim id=" + e.task.id() + " task=" + e.taskType + " marker=" + e.marker);
            processTask(e.task);                  // ★ 走正常执行路径：本区域就地执行，非本区域再次投递
        }
        return n;
    }

    /** 粗粒度扫描在途投递：超过超时阈值的取消目标任务 + 补错误并回收 in-flight（条件移除防与正常完成竞态）。 */
    private void sweepInflights() {
        long now = System.nanoTime();
        for (var e : inflights.entrySet()) {
                if (e.getValue().guard.isReclaimed()) continue; // 已抢回：责任已转移，勿误判超时
            if (now - e.getValue().dispatchedAtNs >= DISPATCH_TIMEOUT_NS) {
                if (inflights.remove(e.getKey(), e.getValue())) {
                    var v = e.getValue();
                    // 幽灵执行防护：先取消尚未执行的目标任务（Folia ScheduledTask.cancel 线程安全；
                    // 已完成/已执行的 cancel 为 no-op），再向调用方补超时错误。
                    var c = v.cancel;
                    if (c != null) { try { c.run(); } catch (Exception ignored) {} }
                    v.finish.accept(Map.of(
                        "err", "task dispatch timed out: " + v.taskType + " (target " + v.marker + ")"));
                }
            }
        }
    }

    /**
     * 同步任务是否已在池中排队超过 JS 侧 task-sync-timeout——调用方 future.get 已放弃
     * （或即将放弃），任务不得再执行（幽灵执行防护最后一段）。异步任务无调用方超时
     * 语义，永不过期。
     */
    private boolean staleSyncTask(PendingTask t) {
        return !t.isAsync() && System.nanoTime() - t.enqueuedAtNs >= syncTimeoutNs;
    }

    /** 对排队超时的同步任务补 err（不执行任务体）。 */
    private static void errStale(PendingTask t) {
        t.future().complete(Map.of("err", "task queue timed out: " + t.taskType()));
    }

    /**
     * 周期扫描池中排队超时的同步任务（每 SWEEP_INTERVAL_TICKS tick 一次；事件模式暂停
     * cycle 期间由本扫描兜底，取件路径 {@link #pollAny} 另有即时检查）。
     */
    private void sweepStaleQueued() {
        long cutoff = System.nanoTime() - syncTimeoutNs;
        sweepStalePool(highPool, cutoff);
        sweepStalePool(normalPool, cutoff);
        sweepStalePool(lowPool, cutoff);
    }

    private static void sweepStalePool(ConcurrentLinkedQueue<PendingTask> pool, long cutoff) {
        pool.removeIf(t -> {
            if (t.isAsync() || t.enqueuedAtNs >= cutoff) return false;
            errStale(t);
            return true;
        });
    }

    /** 任务结果收尾：Profile 插桩 + 完成 future/回调（就地与投递两条路径共用）。 */
    private void onTaskResult(PendingTask t, long startNs, Object result) {
        var elapsed = System.nanoTime() - startNs;
        noteTaskTime(elapsed);
        ProfileSink s = sink;
        if (s != null && s.taskSampled()) {
            s.onTask(new TaskMetric(t.id(), t.pluginName(), t.taskType(),
                switch (t.priority()) {
                    case HIGH -> TaskPriority.HIGH;
                    case NORMAL -> TaskPriority.NORMAL;
                    case LOW -> TaskPriority.LOW;
                },
                elapsed));
        }
        completeTask(t, result);
    }

    /**
     * 累计本 tick 的任务执行时间（ns）：Folia 没有全局 tick 循环，{@link #tickInstrumentation()}
     * 在每个 tick 边界把这段累计值作为该 tick 的"调度器工作时间"上报——与 Paper `tickInstrumentation`
     * 的语义对齐（队列在区域线程上并行执行，因此这是**跨区域合计**）。
     *
     * <p>独立成包内可见方法，便于单测直接注入累计值（不启动调度器）。
     */
    void noteTaskTime(long ns) {
        if (ns > 0) activeNs.add(ns);
    }

    /**
     * 每 tick 收尾插桩：把"上一 tick 的任务执行时间 + 三级队列深度"交给 Profiler。
     *
     * <p>**这是 Folia 上预警/自恢复链路的唯一时间源**：`WindowCollector` 每 20 次 `onTick` 才产出一个
     * 1s 窗口，而窗口回调负责发心跳 ping、跑告警检测器与挂起自恢复。此前 Folia 从不调用 `onTick`，
     * 于是 `heartbeat.timeout` / `plugin.hung` / 事件与补全告警 / 自动重载 / `/yeow profile` 的窗口数据
     * 全部失效（静默——没有告警，也没有任何提示）。
     *
     * <p>插桩属于"只读观测"，其故障绝不能影响调度本身（与 Paper 同一约定）。
     */
    void tickInstrumentation() {
        ProfileSink s = sink;
        long workNs = activeNs.sumThenReset();
        if (s == null) return;
        try {
            s.onTick(new TickMetric(System.currentTimeMillis(), workNs,
                highPool.size(), normalPool.size(), lowPool.size()));
        } catch (Throwable t) {
            LOG.log(java.util.logging.Level.WARNING, "[Yeow] tick instrumentation failed — metrics skipped", t);
        }
    }

    /**
     * 尝试抢占驻留标记（A/B 路径执行前调用）：标记为空（让出后）才抢占——
     * 热点跟随最近任务的目标；GLOBAL 不参与。抢占后 cycle 重启时经
     * {@link #runCycleOn} 锚定到新热点。
     */
    private void claimResidency(String marker) {
        if (marker == null || TargetKey.isGlobal(marker)) return;
        synchronized (cycleLock) {
            if (schedRegion == null) {
                schedRegion = marker;
                if (DBG) LOG.info("[sched] preempt claim region=" + marker);
            }
        }
    }

    private static void completeTask(PendingTask t, Object result) {
        if (t.isAsync()) t.callback().accept(result);
        else t.future().complete(result);
    }

    private static Object executeOrErr(String taskType, JsonObject params) {
        try {
            return FoliaTasks.execute(taskType, params);
        } catch (Exception e) {
            return errObject(e, taskType);
        }
    }

    static Map<String, Object> errObject(Exception e, String taskType) {
        var err = new LinkedHashMap<String, Object>();
        err.put("err", e.getMessage() != null ? e.getMessage() : e.toString());
        err.put("type", e.getClass().getSimpleName());
        err.put("task", taskType);
        // 完整 Java 堆栈（JS 侧 task.ts post() reject 时附到错误上：'--- runtime executer error ---'）
        var sw = new java.io.StringWriter();
        e.printStackTrace(new java.io.PrintWriter(sw));
        err.put("stack", sw.toString());
        return err;
    }

    // ── 队列互斥 ───────────────────────────────────────────────────

    /**
     * 通用取任务（调度循环）。**优先级机制的唯一实现点**：始终优先取更高优先级
     * （HIGH → NORMAL → LOW，各池内 FIFO）。两项补充保护：
     * <ul>
     *   <li><b>LOW 饿死保护</b>：LOW 池非空且距上次取 LOW 超过 LOW_STARVATION_GUARD_NS
     *       （1s）时强制取一个 LOW——严格优先级下 HIGH/NORMAL 洪泛会无限饿死 LOW
     *       （Paper 有比例保护，这里用轻量轮转补偿，不引入每插件配额）</li>
     *   <li><b>排队超时剔除</b>：同步任务排队超过 task-sync-timeout（调用方已放弃）
     *       时补 err 并移除，绝不执行（幽灵执行防护最后一段；周期扫描兜底见
     *       {@link #sweepStaleQueued}）</li>
     * </ul>
     * 与事件线程的按插件扫描互斥（queueLock）。
     */
    private PendingTask pollAny() {
        synchronized (queueLock) {
            while (true) {
                // LOW 饿死保护：先于 HIGH/NORMAL 取一个 LOW（每 guard 间隔最多一次）
                if (!lowPool.isEmpty() && System.nanoTime() - lastLowPickNs >= LOW_STARVATION_GUARD_NS) {
                    var low = lowPool.poll();
                    if (low != null) {
                        lastLowPickNs = System.nanoTime();
                        if (staleSyncTask(low)) { errStale(low); continue; }
                        return low;
                    }
                }
                var t = highPool.poll();
                if (t == null) t = normalPool.poll();
                if (t == null) { t = lowPool.poll(); lastLowPickNs = System.nanoTime(); }
                if (t == null) return null;
                if (staleSyncTask(t)) { errStale(t); continue; }
                return t;
            }
        }
    }

    private boolean queueEmpty() {
        return highPool.isEmpty() && normalPool.isEmpty() && lowPool.isEmpty();
    }

    // ── 事件/补全模式（临时调度器） ─────────────────────────────────

    /** 进入事件/补全模式（事件线程调用，**不互斥**——多个事件/补全可同时进行）。 */
    public void enterEventMode() {
        eventModeCount.incrementAndGet();
    }

    /** 退出事件/补全模式（事件线程调用）：计数归零时唤醒通用调度循环。 */
    public void exitEventMode() {
        if (eventModeCount.decrementAndGet() == 0) {
            wake(schedRegion); // wake 内 notifyAll 唤醒空闲 park 的 cycle
        }
    }

    /**
     * 事件/补全线程自旋期间调用：**纯 L 方案——只取本事件订阅插件的任务**（插件名过滤，
     * 无 ownedHere 解析，扫描为 O(n) 纯字符串比较）。设计依据：事件与（区域, 插件集）
     * 一一对应，多个事件并发时按插件天然分流、互不争抢，且加快事件处理速度。
     * 其他插件的任务在事件期间等待（cycle 暂停）——冻结延迟有界（≤事件超时 5s），
     * 属可接受妥协；唯一死锁场景（事件手动模式 + await 其他插件涉及游戏操作的服务）
     * 是绝对反模式，由 5s 超时兜底。每轮有执行上限，防止事件自身积压拖慢响应。
     */
    public int drainForPlugins(java.util.Set<String> pluginNames) {
        int n = 0;
        int budget = SPIN_DRAIN_BUDGET;
        while (budget-- > 0) {
            // in-flight 上限对事件/补全模式同样生效（此前事件路径绕过 maxInflight——
            // 事件风暴下跨 region 投递峰值失控）；满时停止取件，任务留给通用 cycle
            // （事件结束 exitEventMode → wake 恢复），仅延迟、不丢任务。
            // 注意：真正解决"JS 卡在已投递任务上"的是事件触发时的 in-flight 回收（reclaimForPlugins），
            // 而不是放宽这里——被回收的任务会就地执行并归还 in-flight 名额。
            if (inflight.get() >= maxInflight) break;
            var t = pollForSpin(pluginNames);
            if (t == null) break;
            processTask(t);
            n++;
        }
        return n;
    }

    /** 事件自旋取任务（纯 L：只取事件插件任务，任意目标；与通用 pollAny 互斥：queueLock）。 */
    private PendingTask pollForSpin(java.util.Set<String> pluginNames) {
        synchronized (queueLock) {
            // LOW 饿死保护（与 pollAny 同口径）：LOW 池非空且距上次取 LOW ≥ 1s 时，
            // 先尝试取事件插件在 LOW 池中的任务；无匹配再走常规 HIGH → NORMAL → LOW。
            if (!lowPool.isEmpty() && System.nanoTime() - lastLowPickNs >= LOW_STARVATION_GUARD_NS) {
                var low = pollMatching(lowPool, pluginNames);
                if (low != null) {
                    lastLowPickNs = System.nanoTime();
                    return low;
                }
            }
            for (var pool : java.util.List.of(highPool, normalPool, lowPool)) {
                var t = pollMatching(pool, pluginNames);
                if (t != null) {
                    if (pool == lowPool) lastLowPickNs = System.nanoTime();
                    return t;
                }
            }
            return null;
        }
    }

    /** 在单个池内扫描并取出第一个匹配插件名的任务（排队超时的同步任务补 err 并移除）。 */
    private PendingTask pollMatching(ConcurrentLinkedQueue<PendingTask> pool, java.util.Set<String> pluginNames) {
        var it = pool.iterator();
        while (it.hasNext()) {
            var t = it.next();
            if (!pluginNames.contains(t.pluginName())) continue;
            // 排队超时的同步任务：调用方已放弃，补 err 并移除，不得执行
            if (staleSyncTask(t)) { it.remove(); errStale(t); continue; }
            it.remove();
            return t;
        }
        return null;
    }

    // ── 插件清理 ───────────────────────────────────────────────────

    @Override
    public void purgePluginTasks(String pluginName) {
        synchronized (queueLock) {
            highPool.removeIf(t -> purge(t, pluginName));
            normalPool.removeIf(t -> purge(t, pluginName));
            lowPool.removeIf(t -> purge(t, pluginName));
        }
        // 在途投递清理：已投递未完成的同插件任务 → 取消（防插件卸载后世界副作用仍落地）
        // + 补 err + 回收 in-flight。已开始执行的任务 cancel 为 no-op，副作用不可避免
        // （与 Paper 已路由任务同语义）；finish 的 done 开关保证与正常完成互斥只生效一次。
        for (var e : inflights.entrySet()) {
            var v = e.getValue();
            if (!pluginName.equals(v.pluginName)) continue;
            if (inflights.remove(e.getKey(), v)) {
                var c = v.cancel;
                if (c != null) { try { c.run(); } catch (Exception ignored) {} }
                v.finish.accept(Map.of("err", "plugin unloaded"));
            }
        }
        freqTracker.removePlugin(pluginName);
    }

    /** 池清理（包内可见静态，供单测直接驱动）：语义见 {@link #purgePluginTasks}。 */
    static boolean purge(PendingTask t, String pluginName) {
        if (!pluginName.equals(t.pluginName())) return false;
        // Deliver the error to both submit shapes: dropping an async task silently
        // leaves the plugin's `post()` Promise pending forever (no client timeout).
        completeTask(t, Map.of("err", "plugin unloaded"));
        return true;
    }
}
