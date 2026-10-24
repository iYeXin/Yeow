package yeow.profile.warnings;

import yeow.profile.collector.WindowMetrics;

import java.util.List;

/**
 * 告警检测器：输入一个窗口的聚合数据，输出该窗口触发的告警。
 *
 * 设计约定：
 * - {@link #check} 是主路径上的纯逻辑（可持有少量自包含状态，如挂起计时），
 *   引擎负责计数、节流与输出--检测器不直接写日志；
 * - 只报告"窗口内的事实"（如：某插件事件响应 >2s），跨窗口状态（挂起时长、积压计数）由检测器内部维护；
 * - **输出频率不归检测器管**：提醒窗口与输出次数上限统一由
 *   `profile.warn-cooldown-seconds` / `profile.warn-max-prints` 决定（见 {@link WarningEngine}）；
 * - 同一检测器可以输出**多个 code**（如 `event.slow` 与 `event.timeout`）——引擎按告警自身的
 *   {@link Warning#code()} 分别计数，互不影响；
 * - LOW 队列的积压与延迟是设计语义，检测器一律不报告。
 */
public interface WarningDetector {

    /** 稳定告警码（仅用于诊断日志；实际输出的 code 以 {@link Warning#code()} 为准）。 */
    String code();

    List<Warning> check(WindowMetrics window);
}
