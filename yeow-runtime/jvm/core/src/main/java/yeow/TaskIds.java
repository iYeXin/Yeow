package yeow;

import java.util.concurrent.atomic.AtomicLong;

/**
 * 全局游戏任务 id 分配器（**core 层持有**，跨平台进程内单调递增、唯一）。
 *
 * <p>id 由 {@link RuntimeCore} 在**提交游戏任务时**分配，随 {@link TaskScheduler} 的提交签名下传，
 * 贯穿"入队 → 投递 → 回收 → 完成"的整个生命周期。用途：
 * <ul>
 *   <li>in-flight 表索引与回收时的次序基准（Folia 区域调度）；</li>
 *   <li>日志 / Profile 样本中的关联键——把"谁卡了谁"用同一 id 串起来（见 {@link yeow.profile.instrumentation.TaskMetric}）。</li>
 * </ul>
 *
 * <p>平台调度器**不得**自行分配 id：分配点是 core，平台只负责原样携带（跨平台一致、可关联）。
 */
public final class TaskIds {
    private static final AtomicLong NEXT = new AtomicLong();

    private TaskIds() {}

    /** 分配下一个任务 id（提交时调用；进程内全局唯一、单调递增）。 */
    public static long next() { return NEXT.incrementAndGet(); }

    /** 已分配的最大 id（诊断 / 测试用）。 */
    public static long current() { return NEXT.get(); }
}
