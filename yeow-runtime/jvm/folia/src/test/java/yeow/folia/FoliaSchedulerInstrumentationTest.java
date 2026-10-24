package yeow.folia;

import org.junit.jupiter.api.Test;
import yeow.YeowConfig;
import yeow.profile.instrumentation.CommandMetric;
import yeow.profile.instrumentation.EventMetric;
import yeow.profile.instrumentation.JsPingMetric;
import yeow.profile.instrumentation.ProfileSink;
import yeow.profile.instrumentation.TaskMetric;
import yeow.profile.instrumentation.TickMetric;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.logging.Level;
import java.util.logging.Logger;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Folia 调度器的 **tick 插桩**：预警/自恢复链路的唯一时间源。
 *
 * <p>背景：`WindowCollector` 每 20 次 `onTick` 才产出一个 1s 窗口，窗口回调负责发心跳 ping、
 * 跑告警检测器与挂起自恢复。Folia 此前从不调用 `onTick`，于是 `heartbeat.timeout` /
 * `plugin.hung` / 事件与补全告警 / 自动重载 / `/yeow profile` 的窗口数据全部失效（且完全静默）。
 */
class FoliaSchedulerInstrumentationTest {

    private static FoliaScheduler scheduler() {
        // 调度器构造函数只读配置（不触 Bucket API）——null 宿主足以验证插桩路径
        return new FoliaScheduler(new YeowConfig(new File("target/test-data-folia-instr")), null);
    }

    /** 记录收到的指标（其余回调为空实现）。 */
    private static class RecordingSink implements ProfileSink {
        final List<TickMetric> ticks = new ArrayList<>();
        @Override public boolean taskSampled() { return false; }
        @Override public void onTick(TickMetric m) { ticks.add(m); }
        @Override public void onTask(TaskMetric m) { }
        @Override public void onEvent(EventMetric m) { }
        @Override public void onCommand(CommandMetric m) { }
        @Override public void onJsPing(JsPingMetric m) { }
    }

    @Test
    void emitsAccumulatedWorkAndQueueDepths() {
        var s = scheduler();
        var sink = new RecordingSink();
        s.setProfileSink(sink);

        s.noteTaskTime(3_000_000L);   // 3ms
        s.noteTaskTime(2_000_000L);   // +2ms
        s.tickInstrumentation();

        assertEquals(1, sink.ticks.size(), "每个 tick 边界上报一条 TickMetric");
        var m = sink.ticks.get(0);
        assertEquals(5_000_000L, m.tickDurationNs(), "跨区域任务执行时间应累加为该 tick 的工作时间");
        assertEquals(0, m.highDepth());
        assertEquals(0, m.normalDepth());
        assertEquals(0, m.lowDepth());
        assertTrue(m.timestampMs() > 0);
    }

    @Test
    void accumulatedWorkResetsEachTick() {
        var s = scheduler();
        var sink = new RecordingSink();
        s.setProfileSink(sink);

        s.noteTaskTime(7_000_000L);
        s.tickInstrumentation();
        s.tickInstrumentation();      // 没有新任务
        assertEquals(0L, sink.ticks.get(1).tickDurationNs(), "每 tick 上报后清零，不能跨 tick 累加");
    }

    @Test
    void negativeDurationsAreIgnored() {
        var s = scheduler();
        var sink = new RecordingSink();
        s.setProfileSink(sink);

        s.noteTaskTime(-5L);
        s.tickInstrumentation();
        assertEquals(0L, sink.ticks.get(0).tickDurationNs());
    }

    @Test
    void noSinkIsNoOp() {
        var s = scheduler();
        assertDoesNotThrow(s::tickInstrumentation);
    }

    @Test
    void throwingSinkDoesNotBreakScheduling() {
        var s = scheduler();
        s.setProfileSink(new RecordingSink() {
            @Override public void onTick(TickMetric m) { throw new IllegalStateException("boom"); }
        });
        var log = Logger.getLogger("Yeow");
        var prev = log.getLevel();
        try {
            log.setLevel(Level.OFF);   // 插桩失败会打一条 WARN，测试里静音
            assertDoesNotThrow(s::tickInstrumentation, "插桩属于只读观测，其故障绝不能影响调度");
        } finally {
            log.setLevel(prev);
        }
    }
}
