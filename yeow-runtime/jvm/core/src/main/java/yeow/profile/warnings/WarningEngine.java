package yeow.profile.warnings;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.function.LongSupplier;
import java.util.logging.Logger;

import yeow.PluginEntity;
import yeow.profile.ProfileConfig;
import yeow.profile.collector.WindowMetrics;

/**
 * 预警引擎：运行注册的检测器，按 (code, 插件) 聚合、计数并节流输出。
 *
 * <p><b>提醒策略（三次提醒 + 计数）</b>——统计与节流的粒度是 <b>(告警 code, 插件)</b>：
 * <ul>
 *   <li>同一检测器输出的不同 code（如 `event.slow` 与 `event.timeout`）**各自独立**计数与节流；
 *       无插件归属的全局告警（积压 / 饱和）归入 `*` 伪插件；</li>
 *   <li>每个**提醒窗口**（`profile.warn-cooldown-seconds`，默认 1800s = 30 分钟）内，同一 key 最多输出
 *       `profile.warn-max-prints` 次（默认 3），每次输出附带累计触发次数；</li>
 *   <li>超出上限后**只计数、不再输出**；下一个窗口的首次输出会附带上一窗口的合计
 *       （"xx 分钟内触发 xx 次（其中 xx 次未输出）"）；</li>
 *   <li>窗口在两种情况下结束：**距上次触发达到窗口长度**（连续 30 分钟没有再次触发 → 计数归零，
 *       "安静即恢复"）或**窗口自身到期**（持续高频触发时每 30 分钟滚动一次——否则超限后的合计
 *       永远没有输出机会）；</li>
 *   <li>同一窗口内同一 key 的多条告警合并为**一次触发**（打印其中一条样本 + 同类条数），
 *       避免一个窗口里的多条同类告警（如同一插件的多个事件类型）一次烧光提醒额度。</li>
 * </ul>
 *
 * <p>检测器不直接写日志--引擎是唯一输出口，便于替换（如转发到外部监控）。
 * 线程模型：{@link #process} 在主线程（窗口结束）；{@link #forget} 可能来自卸载线程；
 * 每个 key 的状态以自身监视器保护，输出在锁外完成（日志 I/O 不阻塞其它 key 的计数）。
 */
public final class WarningEngine {

    private static final Logger LOG = Logger.getLogger("Yeow");
    private static final String HELP_URL = "https://yexin.wiki/yeow/v1/runtime-warning";

    private static final String RED    = "\u001b[31m";
    private static final String YELLOW = "\u001b[33m";
    private static final String BLUE   = "\u001b[34m";
    private static final String RESET  = "\u001b[0m";

    private final ProfileConfig cfg;
    private final Function<String, PluginEntity> pluginLookup;
    private final LongSupplier clock;
    private final List<WarningDetector> detectors = new ArrayList<>();
    /** key = `code:插件`（无插件归属为 `code:*`）。 */
    private final Map<String, KeyState> states = new ConcurrentHashMap<>();

    public WarningEngine(ProfileConfig cfg, Function<String, PluginEntity> pluginLookup) {
        this(cfg, pluginLookup, System::nanoTime);
    }

    /** 时钟可注入（单调时钟，避免系统时间跳变影响窗口判定；测试注入假时钟）。 */
    WarningEngine(ProfileConfig cfg, Function<String, PluginEntity> pluginLookup, LongSupplier clock) {
        this.cfg = cfg;
        this.pluginLookup = pluginLookup;
        this.clock = clock;
    }

    public WarningEngine register(WarningDetector detector) {
        detectors.add(detector);
        return this;
    }

    public List<WarningDetector> detectors() {
        return detectors;
    }

    /** 插件卸载：丢弃其提醒计数（含待附加的上一窗口合计），避免状态泄漏与陈旧统计。 */
    public void forget(String plugin) {
        if (plugin == null || plugin.isEmpty()) return;
        String suffix = ":" + plugin;
        states.keySet().removeIf(k -> k.endsWith(suffix));
    }

    /** 处理一个窗口：运行全部检测器，按 (code, 插件) 合并为一次触发后计数并输出。 */
    public void process(WindowMetrics window) {
        for (var d : detectors) {
            List<Warning> warns;
            try {
                warns = d.check(window);
            } catch (Exception e) {
                LOG.warning("[Yeow] warning detector '" + d.code() + "' failed: " + e.getMessage());
                continue;
            }
            if (warns == null || warns.isEmpty()) continue;
            // 同一窗口内同一 key 的多条告警 → 一次触发（样本 + 条数）
            Map<String, List<Warning>> grouped = new LinkedHashMap<>();
            for (var w : warns) {
                if (w == null) continue;
                grouped.computeIfAbsent(keyOf(w), k -> new ArrayList<>()).add(w);
            }
            grouped.forEach((key, list) -> emit(key, list.get(0), list.size()));
        }
    }

    private static String keyOf(Warning w) {
        String plugin = w.plugin();
        return w.code() + ":" + (plugin == null || plugin.isEmpty() ? "*" : plugin);
    }

    /** 计数并决定是否输出；输出在状态锁之外完成。 */
    private void emit(String key, Warning sample, int merged) {
        long nowNs = clock.getAsLong();
        long windowNs = Math.max(1L, cfg.warnCooldownSec()) * 1_000_000_000L;
        int maxPrints = Math.max(0, cfg.warnMaxPrints());

        var st = states.computeIfAbsent(key, k -> new KeyState());
        PrintDecision decision;
        synchronized (st) {
            decision = st.onTrigger(nowNs, windowNs, maxPrints);
        }
        if (decision == null) return; // 超出提醒上限：只计数
        printBoxed(sample, decision, merged, windowNs);
    }

    private void printBoxed(Warning w, PrintDecision d, int merged, long windowNs) {
        String color = switch (w.level()) {
            case SEVERE -> RED;
            case WARN -> YELLOW;
            default -> BLUE;
        };
        String line = color + "\u2500".repeat(56) + RESET;

        var sb = new StringBuilder();
        sb.append("\n").append(line).append("\n");
        sb.append("  [Yeow] ").append(color).append(w.code()).append(RESET)
            .append(" · ").append(w.title());
        if (w.plugin() != null && !w.plugin().isEmpty()) {
            var entity = pluginLookup.apply(w.plugin());
            String tag = entity != null && entity.isVirtual() && entity.source() != null
                ? " (worker of " + entity.source() + ")" : "";
            sb.append("  - ").append(w.plugin()).append(tag);
        }
        sb.append("\n");
        sb.append(statLine(d, merged, windowNs)).append("\n");
        if (d.firstOfWindow() && d.havePrev()) sb.append(prevLine(d, windowNs)).append("\n");
        for (String l : w.lines()) {
            sb.append("  ").append(l).append("\n");
        }
        sb.append("  Help: ").append(HELP_URL).append("\n");
        sb.append(line).append("\n");
        LOG.warning(sb.toString());
    }

    /** 提醒统计行：本窗口第几次输出 / 累计触发次数 / 是否已达上限（/ 本窗口合并了几条同类告警）。 */
    private static String statLine(PrintDecision d, int merged, long windowNs) {
        var sb = new StringBuilder(" 提醒 ").append(d.printNo()).append('/').append(d.maxPrints())
            .append('：').append(humanDuration(windowNs)).append("窗口内已触发 ").append(d.triggers()).append(" 次");
        if (d.printNo() >= d.maxPrints()) sb.append("（已达上限，此后只计数不再输出）");
        if (merged > 1) sb.append("；本窗口同类告警 ").append(merged).append(" 条");
        sb.append('。');
        return sb.toString();
    }

    /** 上一窗口的合计（仅当它有未输出的触发时才附加）："xx 分钟内触发 xx 次（其中 xx 次未输出）"。 */
    private static String prevLine(PrintDecision d, long windowNs) {
        return " 上轮：" + humanDuration(windowNs) + "内触发 " + d.prevTriggers()
            + " 次（其中 " + d.prevSuppressed() + " 次未输出）。";
    }

    /** 人类可读时长（窗口展示；秒级以下按 1 秒计）。 */
    static String humanDuration(long ns) {
        long sec = Math.max(1, Math.round(ns / 1_000_000_000.0));
        if (sec % 60 == 0) return (sec / 60) + " 分钟";
        if (sec < 60) return sec + " 秒";
        return (sec / 60) + " 分 " + (sec % 60) + " 秒";
    }

    /** 一次输出的统计快照（在状态锁内生成，锁外使用）。 */
    private record PrintDecision(
        int printNo,
        int maxPrints,
        int triggers,
        boolean firstOfWindow,
        boolean havePrev,
        int prevTriggers,
        int prevSuppressed
    ) {}

    /**
     * 单个 (code, 插件) 的提醒状态。
     *
     * <p>窗口语义：{@code windowStartNs} 为本窗口首次触发时刻，{@code lastTriggerNs} 为最近一次触发。
     * 两种情况结束本窗口：**距上次触发足够久**（默认 30 分钟没有再次触发 → 计数归零）或
     * **窗口自身到期**（持续高频触发时也要定期输出合计，否则"超限后只计数"的信息永远看不到）。
     */
    private static final class KeyState {
        private long windowStartNs;
        private long lastTriggerNs;
        private int triggers;
        private int prints;
        // 上一个窗口的统计（仅当存在"未输出的触发"时才保留，用于下一次输出的附加说明）
        private int prevTriggers;
        private int prevSuppressed;
        private boolean havePrev;

        /** 记录一次触发；达到输出上限时返回 null（只计数）。 */
        PrintDecision onTrigger(long nowNs, long windowNs, int maxPrints) {
            if (lastTriggerNs != 0
                && (nowNs - lastTriggerNs >= windowNs || nowNs - windowStartNs >= windowNs)) {
                closeWindow();
            }
            if (triggers == 0) windowStartNs = nowNs;
            triggers++;
            lastTriggerNs = nowNs;
            if (prints >= maxPrints) return null;
            prints++;
            return new PrintDecision(prints, maxPrints, triggers, prints == 1,
                havePrev, prevTriggers, prevSuppressed);
        }

        /** 窗口结束：仅当有未输出的触发时保留合计（否则用户已经看到全部内容，无需再报）。 */
        private void closeWindow() {
            int suppressed = triggers - prints;
            if (triggers > 0 && suppressed > 0) {
                havePrev = true;
                prevTriggers = triggers;
                prevSuppressed = suppressed;
            } else {
                havePrev = false;
            }
            triggers = 0;
            prints = 0;
        }
    }
}
