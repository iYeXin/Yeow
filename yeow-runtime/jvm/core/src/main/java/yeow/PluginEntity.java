package yeow;

import java.util.concurrent.CompletableFuture;

/**
 * 插件实体--运行时视角的"插件"抽象。
 *
 * 在调度器看来，插件是**可提交任务并收到回复**的实体；在运行时看来，插件是
 * 由独立执行单元负责、存在行为与指标（如响应延迟）的实体。实现有两类：
 * JS 插件（{@link PluginThread}）与 Worker 虚拟插件（{@link WorkerThread}）；
 * JS 的特殊性（QuickJS 上下文、消息协议）只存在于实现内部。
 *
 * <p><b>消息契约</b>：{@link #postMessage(Object)} 投递 {@link yeow.channel.DownMessage}
 * （{@code (t, p, r)} 三元组，经桥层 {@code callHandleArgs} 投递给 {@code $hm}）：
 * <ul>
 *   <li>生命周期：t = {@code INIT|LOAD|DISABLE|RELOAD}（注册后投递 LOAD）</li>
 *   <li>回调：t = {@code cb}，p = cbId，r = 结果（事件 / 命令 / 异步结果）</li>
 *   <li>心跳：t = {@code DEBUG}，p = {@code ping} → 实现应回 {@code DEBUG:pong}（经各自通道）</li>
 * </ul>
 * 完成回报（如事件的 `event.complete`）由实现经 task 通道回传
 * （SyncCallbackHelper 契约）。
 */
public interface PluginEntity {

    /** 插件名（全局唯一，加载时固定）。 */
    String name();

    /** 插件包来源（JAR/zip 路径）；虚拟插件为虚拟标识。 */
    String source();

    /**
     * 插件类型标记：`"js"`（真实插件）或 `"worker"`（虚拟插件）。
     * 用于注册日志与统计区分。
     */
    String type();

    /** 是否运行中。 */
    boolean isRunning();

    /**
     * 是否为虚拟插件（Worker API 等非包实体）。
     * 性能统计（Profile 报告 / 告警）按此区分与标记；普通插件为 false。
     */
    boolean isVirtual();

    /**
     * 向插件投递消息（通常为 {@link yeow.channel.DownMessage}）。
     * 线程安全，不阻塞。
     */
    void postMessage(Object message);

    /**
     * 发起一次心跳探测，返回往返耗时（纳秒）的 future。
     * 若已有未返回的 ping（in-flight）则返回 {@code null}，调用方不应重复发起。
     * future 在 pong 到达时完成；插件无响应时保持 pending。
     */
    CompletableFuture<Long> ping();

    /** 启动执行单元。 */
    void start();

    /** 请求停止并等待退出（超时后由实现强制终止）；实现负责逻辑卸载。 */
    void stopAndWait();

    /** 重载（替换代码后重启执行单元）；不适用的实现可忽略。 */
    void reload(String code);
}
