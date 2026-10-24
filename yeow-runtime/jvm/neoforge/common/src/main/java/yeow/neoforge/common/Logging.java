package yeow.neoforge.common;

import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

/**
 * 运行时日志入口：JUL logger {@code "Yeow"}（与 core 内部使用的一致）→ {@link LogSink}。
 *
 * <p>core 的所有组件都用 {@code Logger.getLogger("Yeow")}，因此这里装一次 handler 即可让
 * core/平台的日志都走宿主的日志系统。
 */
public final class Logging {
    private static final Logger LOG = Logger.getLogger("Yeow");
    private static volatile LogSink sink;

    private Logging() { }

    /** 安装落点（幂等）。重复调用只替换 sink，不会叠加 handler。 */
    public static synchronized void install(LogSink s) {
        sink = s;
        LOG.setUseParentHandlers(false);
        for (var h : LOG.getHandlers()) {
            if (h instanceof SinkHandler) return;
        }
        LOG.addHandler(new SinkHandler());
        LOG.setLevel(Level.INFO);
    }

    public static Logger logger() { return LOG; }

    private static final class SinkHandler extends Handler {
        @Override public void publish(LogRecord r) {
            var s = sink;
            if (s == null || r == null) return;
            try { s.log(r.getLevel(), r.getMessage(), r.getThrown()); }
            catch (Throwable ignored) { /* 日志失败不得影响业务 */ }
        }
        @Override public void flush() { }
        @Override public void close() { }
    }
}
