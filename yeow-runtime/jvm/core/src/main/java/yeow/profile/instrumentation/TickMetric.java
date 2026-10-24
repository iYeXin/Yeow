package yeow.profile.instrumentation;

/**
 * 每 tick 结束的调度器状态。
 *
 * <p><b>{@code tickDurationNs} 的含义按平台不同</b>（两者都是"本 tick 的调度器工作时间"，
 * 但不是同一个量，**不要跨平台比较**）：
 * <ul>
 *   <li><b>Paper</b>：{@code mainTickPump} 的**墙钟**耗时——tick 预算的实际占用，
 *       HIGH+NORMAL 任务耗时是其子集（比值 ≤ 100%，可用于判定"实时队列吃满预算"）。</li>
 *   <li><b>Folia</b>：本 tick 内**全部区域线程**的任务执行时间合计（并行重叠会重复计入，
 *       且包含 LOW）。它是"这一时期做了多少工作"的度量，**不是**预算占用比例。</li>
 * </ul>
 * 依赖该字段做比例判定的检测器必须显式按平台分流（见 {@code SchedulerSaturationDetector}）。
 */
public record TickMetric(
    long timestampMs,
    long tickDurationNs,
    int highDepth,
    int normalDepth,
    int lowDepth
) {}
