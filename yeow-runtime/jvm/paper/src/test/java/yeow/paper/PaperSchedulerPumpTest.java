package yeow.paper;

import org.junit.jupiter.api.Test;
import yeow.YeowConfig;
import yeow.profile.instrumentation.CommandMetric;
import yeow.profile.instrumentation.EventMetric;
import yeow.profile.instrumentation.JsPingMetric;
import yeow.profile.instrumentation.ProfileSink;
import yeow.profile.instrumentation.TaskMetric;
import yeow.profile.instrumentation.TickMetric;

import java.io.File;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 调度泵的顶层保护：{@code mainTickPump} 是 {@code runTaskTimer} 注册的**常驻**任务，
 * 异常一旦逃进宿主调度器，Yeow 的全部游戏任务就此停摆，而插件侧只表现为"任务不再返回"。
 *
 * <p>注入一个 {@code onTick} 必抛的 {@link ProfileSink}：插桩属于只读观测，其故障
 * **既不能抛出**、也不能让 tick 收尾逻辑半途而废。
 *
 * <p>空池时泵不会触碰 Bukkit API（{@code Tasks.execute} 不可达），因此可脱离服务器单测；
 * 用例同时断言 sink **确实被调用过**——否则"没抛异常"可能只是因为压根没执行到插桩。
 */
class PaperSchedulerPumpTest {

    /** 记录调用次数后抛错。 */
    private static final class ThrowingSink implements ProfileSink {
        int tickCalls;
        @Override public boolean taskSampled() { return true; }
        @Override public void onTick(TickMetric m) { tickCalls++; throw new IllegalStateException("sink boom"); }
        @Override public void onTask(TaskMetric m) {}
        @Override public void onEvent(EventMetric m) {}
        @Override public void onCommand(CommandMetric m) {}
        @Override public void onJsPing(JsPingMetric m) {}
    }

    private static PaperScheduler scheduler() {
        // 空池 → 不触碰 Bukkit（Tasks.execute 不可达）；runtime 在此路径未被使用
        return new PaperScheduler(new YeowConfig(new File("target/test-data-pump")), null);
    }

    /**
     * 本用例**故意**触发顶层保护的告警日志；把 "Yeow" logger 临时静音，避免每次都往
     * 标准测试输出里打两份堆栈（断言的是行为，不是日志）。
     */
    private static void withYeowLoggerSilenced(Runnable body) {
        var logger = java.util.logging.Logger.getLogger("Yeow");
        var prev = logger.getLevel();
        logger.setLevel(java.util.logging.Level.OFF);
        try {
            body.run();
        } finally {
            logger.setLevel(prev);
        }
    }

    @Test
    void pumpSurvivesThrowingProfileSink() {
        var scheduler = scheduler();
        var sink = new ThrowingSink();
        scheduler.setProfileSink(sink);

        withYeowLoggerSilenced(() -> assertDoesNotThrow(scheduler::mainTickPump, "插桩抛错不得逃出调度泵"));
        assertTrue(sink.tickCalls >= 1, "插桩必须真的被调用过（否则本用例会假绿）");
    }

    @Test
    void tickInstrumentationIsIsolated() {
        var scheduler = scheduler();
        var sink = new ThrowingSink();
        scheduler.setProfileSink(sink);

        withYeowLoggerSilenced(() -> assertDoesNotThrow(() -> scheduler.tickInstrumentation(System.nanoTime())));
        assertEquals(1, sink.tickCalls);
    }
}
