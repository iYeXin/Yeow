package yeow.neoforge.common;

import com.google.gson.JsonObject;
import yeow.TaskScheduler;
import yeow.YeowConfig;
import yeow.profile.instrumentation.ProfileSink;
import yeow.profile.instrumentation.TaskMetric;
import yeow.profile.instrumentation.TaskPriority;
import yeow.profile.instrumentation.TickMetric;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.function.Consumer;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * 平台中立的调度器：三级优先级队列 + **每 tick 预算内消费**（与 Paper 同模型；NeoForge 只有一个服务端线程）。
 *
 * <p>版本层只负责"每 tick 调一次 {@link #tick()}"（26.x：`ServerTickEvent.Post`），
 * 以及"事件/补全等待期间调 {@link #drainDuringWait()}"。队列、预算、Profile 插桩、清理都在这里。
 *
 * <p>与 Paper 的差异（开发预览范围）：没有 `BudgetScaler` 自动扩容、没有 NORMAL→LOW 高频降级、
 * 没有 idle-spin——这些是 Paper 侧针对其主线程 pump 的优化，需要时再按同样口径补。
 */
public final class SchedulerCore implements TaskScheduler {
    private static final Logger LOG = Logging.logger();
    private static final long LOW_QUEUE_WARN_THRESHOLD = 100_000;

    /** 是否正处于某个任务的执行中（用于只统计顶层任务耗时，见 execute）。 */
    private static final ThreadLocal<Boolean> IN_TASK = ThreadLocal.withInitial(() -> false);

    private final ConcurrentLinkedQueue<PendingTask> highPool = new ConcurrentLinkedQueue<>();
    private final ConcurrentLinkedQueue<PendingTask> normalPool = new ConcurrentLinkedQueue<>();
    private final ConcurrentLinkedQueue<PendingTask> lowPool = new ConcurrentLinkedQueue<>();

    private final YeowConfig config;
    private final TaskExecutor executor;
    private volatile ProfileSink sink;
    private volatile boolean running = false;
    private long lastLowQueueWarnMs = 0;

    record PendingTask(long id, String taskType, JsonObject params,
                       CompletableFuture<Object> future, Consumer<Object> callback,
                       Priority priority, String pluginName) {
        boolean isAsync() { return callback != null; }
    }

    public SchedulerCore(YeowConfig config, TaskExecutor executor) {
        this.config = config;
        this.executor = executor;
    }

    /** 注入 Profile 插桩接口（null 表示关闭，零开销）。 */
    public void setProfileSink(ProfileSink s) { this.sink = s; }

    @Override public void start() { running = true; }

    @Override public void shutdown() {
        running = false;
        for (var pool : java.util.List.of(highPool, normalPool, lowPool)) {
            PendingTask t;
            while ((t = pool.poll()) != null) complete(t, Map.of("err", "runtime shutting down"));
        }
    }

    // ── 提交 ───────────────────────────────────────────────────────

    @Override
    public void submitGameSync(long taskId, String taskType, JsonObject params,
                               CompletableFuture<Object> future, Priority priority, String pluginName) {
        pool(priority).add(new PendingTask(taskId, taskType, params, future, null, priority, pluginName));
    }

    @Override
    public void submitGameAsync(long taskId, String taskType, JsonObject params,
                                Consumer<Object> callback, Priority priority, String pluginName) {
        pool(priority).add(new PendingTask(taskId, taskType, params, null, callback, priority, pluginName));
    }

    private ConcurrentLinkedQueue<PendingTask> pool(Priority p) {
        return switch (p) { case HIGH -> highPool; case LOW -> lowPool; default -> normalPool; };
    }

    // ── 每 tick 消费（版本层驱动） ──────────────────────────────────

    /** 服务端主线程每 tick 调用：预算内按 HIGH → NORMAL → LOW 消费，然后上报 Profile 指标。 */
    public void tick() {
        long t0 = System.nanoTime();
        try {
            drain(t0 + config.tickBudgetNs());
        } catch (Throwable t) {
            // 顶层保护：本方法由平台 tick 事件调用，异常逃出去会让后续 tick 全部中断
            LOG.log(Level.SEVERE, "scheduler tick failed — tick skipped", t);
        }
        tickInstrumentation(t0);
    }

    /**
     * 事件/补全/权限检查等待期间调用（调用方为服务端主线程）：**无预算**排空三级池，
     * 让 JS 侧发回的 `event.complete` / `command.tabComplete` / `permission.complete` 能立即执行。
     *
     * @return 是否至少执行了一个任务（供 {@code AdaptiveWait} 判断"是否排空到活"）
     */
    public boolean drainDuringWait() {
        return drain(Long.MAX_VALUE) > 0;
    }

    /** @return 本次排空执行的任务数（0 = 队列为空或已停止） */
    private int drain(long deadline) {
        if (!running) return 0;
        int n = 0;
        while (System.nanoTime() < deadline) {
            var t = highPool.poll();
            if (t == null) t = normalPool.poll();
            if (t == null) t = lowPool.poll();
            if (t == null) return n;
            execute(t);
            n++;
        }
        return n;
    }

    private void execute(PendingTask t) {
        long startNs = System.nanoTime();
        boolean outer = !IN_TASK.get();
        IN_TASK.set(true);
        Object result;
        try {
            result = executor.execute(t.taskType(), t.params());
        } catch (Exception e) {
            result = errObject(e, t.taskType());
        } finally {
            IN_TASK.set(!outer);
        }
        long elapsed = System.nanoTime() - startNs;
        // 只上报**顶层**任务：嵌套执行（权限检查/事件完成期间的 drainDuringWait）的耗时
        // 已经包含在外层任务的墙钟里；重复计入会让"HIGH/NORMAL 占 tick 时长"超过 100%，
        // 触发假的 scheduler.saturated。
        ProfileSink s = sink;
        if (outer && s != null && s.taskSampled()) {
            s.onTask(new TaskMetric(t.id(), t.pluginName(), t.taskType(),
                switch (t.priority()) {
                    case HIGH -> TaskPriority.HIGH;
                    case NORMAL -> TaskPriority.NORMAL;
                    case LOW -> TaskPriority.LOW;
                }, elapsed));
        }
        complete(t, result);
    }

    private static void complete(PendingTask t, Object result) {
        if (t.isAsync()) t.callback().accept(result);
        else t.future().complete(result);
    }

    /** 错误对象：与 Paper/Folia 同形（JS 侧 task.ts 在 reject 时展示 stack）。 */
    public static Map<String, Object> errObject(Exception e, String taskType) {
        var err = new LinkedHashMap<String, Object>();
        err.put("err", e.getMessage() != null ? e.getMessage() : e.toString());
        err.put("type", e.getClass().getSimpleName());
        err.put("task", taskType);
        var sw = new java.io.StringWriter();
        e.printStackTrace(new java.io.PrintWriter(sw));
        err.put("stack", sw.toString());
        return err;
    }

    /** tick 收尾插桩：与 Paper 同口径（墙钟 + 队列深度），供预警引擎与 /yeow profile 使用。 */
    private void tickInstrumentation(long t0) {
        try {
            ProfileSink s = sink;
            if (s != null) {
                s.onTick(new TickMetric(System.currentTimeMillis(), System.nanoTime() - t0,
                    highPool.size(), normalPool.size(), lowPool.size()));
            }
            int lowSize = lowPool.size();
            if (lowSize > LOW_QUEUE_WARN_THRESHOLD && System.currentTimeMillis() - lastLowQueueWarnMs > 60_000) {
                lastLowQueueWarnMs = System.currentTimeMillis();
                LOG.warning("LOW priority queue is critically backed up: " + lowSize + " pending tasks");
            }
        } catch (Throwable t) {
            LOG.log(Level.WARNING, "tick instrumentation failed — metrics skipped", t);
        }
    }

    // ── 插件清理 ───────────────────────────────────────────────────

    @Override
    public void purgePluginTasks(String pluginName) {
        for (var pool : java.util.List.of(highPool, normalPool, lowPool)) {
            pool.removeIf(t -> {
                if (!pluginName.equals(t.pluginName())) return false;
                // 同步调用方在 future.get 上阻塞；异步方没有客户端超时 —— 两者都必须立即收到错误，
                // 否则卸载后 Promise 永远悬挂（与 Paper/Folia 同一语义）。
                complete(t, Map.of("err", "plugin unloaded"));
                return true;
            });
        }
    }
}




