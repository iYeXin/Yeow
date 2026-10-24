package yeow.neoforge.v26;

import org.apache.logging.log4j.LogManager;
import yeow.neoforge.common.LogSink;

import java.util.logging.Level;

/**
 * JUL → log4j2（宿主的日志系统）。
 *
 * <p>不要直接写 {@code System.out}：NeoForge 控制台由 log4j 的 ConsoleAppender 独占，
 * 两个 writer 并发写同一 stdout 会互相截断（实测日志行在句子中间被切掉）。
 */
final class Log4jSink implements LogSink {
    private static final org.apache.logging.log4j.Logger LOG = LogManager.getLogger("Yeow");

    @Override
    public void log(Level level, String message, Throwable thrown) {
        int v = level != null ? level.intValue() : Level.INFO.intValue();
        if (v >= Level.SEVERE.intValue()) LOG.error(message, thrown);
        else if (v >= Level.WARNING.intValue()) LOG.warn(message, thrown);
        else if (v >= Level.INFO.intValue()) LOG.info(message, thrown);
        else if (v >= Level.FINE.intValue()) LOG.debug(message, thrown);
        else LOG.trace(message, thrown);
    }
}
