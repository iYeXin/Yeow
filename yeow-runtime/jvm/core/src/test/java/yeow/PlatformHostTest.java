package yeow;

import com.google.gson.JsonObject;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.logging.Logger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * 宿主线程 hop 原语（{@link PlatformHost#onGameThreadAndWait}）。
 *
 * <p>用途：卸载/重载的**阻塞部分**留在调用线程（等 JS 线程退出），而宿主 API 部分
 * （命令表注销 / GUI 与 BossBar 释放 / 建议树同步）必须回到游戏线程——dev 热重载在
 * WebSocket 线程、挂起自恢复在 recovery 线程发起，二者都在游戏线程之外。
 */
class PlatformHostTest {

    /** 伪宿主：一个单线程"游戏线程"+ 可注入的调度行为。 */
    private static final class FakeHost implements PlatformHost {
        final ExecutorService game = Executors.newSingleThreadExecutor(r -> {
            var t = new Thread(r, "fake-game");
            t.setDaemon(true);
            return t;
        });
        final AtomicBoolean onGameThreadNow = new AtomicBoolean(false);
        final AtomicReference<String> ranOn = new AtomicReference<>();
        final AtomicInteger scheduled = new AtomicInteger();
        final List<String> warnings = java.util.Collections.synchronizedList(new ArrayList<>());
        /** true = 更本不执行调度的任务（模拟游戏线程一直没空）。 */
        volatile boolean dropScheduled = false;

        @Override public Logger logger() {
            return new Logger("test", null) {
                @Override public void warning(String msg) { warnings.add(msg); }
            };
        }
        @Override public String minecraftVersion() { return "test"; }
        @Override public String runtimeVersion() { return "test"; }
        @Override public String platformName() { return "test"; }
        @Override public File dataFolder() { return new File("target/test-data"); }
        @Override public boolean isGameThread() { return onGameThreadNow.get(); }
        @Override public void onGameThread(Runnable r) {
            scheduled.incrementAndGet();
            if (dropScheduled) return;
            game.execute(() -> {
                onGameThreadNow.set(true);
                try { r.run(); } finally { onGameThreadNow.set(false); }
            });
        }
        @Override public void purgePlatformResources(String pluginName) {}
        @Override public void syncCommands() {}
    }

    private static void onGameThread(FakeHost host, Runnable body) {
        host.onGameThreadNow.set(true);
        try { body.run(); } finally { host.onGameThreadNow.set(false); }
    }

    @Test
    void runsInlineWhenAlreadyOnGameThread() throws Exception {
        var host = new FakeHost();
        var ran = new AtomicBoolean();
        try {
            onGameThread(host, () -> assertTrue(host.onGameThreadAndWait(() -> {
                ran.set(true);
                host.ranOn.set(Thread.currentThread().getName());
            }, 2000, "inline"), "should execute inline"));

            assertTrue(ran.get());
            assertEquals(0, host.scheduled.get(), "must not schedule when already on the game thread");
            assertEquals(Thread.currentThread().getName(), host.ranOn.get());
        } finally {
            host.game.shutdownNow();
        }
    }

    @Test
    void hopsToGameThreadAndWaits() throws Exception {
        var host = new FakeHost();
        var ran = new AtomicBoolean();
        try {
            // 调用方在测试线程（非游戏线程）
            assertTrue(host.onGameThreadAndWait(() -> {
                assertTrue(host.isGameThread(), "must run on the game thread");
                ran.set(true);
                host.ranOn.set(Thread.currentThread().getName());
            }, 5000, "hop"));

            assertTrue(ran.get());
            assertEquals(1, host.scheduled.get());
            assertEquals("fake-game", host.ranOn.get());
        } finally {
            host.game.shutdownNow();
        }
    }

    @Test
    void returnsFalseAndWarnsWhenGameThreadNeverRunsIt() throws Exception {
        var host = new FakeHost();
        host.dropScheduled = true;
        try {
            assertFalse(host.onGameThreadAndWait(() -> fail("must not run"), 200, "purge plugin X"));
            assertEquals(1, host.warnings.size(), "timeout must be reported, not silent: " + host.warnings);
            assertTrue(host.warnings.get(0).contains("purge plugin X"), host.warnings.get(0));
        } finally {
            host.game.shutdownNow();
        }
    }

    @Test
    void swallowsAndReportsRunnableFailure() throws Exception {
        var host = new FakeHost();
        try {
            // 宿主结构在游戏线程上抛错：不得把异常抛回调用线程（调用线程还要继续卸载流程）
            assertTrue(host.onGameThreadAndWait(() -> { throw new IllegalStateException("host boom"); },
                5000, "purge plugin Y"));
            assertEquals(1, host.warnings.size(), host.warnings.toString());
            assertTrue(host.warnings.get(0).contains("host boom"), host.warnings.get(0));
        } finally {
            host.game.shutdownNow();
        }
    }

    @Test
    void nullRunnableIsNoop() {
        var host = new FakeHost();
        try {
            assertTrue(host.onGameThreadAndWait(null, 100, "nothing"));
            assertEquals(0, host.scheduled.get());
        } finally {
            host.game.shutdownNow();
        }
    }
}
