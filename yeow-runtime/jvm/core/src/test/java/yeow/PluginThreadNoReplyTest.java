package yeow;

import com.google.gson.JsonObject;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.io.File;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.logging.Logger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * task 帧的两种**非阻塞语义**（控制帧重构的回归守护）。
 *
 * <p>背景：`event.complete` / `command.tabComplete` 此前用空 `cb` 发送——而空 `cb` 在
 * {@link RuntimeCore#submitTask} 里是**同步阻塞**（走 {@code future.get(task-sync-timeout-ms)}），
 * 于是**每个事件**都要让插件的 JS 线程 park 一次跨线程往返。改为 `noReply: true` 后：
 * <ul>
 *   <li>任务仍在游戏线程执行（事件桥自旋时取走并应用 mods），</li>
 *   <li>但**不回投结果**、JS 线程立即返回。</li>
 * </ul>
 *
 * <p>本用例同时钉住两件事：`noReply` 必须走 async 通道；**空 `cb` 的同步语义不得被顺手改掉**
 * （否则事件桥的等待会被误伤——那是一条独立契约）。
 */
class PluginThreadNoReplyTest {

    /** 记录日志行，供测试等待插件侧的可观测信号。 */
    private static final class Host implements PlatformHost {
        final List<String> lines = new CopyOnWriteArrayList<>();
        private final File data;

        Host(File data) { this.data = data; }

        @Override public Logger logger() {
            return new Logger("test", null) {
                @Override public void info(String msg) { lines.add(msg); }
                @Override public void warning(String msg) { lines.add("WARN " + msg); }
                @Override public void severe(String msg) { lines.add("SEVERE " + msg); }
            };
        }
        @Override public String minecraftVersion() { return "test"; }
        @Override public String runtimeVersion() { return "test"; }
        @Override public String platformName() { return "test"; }
        @Override public File dataFolder() { return data; }
        @Override public boolean isGameThread() { return true; }
        @Override public void onGameThread(Runnable r) { r.run(); }
        @Override public void purgePlatformResources(String pluginName) {}
        @Override public void syncCommands() {}
    }

    /** 记录提交路由；两种提交都立即完成（本用例只关心"走了哪条通道"）。 */
    private static final class RecordingScheduler implements TaskScheduler {
        final AtomicInteger sync = new AtomicInteger();
        final AtomicInteger async = new AtomicInteger();
        @Override public void start() {}
        @Override public void shutdown() {}
        @Override public void submitGameSync(long id, String type, JsonObject p, CompletableFuture<Object> f, Priority pr, String plugin) {
            sync.incrementAndGet();
            f.complete(null);
        }
        @Override public void submitGameAsync(long id, String type, JsonObject p, Consumer<Object> cb, Priority pr, String plugin) {
            async.incrementAndGet();
            cb.accept(null);
        }
        @Override public void purgePluginTasks(String pluginName) {}
    }

    private static String resource(String path) throws Exception {
        try (InputStream is = PluginThreadNoReplyTest.class.getResourceAsStream(path)) {
            assertNotNull(is, "缺少引导脚本资源：" + path);
            return new String(is.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private static boolean awaitLine(List<String> lines, String exact, long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            if (lines.contains(exact)) return true;
            try { Thread.sleep(20); } catch (InterruptedException e) { Thread.currentThread().interrupt(); return false; }
        }
        return false;
    }

    @Test
    @Timeout(30)
    void noReplyIsAsyncAndEmptyCbStaysSync() throws Exception {
        var data = new File("target/test-data-noreply");
        var host = new Host(data);
        var sched = new RecordingScheduler();
        var core = new RuntimeCore(host, new YeowConfig(data), sched);
        var initCode = resource("/js/polyfill.js") + "\n" + resource("/js/init.js");
        var code = """
            (function () {
              // ① 控制帧：无回执异步——不得阻塞 JS 线程，也不得回投结果
              $send('task', 'player.get', { params: { uuid: 'u1' }, noReply: true });
              $send('log', 'INFO', { message: 'AFTER noReply' });
              // ② 对照：空 cb 仍是"同步执行、不关心结果"（独立契约，不得一并改掉）
              $send('task', 'player.get', { params: { uuid: 'u2' }, cb: '' });
              $send('log', 'INFO', { message: 'AFTER empty-cb' });
            })();
            """;
        var pt = new PluginThread("noreply", "1.0", "tester", "none.jar", null, initCode, code,
            core, java.util.Set.of(), NativeManifest.EMPTY);
        try {
            pt.start();
            assertTrue(awaitLine(host.lines, "AFTER empty-cb", 15_000),
                "插件入口未跑完（noReply 是否阻塞了 JS 线程？）：" + host.lines);
            assertEquals(1, sched.async.get(), "noReply 应走 submitGameAsync（无回执，不阻塞）");
            assertEquals(1, sched.sync.get(), "空 cb 必须仍走 submitGameSync（同步语义独立）");
        } finally {
            pt.stopAndWait();
        }
    }
}
