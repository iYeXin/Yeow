package yeow;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.concurrent.ConcurrentHashMap;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 全局任务 id 分配（core 层）：进程内单调递增、唯一、并发安全。 */
class TaskIdsTest {

    @Test
    void monotonicAndCurrent() {
        long a = TaskIds.next();
        long b = TaskIds.next();
        long c = TaskIds.next();
        assertTrue(b > a, "next() should be monotonic");
        assertTrue(c > b, "next() should be monotonic");
        assertTrue(TaskIds.current() >= c, "current() should reflect the largest allocated id");
    }

    @Test
    void concurrentAllocationIsUnique() throws InterruptedException {
        int threads = 8;
        int per = 2000;
        var seen = ConcurrentHashMap.<Long>newKeySet();
        var pool = new ArrayList<Thread>();
        for (int i = 0; i < threads; i++) {
            var t = new Thread(() -> { for (int j = 0; j < per; j++) seen.add(TaskIds.next()); });
            pool.add(t);
            t.start();
        }
        for (var t : pool) t.join();
        assertEquals(threads * per, seen.size(), "concurrent allocation must not produce duplicates");
    }
}
