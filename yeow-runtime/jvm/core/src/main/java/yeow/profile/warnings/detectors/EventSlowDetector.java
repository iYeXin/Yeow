package yeow.profile.warnings.detectors;

import yeow.profile.ProfileConfig;
import yeow.profile.collector.WindowMetrics;
import yeow.profile.warnings.Warning;
import yeow.profile.warnings.WarningDetector;
import yeow.profile.warnings.WarningLevel;

import java.util.ArrayList;
import java.util.List;

/**
 * 事件响应告警：
 * - {@code event.slow}   - 窗口内存在事件响应超过 event-slow-threshold-ms（默认 2000ms）但未超时。
 *   阻塞主线程 2 秒已不可容忍，开发者必须重视（超时仍是 callback-timeout-event-ms = 5s）。
 * - {@code event.timeout} - 窗口内存在事件等待超时（5s，运行时已释放事件）。
 */
public final class EventSlowDetector implements WarningDetector {
    private final ProfileConfig cfg;

    public EventSlowDetector(ProfileConfig cfg) {
        this.cfg = cfg;
    }

    @Override public String code() { return "event.slow"; }

    @Override
    public List<Warning> check(WindowMetrics w) {
        var out = new ArrayList<Warning>();
        for (var ev : w.events()) {
            if (ev.slowCount() > 0) {
                out.add(new Warning(WarningLevel.WARN, "event.slow", ev.plugin(),
                    "event response slow",
                    List.of(
                        String.format(" 事件 %s 单次响应最长 %.0fms（警告阈值 %dms，超时 %dms）。",
                            ev.eventType(), ev.maxMs(), cfg.eventSlowMs(), cfg.callbackTimeoutEventMs()),
                        " 阻塞主线程超过 2s 已不可容忍--玩家交互与 TPS 都会受影响。",
                        " 建议：只观察不改事件时用 event.subscribe（运行时完全不等待）；",
                        " 必须改事件时只做同步段的工作——handler 返回 Promise 即立即归还事件，耗时逻辑放到 await 之后。")));
            }
            if (ev.timeouts() > 0) {
                out.add(new Warning(WarningLevel.WARN, "event.timeout", ev.plugin(),
                    "event callback timeout",
                    List.of(
                        String.format(" 事件 %s 窗口内超时 %d 次（等待上限 %dms）。",
                            ev.eventType(), ev.timeouts(), cfg.callbackTimeoutEventMs()),
                        " 事件已被运行时强制释放，此前的取消/修改不生效。",
                        " 建议：检查 handler 同步段是否有耗时工作（大循环、超大 JSON、灾难性回溯正则、阻塞式 IO）——",
                        " 需要异步决定时用 event.manual，拿到结果后再 complete()；",
                        " JS 线程被长同步计算占住期间，事件 / 命令 / 回调都无法投递。")));
            }
        }
        return out;
    }
}
