package yeow;

/**
 * 任务类型未实现 / 未知任务时由平台任务表抛出。
 *
 * <p>调度器把它统一编成错误对象：
 * {@code { err: "Not implemented: <type>", code: "not-implemented", type: "NotImplementedException", task: "<type>", stack }}。
 * 平台任务表的 {@code default} 分支必须抛本异常（不要再用
 * {@code IllegalArgumentException("Unknown: ...")} / {@code "Not implemented on <platform>: ..."}）——
 * 插件据此通过错误对象的 {@code code} 统一识别「未实现」，与平台名解耦。</p>
 */
public final class NotImplementedException extends IllegalArgumentException {
    private final String taskType;

    public NotImplementedException(String taskType) {
        super("Not implemented: " + taskType);
        this.taskType = taskType;
    }

    public String taskType() {
        return taskType;
    }
}
