package yeow;

import com.google.gson.JsonObject;

import java.util.concurrent.CompletableFuture;
import java.util.function.Consumer;

/**
 * 游戏任务调度器契约（**平台实现**）。
 *
 * <p>调度模型（队列结构、优先级预算、自动降级、任务在游戏线程的投递与执行方式）是
 * 平台特异的：Paper 实现为主线程每 tick 直接消费三级池（无独立调度线程）；Folia 实现为
 * 调度循环以任务形式驻留 region 线程（非阻塞投递 + 区域驻留/迁移）。core 只依赖本接口的提交/清理语义。
 *
 * <p><b>任务 id</b>（{@code taskId}）：由 core（{@link TaskIds#next()}）在提交时分配并下传，
 * 平台实现须原样携带——它贯穿任务全生命周期，用于 in-flight 索引/次序（Folia）与日志、
 * Profile 样本的关联（{@link yeow.profile.instrumentation.TaskMetric}）。平台**不得**自行分配。
 */
public interface TaskScheduler {

    enum Priority { HIGH, NORMAL, LOW }

    /** 启动调度（RuntimeCore.start 时调用）。 */
    void start();

    /** 停止调度（RuntimeCore.shutdown 时调用）。 */
    void shutdown();

    /** 提交同步任务：结果经 future 完成（原始对象；序列化由通信层负责）。 */
    void submitGameSync(long taskId, String taskType, JsonObject params, CompletableFuture<Object> future, Priority priority, String pluginName);

    /** 提交异步任务：结果经 callback 回投。 */
    void submitGameAsync(long taskId, String taskType, JsonObject params, Consumer<Object> callback, Priority priority, String pluginName);

    /** 插件卸载：移除其全部队列任务并立即释放同步调用方。 */
    void purgePluginTasks(String pluginName);
}
