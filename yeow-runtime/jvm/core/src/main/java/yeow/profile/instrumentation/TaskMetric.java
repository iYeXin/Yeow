package yeow.profile.instrumentation;

/**
 * 单个游戏任务执行样本（仅全量分析时采集）。
 *
 * @param id core 分配的全局任务 id（{@link yeow.TaskIds#next()}）——与调度器队列、in-flight、
 *           日志使用同一 id，便于把一次任务的"入队 → 执行 → 完成/回收"关联起来
 * @param plugin      提交方插件
 * @param taskType    任务类型
 * @param priority    生效优先级（含自动降级后的结果）
 * @param durationNs  执行耗时（纳秒）
 */
public record TaskMetric(
    long id,
    String plugin,
    String taskType,
    TaskPriority priority,
    long durationNs
) {}
