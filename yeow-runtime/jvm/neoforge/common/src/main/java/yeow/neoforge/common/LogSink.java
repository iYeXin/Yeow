package yeow.neoforge.common;

import java.util.logging.Level;

/**
 * 日志落点（版本层用该平台的日志实现，例如 log4j2）。
 *
 * <p>为什么不让 common 直接写 {@code System.out}：宿主控制台通常只有一个 writer（log4j 的
 * ConsoleAppender），两个 writer 并发写同一 stdout 会互相截断（实测日志行在句子中间被切掉）。
 * common 只发 JUL 记录，落点由版本层决定（26.x：同名 log4j logger）。
 */
public interface LogSink {
    void log(Level level, String message, Throwable thrown);
}
