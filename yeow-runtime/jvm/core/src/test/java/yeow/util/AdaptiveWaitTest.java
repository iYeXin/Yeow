package yeow.util;

import org.junit.jupiter.api.Test;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

class AdaptiveWaitTest {

    @Test
    void returnsImmediatelyWhenAlreadyDone() {
        long t0 = System.nanoTime();
        AdaptiveWait.until(t0 + 1_000_000_000L, () -> true, () -> false);
        assertTrue(System.nanoTime() - t0 < 50_000_000L, "done 必须先于自旋检查");
    }

    @Test
    void drainsUntilDone() {
        var drains = new AtomicInteger();
        var done = new AtomicBoolean();
        AdaptiveWait.until(System.nanoTime() + 1_000_000_000L, done::get, () -> {
            if (drains.incrementAndGet() >= 3) done.set(true);
            return true; // 每轮都"排空到任务" → 一直留在自旋窗口
        });
        assertTrue(done.get());
        assertTrue(drains.get() >= 3);
    }

    @Test
    void parksAndRechecksWithinDeadline() {
        long t0 = System.nanoTime();
        // 无任务、无完成信号：必须按 deadline 返回，而不是无限 park
        AdaptiveWait.until(t0 + 30_000_000L, () -> false, () -> false);
        long elapsed = System.nanoTime() - t0;
        assertTrue(elapsed >= 20_000_000L, "不应早于 deadline 太多: " + elapsed);
        assertTrue(elapsed < 500_000_000L, "不应远超 deadline: " + elapsed);
    }

    @Test
    void recoversAfterParkPhase() {
        var calls = new AtomicInteger();
        var done = new AtomicBoolean();
        // 前两轮没有任务（进入 park），第三轮起排空到任务并完成——验证"从 park 回到自旋"
        AdaptiveWait.until(System.nanoTime() + 2_000_000_000L, done::get, () -> {
            int n = calls.incrementAndGet();
            if (n >= 3) done.set(true);
            return n >= 3;
        });
        assertTrue(done.get());
        assertTrue(calls.get() >= 3);
    }
}
