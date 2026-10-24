package yeow.profile.warnings;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import yeow.profile.ProfileConfig;

import java.util.ArrayList;
import java.util.List;
import java.util.function.LongSupplier;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * 预警引擎的"三次提醒 + 计数"策略（0.9.0）：
 * 窗口默认 30 分钟、输出上限默认 3；超限只计数；下一个窗口首次输出附带上一窗口合计；
 * 连续安静一个窗口后计数归零（不留历史）。
 *
 * <p>用假时钟推进窗口、脚本化检测器投递告警、日志 Handler 捕获输出框。
 */
class WarningEngineTest {

    /** 默认配置（warn-cooldown-seconds=1800 / warn-max-prints=3，与生成的 config.yml 一致）。 */
    private static final ProfileConfig CFG = ProfileConfig.from(
        new yeow.YeowConfig(new java.io.File("target/test-data")));

    private static final long WINDOW_MS = 1800_000L;

    private static long ns(long ms) { return ms * 1_000_000L; }

    // ── 测试替身 ──────────────────────────────────────────────────

    /** 假时钟（单调纳秒）。 */
    private static final class FakeClock implements LongSupplier {
        long value;
        @Override public long getAsLong() { return value; }
        void advanceMs(long ms) { value += ns(ms); }
    }

    /** 脚本化检测器：每次 check 返回预先排入的告警（不依赖窗口内容）。 */
    private static final class ScriptedDetector implements WarningDetector {
        private final String code;
        private final List<Warning> queued = new ArrayList<>();
        ScriptedDetector(String code) { this.code = code; }
        ScriptedDetector push(Warning w) { queued.add(w); return this; }
        @Override public String code() { return code; }
        @Override public List<Warning> check(yeow.profile.collector.WindowMetrics w) {
            var out = List.copyOf(queued);
            queued.clear();
            return out;
        }
    }

    private static Warning warn(String code, String plugin) {
        return new Warning(WarningLevel.WARN, code, plugin, "test warning", List.of(" detail line"));
    }

    /** 捕获 "Yeow" logger 输出（每个元素 = 一个告警框）。 */
    private static final class CapturingHandler extends Handler {
        final List<String> boxes = new ArrayList<>();
        @Override public void publish(LogRecord r) { boxes.add(String.valueOf(r.getMessage())); }
        @Override public void flush() {}
        @Override public void close() {}
        String last() { return boxes.get(boxes.size() - 1); }
    }

    /** 去掉告警框里的 ANSI 颜色序列（断言只看文本）。 */
    private static String plain(String box) {
        return box.replaceAll("\u001b\\[[0-9;]*m", "");
    }

    private final FakeClock clock = new FakeClock();
    private final ScriptedDetector detector = new ScriptedDetector("test.detector");
    private final CapturingHandler logs = new CapturingHandler();
    private Logger logger;
    private boolean hadParentHandlers;

    @BeforeEach
    void attachLogger() {
        logger = Logger.getLogger("Yeow");
        hadParentHandlers = logger.getUseParentHandlers();
        logger.setUseParentHandlers(false);
        logger.addHandler(logs);
    }

    @AfterEach
    void detachLogger() {
        logger.removeHandler(logs);
        logger.setUseParentHandlers(hadParentHandlers);
    }

    /** 使用假时钟的引擎（包内构造器）。 */
    private WarningEngine engine() {
        return new WarningEngine(CFG, n -> null, clock).register(detector);
    }

    /** 同一窗口内连续触发 n 次（每次间隔 20s，远小于窗口）。 */
    private void triggerRepeatedly(WarningEngine e, String code, String plugin, int times) {
        for (int i = 0; i < times; i++) {
            detector.push(warn(code, plugin));
            e.process(null);
            clock.advanceMs(20_000);
        }
    }

    // ── 用例 ──────────────────────────────────────────────────────

    @Test
    void printsThreeTimesThenCountsSilently() {
        var e = engine();
        triggerRepeatedly(e, "event.slow", "p", 6);

        assertEquals(3, logs.boxes.size(), "同一窗口内默认只输出 3 次");
        assertTrue(logs.boxes.get(0).contains("提醒 1/3"), logs.boxes.get(0));
        assertTrue(logs.boxes.get(1).contains("提醒 2/3"), logs.boxes.get(1));
        assertTrue(logs.boxes.get(2).contains("提醒 3/3"), logs.boxes.get(2));
        assertTrue(logs.boxes.get(2).contains("已触发 3 次"), logs.boxes.get(2));
        assertTrue(logs.boxes.get(2).contains("此后只计数不再输出"), logs.boxes.get(2));
    }

    @Test
    void nextWindowReportsSuppressedTotal() {
        var e = engine();
        triggerRepeatedly(e, "event.slow", "p", 6); // 3 输出 + 3 未输出
        clock.advanceMs(WINDOW_MS);                 // 安静超过一个窗口 → 上一窗口过期
        detector.push(warn("event.slow", "p"));
        e.process(null);

        assertEquals(4, logs.boxes.size());
        String last = logs.last();
        assertTrue(last.contains("提醒 1/3"), last);
        assertTrue(last.contains("已触发 1 次"), last);
        assertTrue(last.contains("上轮：30 分钟内触发 6 次（其中 3 次未输出）"), last);
    }

    @Test
    void windowAlsoRollsWhileTriggersKeepComing() {
        var e = engine();
        // 每 20s 一次、连续跑满一个窗口（1800s / 20s = 90 次）：只输出 3 次，其余只计数
        for (int i = 0; i < 90; i++) {
            detector.push(warn("event.slow", "p"));
            e.process(null);
            clock.advanceMs(20_000);
        }
        assertEquals(3, logs.boxes.size(), "窗口内只输出 3 次");

        // 第 91 次触发时窗口自身到期 → 滚动并附带上一窗口合计（这正是"超限后只计数"唯一能看到合计的时机）
        detector.push(warn("event.slow", "p"));
        e.process(null);
        assertEquals(4, logs.boxes.size());
        String last = logs.last();
        assertTrue(last.contains("提醒 1/3"), last);
        assertTrue(last.contains("已触发 1 次"), last);
        assertTrue(last.contains("上轮：30 分钟内触发 90 次（其中 87 次未输出）"), last);
    }

    @Test
    void noSummaryWhenNothingWasSuppressed() {
        var e = engine();
        triggerRepeatedly(e, "event.slow", "p", 3); // 恰好用完额度，无未输出
        clock.advanceMs(WINDOW_MS);
        detector.push(warn("event.slow", "p"));
        e.process(null);

        String last = logs.last();
        assertTrue(last.contains("提醒 1/3"), last);
        assertTrue(last.contains("已触发 1 次"), last);
        assertFalse(last.contains("上轮"), "没有未输出的触发时不应附加上一窗口合计：" + last);
    }

    @Test
    void differentCodesOfOneDetectorAreCountedSeparately() {
        var e = engine();
        detector.push(warn("event.slow", "p")).push(warn("event.timeout", "p"));
        e.process(null);
        assertEquals(2, logs.boxes.size(), "同一检测器的不同 code 各自计数（旧实现共用一个节流键）");

        for (int i = 0; i < 3; i++) { // 两个 code 各再用 2 次额度，第 3 次超限
            detector.push(warn("event.slow", "p")).push(warn("event.timeout", "p"));
            e.process(null);
            clock.advanceMs(10_000);
        }
        assertEquals(2 + 4, logs.boxes.size());
    }

    @Test
    void differentPluginsAreCountedSeparately() {
        var e = engine();
        detector.push(warn("event.slow", "a")).push(warn("event.slow", "b"));
        e.process(null);
        assertEquals(2, logs.boxes.size());
        assertTrue(logs.boxes.stream().anyMatch(b -> b.contains("- a")), logs.boxes.toString());
        assertTrue(logs.boxes.stream().anyMatch(b -> b.contains("- b")), logs.boxes.toString());
    }

    @Test
    void sameKeyWithinOneWindowCountsOnceAndMentionsMergedWarnings() {
        var e = engine();
        for (int i = 0; i < 5; i++) detector.push(warn("event.slow", "p")); // 一个窗口内 5 条同类
        e.process(null);

        assertEquals(1, logs.boxes.size(), "同一窗口内同类告警合并为一次触发");
        assertTrue(logs.last().contains("已触发 1 次"), logs.last());
        assertTrue(logs.last().contains("本窗口同类告警 5 条"), logs.last());
    }

    @Test
    void globalWarningsUseStarPseudoPlugin() {
        var e = engine();
        triggerRepeatedly(e, "scheduler.saturated", null, 4);

        assertEquals(3, logs.boxes.size());
        String titleLine = plain(logs.last()).lines()
            .filter(l -> l.contains("scheduler.saturated")).findFirst().orElse("");
        assertTrue(titleLine.endsWith("test warning"), "无插件归属时不输出插件名：" + titleLine);
    }

    @Test
    void forgetDropsCountersOnPluginUnload() {
        var e = engine();
        triggerRepeatedly(e, "event.slow", "p", 6);
        e.forget("p");
        clock.advanceMs(WINDOW_MS);
        detector.push(warn("event.slow", "p"));
        e.process(null);

        String last = logs.last();
        assertTrue(last.contains("提醒 1/3"), last);
        assertTrue(last.contains("已触发 1 次"), last);
        assertFalse(last.contains("上轮"), "卸载后不应残留上一周期的统计：" + last);
    }

    @Test
    void humanDurationFormatsSpans() {
        assertEquals("30 分钟", WarningEngine.humanDuration(ns(1800_000L)));
        assertEquals("45 秒", WarningEngine.humanDuration(ns(45_000L)));
        assertEquals("1 分 30 秒", WarningEngine.humanDuration(ns(90_000L)));
        assertEquals("2 分 1 秒", WarningEngine.humanDuration(ns(121_000L)));
    }
}
