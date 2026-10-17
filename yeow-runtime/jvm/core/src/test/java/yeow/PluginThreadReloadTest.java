package yeow;

import com.google.gson.JsonObject;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;
import yeow.profile.instrumentation.ProfileSink;

import java.io.File;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.logging.Logger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * {@link PluginThread} 的生命周期与**热重载**不变量（此前该类零单测覆盖）。
 *
 * <p>回归守护：`run()` 每次启动都会重建 timer 执行器并注册"HTTP 挂起清扫"，而
 * {@code cleanupResources()}（{@code reloadInternal} 与卸载都走）会取消这些定时任务。
 * 曾用一次性布尔守卫"只在首次注册清扫"，且该守卫**不随 run() 重置**——于是
 * {@code reloadInternal}（dev WebSocket 热重载，**复用同一个 PluginThread 对象**）之后，
 * JS 侧从不 `respond` 的 HTTP 请求再也不会被清扫：{@code httpPending} 无界增长、
 * 客户端连接永久挂起。
 *
 * <p>注意区分两条重载路径（这正是一次负向测试纠正了判断的地方）：
 * <ul>
 *   <li>{@code /yeow reload} → {@code RuntimeCore.unloadPlugin + registerPlugin}，
 *       **新建** PluginThread 实体——守卫即便不重置也不会暴露问题；</li>
 *   <li>dev 热重载 → {@link PluginThread#reloadInternal(String)}，**复用本对象**——缺陷只在这条路径上。</li>
 * </ul>
 * 因此本用例直接驱动 {@code reloadInternal}，而不是通过管理命令。
 */
class PluginThreadReloadTest {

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

    /** 任务全部同步落地（本用例不关心调度语义）。 */
    private static final class StubScheduler implements TaskScheduler {
        @Override public void start() {}
        @Override public void shutdown() {}
        @Override public void submitGameSync(long id, String type, JsonObject p, CompletableFuture<Object> f, Priority pr, String plugin) { f.complete(null); }
        @Override public void submitGameAsync(long id, String type, JsonObject p, Consumer<Object> cb, Priority pr, String plugin) { cb.accept(null); }
        @Override public void purgePluginTasks(String pluginName) {}
    }

    private static String resource(String path) throws Exception {
        try (InputStream is = PluginThreadReloadTest.class.getResourceAsStream(path)) {
            assertNotNull(is, "缺少引导脚本资源：" + path);
            return new String(is.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    /** 让插件在每次入口执行时自建一个 HTTP server，并把端口经 log 通道报给宿主。 */
    private static String userCode(String tag) {
        // 注意：`http.listen` 是**同步**节点（结果直接作为 `$send` 返回值），不走回调。
        // `callbackId` 是**必需**的（请求回调的投递目标）；`pluginName` 是协议遗留、运行时不读取。
        return """
            (function () {
              var cb = _registerCallback(function () {}, { persistent: true });
              var r = $send('http', 'listen', { pluginName: 't', callbackId: cb, port: 0 });
              $send('log', 'INFO', { message: 'LISTEN %s ' + r.port });
            })();
            """.formatted(tag);
    }

    /** 等待某条日志出现（返回是否等到）。 */
    private static boolean awaitLine(List<String> lines, java.util.function.Predicate<String> pred, long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            if (lines.stream().anyMatch(pred)) return true;
            try { Thread.sleep(20); } catch (InterruptedException e) { Thread.currentThread().interrupt(); return false; }
        }
        return false;
    }

    private static int portFrom(String line) {
        return Integer.parseInt(line.substring(line.lastIndexOf(' ') + 1).trim());
    }

    @Test
    @Timeout(90)
    void httpSweepSurvivesReloadInternal() throws Exception {
        var data = new File("target/test-data-reload");
        var runtimeDir = new File(data, "runtime");
        runtimeDir.mkdirs();
        // 把清扫压到秒级：默认 30s 超时 + 10s 扫描会让本用例等待过久
        Files.writeString(new File(runtimeDir, "config.yml").toPath(),
            "http:\n  pending-timeout-ms: 1500\n  sweep-interval-ms: 300\n");

        var host = new Host(data);
        var core = new RuntimeCore(host, new YeowConfig(data), new StubScheduler());
        var initCode = resource("/js/polyfill.js") + "\n" + resource("/js/init.js");
        // `http:*` 属默认拒绝节点（见 PermissionGate.DEFAULT_DENIED）：插件必须显式声明
        var pt = new PluginThread("t", "1.0", "tester", "none.jar", null, initCode, userCode("v1"),
            core, java.util.Set.of("http:*", "log:*"), NativeManifest.EMPTY);

        try {
            pt.start();
            assertTrue(awaitLine(host.lines, l -> l.startsWith("LISTEN v1 "), 15_000),
                "插件首次入口未上报监听端口：" + host.lines);

            // ① 热重载（**复用同一 PluginThread 对象**：run() 重建 timer 与清扫任务）
            assertTrue(pt.reloadInternal(userCode("v2")), "reloadInternal 不应强杀");
            assertTrue(awaitLine(host.lines, l -> l.startsWith("LISTEN v2 "), 15_000),
                "重载后插件未重新执行入口：" + host.lines);
            int port = portFrom(host.lines.stream().filter(l -> l.startsWith("LISTEN v2 ")).findFirst().orElseThrow());

            // ② 重载后发一个**永不应答**的请求：运行时必须在 pending-timeout + sweep-interval
            //    之后回 503 并关闭。缺陷版本下清扫任务已随 cleanupResources 取消且不再注册，
            //    这里会一直挂到超时。
            var client = HttpClient.newBuilder().connectTimeout(java.time.Duration.ofSeconds(5)).build();
            var req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/hang"))
                .timeout(java.time.Duration.ofSeconds(20)).GET().build();
            long t0 = System.currentTimeMillis();
            var res = client.send(req, HttpResponse.BodyHandlers.ofString());
            long elapsed = System.currentTimeMillis() - t0;

            assertEquals(503, res.statusCode(), "从未应答的请求应被清扫为 503");
            assertTrue(elapsed < 10_000, "清扫应在秒级完成（实测 " + elapsed + "ms）——清扫任务未随重载重新注册？");
        } finally {
            pt.stopAndWait();
        }
    }

    /**
     * `http:listen` 的字段契约：`pluginName` 是协议遗留、运行时不读取（serverId 用插件自身名字构造）——
     * 缺失**不得** NPE；`callbackId` 是**必需**的（请求回调的投递目标）——缺失应给出明确错误。
     *
     * <p>回归背景：此前两者都用 `p.get(..).getAsString()` 裸取，任一缺失都会变成一句 NPE 文案
     * （`Cannot invoke "…" because "…" is null`），既误导排查方向，也让"必填/可选"的界限无从判断。
     */
    @Test
    @Timeout(60)
    void httpListenFieldContract() throws Exception {
        var data = new File("target/test-data-listen");
        var host = new Host(data);
        var core = new RuntimeCore(host, new YeowConfig(data), new StubScheduler());
        var initCode = resource("/js/polyfill.js") + "\n" + resource("/js/init.js");

        // ① 不传 pluginName：应正常启动并返回实际端口
        var noPluginName = """
            (function () {
              var cb = _registerCallback(function () {}, { persistent: true });
              var r = $send('http', 'listen', { callbackId: cb, port: 0 });
              $send('log', 'INFO', { message: 'OK ' + (r && r.port ? 'port' : 'err=' + (r && r.err)) });
            })();
            """;
        var pt = new PluginThread("listenprobe", "1.0", "tester", "none.jar", null, initCode, noPluginName,
            core, java.util.Set.of("http:*", "log:*"), NativeManifest.EMPTY);
        try {
            pt.start();
            assertTrue(awaitLine(host.lines, l -> l.startsWith("OK port"), 15_000),
                "缺 pluginName 的 listen 应正常启动（pluginName 只是协议遗留字段）：" + host.lines);
        } finally {
            pt.stopAndWait();
        }

        // ② 不传 callbackId：应返回明确的 {err}，而不是 NPE 文案
        var noCallback = """
            (function () {
              var r = $send('http', 'listen', { port: 0 });
              $send('log', 'INFO', { message: 'RESULT ' + (r && r.err ? r.err : 'NO_ERR:' + JSON.stringify(r)) });
            })();
            """;
        var pt2 = new PluginThread("listenprobe2", "1.0", "tester", "none.jar", null, initCode, noCallback,
            core, java.util.Set.of("http:*", "log:*"), NativeManifest.EMPTY);
        try {
            pt2.start();
            assertTrue(awaitLine(host.lines, l -> l.startsWith("RESULT "), 15_000),
                "缺 callbackId 的 listen 应返回结果：" + host.lines);
            var line = host.lines.stream().filter(l -> l.startsWith("RESULT ")).findFirst().orElseThrow();
            assertTrue(line.contains("listen requires callbackId"),
                "缺 callbackId 应给出明确字段错误（而不是 NPE 文案），实际：" + line);
        } finally {
            pt2.stopAndWait();
        }
    }
}
