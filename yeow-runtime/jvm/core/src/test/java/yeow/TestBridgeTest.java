package yeow;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.File;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.function.Consumer;
import java.util.logging.Logger;

import static org.junit.jupiter.api.Assertions.*;

/** 默认关闭的本地测试桥：鉴权、状态/控制台/日志，以及 endpoint 文件生命周期。 */
class TestBridgeTest {

    @TempDir
    Path tmp;

    private static final class FakeScheduler implements TaskScheduler {
        @Override public void start() { }
        @Override public void shutdown() { }
        @Override public void submitGameSync(long taskId, String taskType, JsonObject params, CompletableFuture<Object> future, Priority priority, String pluginName) { }
        @Override public void submitGameAsync(long taskId, String taskType, JsonObject params, Consumer<Object> callback, Priority priority, String pluginName) { }
        @Override public void purgePluginTasks(String pluginName) { }
    }

    private static final class FakeHost implements PlatformHost {
        final File data;
        final Logger logger;
        final List<String> dispatched = new ArrayList<>();
        FakeHost(File data, Logger logger) { this.data = data; this.logger = logger; }
        @Override public Logger logger() { return logger; }
        @Override public String minecraftVersion() { return "test-mc"; }
        @Override public String runtimeVersion() { return "test-runtime"; }
        @Override public String platformName() { return "test-platform"; }
        @Override public File dataFolder() { return data; }
        @Override public boolean isGameThread() { return true; }
        @Override public void onGameThread(Runnable r) { r.run(); }
        @Override public void purgePlatformResources(String pluginName) { }
        @Override public void syncCommands() { }
        @Override public boolean supportsConsoleCommands() { return true; }
        @Override public boolean dispatchConsoleCommand(String command) { dispatched.add(command); return true; }
    }

    @Test
    void servesLoopbackApiWithTokenAndRemovesEndpointOnStop() throws Exception {
        var data = tmp.resolve("yeow-data").toFile();
        var runtime = new File(data, "runtime");
        runtime.mkdirs();
        Files.writeString(new File(runtime, "config.yml").toPath(), "test:\n  enabled: true\n  port: 0\n");

        var logger = Logger.getLogger("test-bridge-" + System.nanoTime());
        logger.setUseParentHandlers(false);
        var host = new FakeHost(data, logger);
        var cfg = new YeowConfig(data, false);
        var core = new RuntimeCore(host, cfg, new FakeScheduler());
        var bridge = new TestBridge(core);
        bridge.start();
        try {
            assertTrue(bridge.running());
            File endpointFile = new File(data, "test-endpoint.json");
            long deadline = System.currentTimeMillis() + 5000;
            while (!endpointFile.isFile() && System.currentTimeMillis() < deadline) Thread.sleep(25);
            assertTrue(endpointFile.isFile(), "endpoint file should be written");
            var endpoint = JsonParser.parseString(Files.readString(endpointFile.toPath())).getAsJsonObject();
            String url = endpoint.get("url").getAsString();
            String token = endpoint.get("token").getAsString();

            var http = HttpClient.newHttpClient();

            var unauth = http.send(HttpRequest.newBuilder(URI.create(url + "/v1/status")).GET().build(),
                HttpResponse.BodyHandlers.ofString());
            assertEquals(401, unauth.statusCode());

            var auth = HttpRequest.newBuilder(URI.create(url + "/v1/status"))
                .header("Authorization", "Bearer " + token).GET().build();
            var status = http.send(auth, HttpResponse.BodyHandlers.ofString());
            assertEquals(200, status.statusCode());
            var statusJson = JsonParser.parseString(status.body()).getAsJsonObject();
            assertTrue(statusJson.get("ok").getAsBoolean());
            assertEquals("test-platform", statusJson.get("platform").getAsString());
            assertTrue(statusJson.get("console").getAsBoolean());

            var console = HttpRequest.newBuilder(URI.create(url + "/v1/console"))
                .header("Authorization", "Bearer " + token)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"command\":\"version\"}")).build();
            var consoleRes = http.send(console, HttpResponse.BodyHandlers.ofString());
            assertEquals(200, consoleRes.statusCode());
            assertEquals(List.of("version"), host.dispatched);

            logger.info("bridge-log-marker");
            var logsReq = HttpRequest.newBuilder(URI.create(url + "/v1/logs?since=0&limit=20"))
                .header("Authorization", "Bearer " + token).GET().build();
            var logsRes = http.send(logsReq, HttpResponse.BodyHandlers.ofString());
            assertEquals(200, logsRes.statusCode());
            var logsJson = JsonParser.parseString(logsRes.body()).getAsJsonObject();
            assertTrue(logsJson.getAsJsonArray("logs").size() >= 1);
            assertTrue(logsJson.getAsJsonArray("logs").toString().contains("bridge-log-marker"));
        } finally {
            bridge.stop();
        }
        assertFalse(bridge.running());
        assertFalse(new File(data, "test-endpoint.json").exists(), "endpoint file must be removed on stop");
    }
}
