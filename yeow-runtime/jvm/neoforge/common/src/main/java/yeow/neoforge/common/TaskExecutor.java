package yeow.neoforge.common;

import com.google.gson.JsonObject;

/**
 * 任务执行器：把 (任务类型, 参数) 变成结果对象。实现见 {@link TaskTable}。
 *
 * <p>抛异常 = 任务失败：调度器会包装成与 Paper/Folia 同形的错误对象回给 JS（含 type/stack）。
 */
public interface TaskExecutor {
    Object execute(String type, JsonObject params) throws Exception;
}
