package yeow;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 任务错误对象的**唯一**构造入口：{@code err / code / type / task / stack}。
 *
 * <p>错误对象的 {@code code} 让插件不必解析平台相关文案：
 * <ul>
 *   <li>{@code not-implemented} — 任务类型未实现（{@link NotImplementedException}）</li>
 *   <li>{@code platform-unsupported} — 平台明确不支持该操作（{@link UnsupportedOperationException}）</li>
 *   <li>{@code permission-denied} — 权限拒绝（{@link SecurityException}）</li>
 *   <li>{@code invalid-argument} — 参数非法（{@link IllegalArgumentException}）</li>
 *   <li>{@code error} — 其余未分类错误</li>
 * </ul>
 * {@code err} 文案对未实现类统一为 {@code Not implemented: <task>}（与平台无关）。</p>
 */
public final class TaskErrors {
    private TaskErrors() {}

    public static String code(Throwable e) {
        if (e instanceof NotImplementedException) return "not-implemented";
        if (e instanceof UnsupportedOperationException) return "platform-unsupported";
        if (e instanceof SecurityException) return "permission-denied";
        if (e instanceof IllegalArgumentException) return "invalid-argument";
        return "error";
    }

    /**
     * @param withStack 同步/异步任务错误对象带完整 Java 堆栈；批量结果的错误项不带（保持结果数组紧凑）
     */
    public static Map<String, Object> object(Throwable e, String taskType, boolean withStack) {
        var err = new LinkedHashMap<String, Object>();
        err.put("err", e.getMessage() != null ? e.getMessage() : e.toString());
        err.put("code", code(e));
        err.put("type", e.getClass().getSimpleName());
        err.put("task", taskType);
        if (withStack) {
            var sw = new StringWriter();
            e.printStackTrace(new PrintWriter(sw));
            err.put("stack", sw.toString());
        }
        return err;
    }
}
