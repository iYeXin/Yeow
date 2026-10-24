package yeow.profile.warnings.detectors;

import yeow.profile.ProfileConfig;
import yeow.profile.collector.WindowMetrics;
import yeow.profile.warnings.Warning;
import yeow.profile.warnings.WarningDetector;
import yeow.profile.warnings.WarningLevel;

import java.util.List;

/**
 * 调度饱和告警（**仅 Paper**）：窗口内 HIGH+NORMAL 执行时间占 tick 总时长的比例超过阈值（默认 80%）。
 * 实时队列几乎吃满全部 tick--LOW 批量任务将被无限期推迟，交互响应同样受损。
 *
 * <p><b>为什么 Folia 上不适用</b>：本判定的分母是 {@code WindowMetrics.tickDurationSumNs()}。
 * Paper 上它是 pump 的**墙钟**时间（tick 预算的实际占用，HIGH+NORMAL 是其子集，比值 ≤ 100% 有明确含义）；
 * Folia 没有全局 tick 循环，该字段是**跨区域任务执行时间的合计**（含并行重叠与 LOW，可远超 20ms）。
 * 于是比值退化为"HIGH+NORMAL 在总任务耗时中的占比"——与"预算耗尽"无关，会误报（纯实时负载即使
 * 每秒只跑 1ms 也会接近 100%）并掩盖真正的积压。
 *
 * <p>Folia 的饱和信号由 {@code budget.congested}（HIGH/NORMAL 队列积压 tick 数）承担——那是
 * 与平台无关的队列事实。此处直接跳过，并在文档（{@code runtime-warning.md}）写明口径。
 */
public final class SchedulerSaturationDetector implements WarningDetector {
    private final ProfileConfig cfg;

    public SchedulerSaturationDetector(ProfileConfig cfg) {
        this.cfg = cfg;
    }

    @Override public String code() { return "scheduler.saturated"; }

    @Override
    public List<Warning> check(WindowMetrics w) {
        if (cfg.folia()) return List.of(); // 分母语义不成立（见类注释）
        if (w.tickDurationSumNs() <= 0) return List.of();
        double pct = w.hnExecSumNs() * 100.0 / w.tickDurationSumNs();
        if (pct < cfg.saturationPct()) return List.of();
        return List.of(new Warning(WarningLevel.WARN, "scheduler.saturated", null, "scheduler saturated",
            List.of(
                String.format(" HIGH/NORMAL 执行占 tick 时长的 %.0f%%（阈值 %d%%）。",
                    pct, cfg.saturationPct()),
                " 实时调度接近饱和，LOW 批量任务将被推迟，交互响应可能下降。",
                " 建议：检查是否有插件在实时队列中高频提交重任务（/yeow track 定位）。")));
    }
}
