package yeow.util;

import java.util.concurrent.locks.LockSupport;
import java.util.function.BooleanSupplier;

/**
 * 事件/补全/权限检查等待期间的自适应等待（替代纯自旋）。
 *
 * <p>语义（用户给定）：
 * <ol>
 *   <li>先在 **100µs 自旋窗口**内反复「排空任务 → 检查完成」；窗口内一旦排空到任务，
 *       窗口重新计时（低延迟快路径）；</li>
 *   <li>窗口内没有任何任务 → {@code parkNanos(100µs)}，醒来先排空；排到任务就回到 1，
 *       没排到继续 park，直到超时。</li>
 * </ol>
 *
 * <p>为什么这样切：等待期的任务（`event.complete` / `command.tabComplete` / `permission.complete`）
 * 通常在几十微秒内到达，自旋窗口足以覆盖——保持原有延迟；只有 handler 真的慢（>100µs）时才退避，
 * 把等待线程的 CPU 让出来（此前是纯自旋烧满一个核）。
 *
 * <p>调用方约定：{@code drain} 只做「就地执行已入队任务」，返回是否执行了至少一个；
 * 非主线程无法执行平台 API 时让 {@code drain} 返回 false（仍会正常退避）。
 */
public final class AdaptiveWait {
    /** 低延迟自旋窗口（从最后一次排空到任务算起）。 */
    public static final long SPIN_NANOS = 100_000L;
    /** 退避后每次 park 的时长；醒来即检查。 */
    public static final long PARK_NANOS = 100_000L;

    private AdaptiveWait() {}

    public static void until(long deadlineNanos, BooleanSupplier done, BooleanSupplier drain) {
        long spinUntil = System.nanoTime() + SPIN_NANOS;
        for (;;) {
            if (done.getAsBoolean()) return;
            long now = System.nanoTime();
            if (now >= deadlineNanos) return;
            if (drain.getAsBoolean()) {
                // 排空到任务：回到自旋窗口（完成信号可能紧接着就到）
                spinUntil = System.nanoTime() + SPIN_NANOS;
                continue;
            }
            if (now < spinUntil) {
                Thread.onSpinWait();
                continue;
            }
            LockSupport.parkNanos(PARK_NANOS);
        }
    }
}
