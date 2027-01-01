package yeow;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.File;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.attribute.PosixFilePermission;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

/**
 * 可选的本地测试桥（默认关闭；`test.enabled: true` 时启用）。
 *
 * <p>只监听 127.0.0.1，要求随机 bearer token；坐标准确写入
 * {@code plugins/Yeow/test-endpoint.json}。它只做测试编排/观测，不改变游戏协议，
 * 虚拟客户端仍以普通玩家身份连接服务器。</p>
 *
 * <p>当前提供：状态/插件列表、控制台命令（宿主支持时）、插件 load/reload/unload、日志环。
 * 插件探针（test.handle/emit）留待后续；未实现功能不伪造。</p>
 */
public final class TestBridge {

    private static final Gson GSON = new Gson();
    private static final Logger LOG = Logger.getLogger("Yeow");
    private static final int MAX_BODY = 1024 * 1024;

    private final RuntimeCore core;
    private HttpServer server;
    private java.util.concurrent.ExecutorService executor;
    private String token;
    private int port;
    private Logger capturedLogger;
    private Handler logHandler;
    private File endpointFile;
    private volatile boolean running;

    private final ArrayDeque<LogEntry> logs = new ArrayDeque<>();
    private long nextLogSeq = 0;

    // 插件测试钩子（test.* channel）：ready / emit 事件环 + 探针回调表。
    private final ArrayDeque<TestEvent> events = new ArrayDeque<>();
    private long nextEventSeq = 0;
    private final ConcurrentHashMap<String, String> probeCallbacks = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, JsonElement> readyData = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, JsonElement> probeNames = new ConcurrentHashMap<>();
    private final AtomicLong probeSeq = new AtomicLong();

    public TestBridge(RuntimeCore core) {
        this.core = core;
    }

    public synchronized void start() {
        if (running) return;
        if (!core.config().testEnabled()) return;
        try {
            int requested = core.config().testPort();
            if (requested <= 0) requested = 0;
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", requested), 0);
            server.createContext("/", this::handle);
            executor = Executors.newSingleThreadExecutor(r -> {
                var t = new Thread(r, "yeow-test-bridge");
                t.setDaemon(true);
                return t;
            });
            server.setExecutor(executor);
            server.start();
            port = server.getAddress().getPort();
            token = randomToken();
            running = true;
            startLogCapture();
            writeEndpoint();
            LOG.info("[Yeow] test bridge listening on http://127.0.0.1:" + port
                + " (token in test-endpoint.json; test mode)");
        } catch (Exception e) {
            running = false;
            LOG.warning("[Yeow] test bridge failed to start: " + e);
            stop();
        }
    }

    public synchronized void stop() {
        running = false;
        try { if (server != null) server.stop(0); } catch (Exception ignored) { }
        server = null;
        try { if (executor != null) executor.shutdownNow(); } catch (Exception ignored) { }
        executor = null;
        try { if (logHandler != null && capturedLogger != null) capturedLogger.removeHandler(logHandler); } catch (Exception ignored) { }
        logHandler = null;
        capturedLogger = null;
        if (endpointFile != null) {
            try { Files.deleteIfExists(endpointFile.toPath()); } catch (Exception ignored) { }
            endpointFile = null;
        }
    }

    public boolean running() { return running; }
    public int port() { return port; }

    private static String randomToken() {
        byte[] b = new byte[24];
        new SecureRandom().nextBytes(b);
        return HexFormat.of().formatHex(b);
    }

    private void writeEndpoint() throws IOException {
        File dir = core.host().dataFolder();
        if (!dir.exists()) dir.mkdirs();
        endpointFile = new File(dir, "test-endpoint.json");
        var obj = new JsonObject();
        obj.addProperty("url", "http://127.0.0.1:" + port);
        obj.addProperty("token", token);
        obj.addProperty("pid", ProcessHandle.current().pid());
        obj.addProperty("platform", core.host().platformName());
        obj.addProperty("minecraftVersion", core.host().minecraftVersion());
        obj.addProperty("runtimeVersion", core.host().runtimeVersion());
        obj.addProperty("startedAt", System.currentTimeMillis());
        Files.writeString(endpointFile.toPath(), GSON.toJson(obj), StandardCharsets.UTF_8);
        try {
            Files.setPosixFilePermissions(endpointFile.toPath(),
                Set.of(PosixFilePermission.OWNER_READ, PosixFilePermission.OWNER_WRITE));
        } catch (Exception ignored) { /* Windows / unsupported FS */ }
    }

    private void startLogCapture() {
        capturedLogger = core.host().logger();
        if (capturedLogger == null) return;
        logHandler = new Handler() {
            @Override public void publish(LogRecord record) {
                if (record == null) return;
                String message = record.getMessage();
                if (record.getParameters() != null && record.getParameters().length > 0) {
                    try { message = java.text.MessageFormat.format(message, record.getParameters()); } catch (Exception ignored) { }
                }
                if (record.getThrown() != null) {
                    message = (message == null ? "" : message) + " | " + record.getThrown();
                }
                synchronized (logs) {
                    long seq = ++nextLogSeq;
                    logs.addLast(new LogEntry(seq, record.getMillis(), record.getLevel() == null ? "INFO" : record.getLevel().getName(),
                        record.getLoggerName(), message == null ? "" : message));
                    while (logs.size() > 1000) logs.removeFirst();
                }
            }
            @Override public void flush() { }
            @Override public void close() { }
        };
        logHandler.setLevel(Level.ALL);
        capturedLogger.addHandler(logHandler);
    }

    private void handle(HttpExchange ex) {
        try {
            if (!authorized(ex)) {
                respond(ex, 401, error("unauthorized", "missing or invalid test bridge token"));
                return;
            }
            String method = ex.getRequestMethod();
            String path = ex.getRequestURI().getPath();
            String[] seg = path.split("/");
            // path starts with '/', so seg[0] == ""; expect /v1/...
            if (seg.length < 3 || !"v1".equals(seg[1])) {
                respond(ex, 404, error("not-found", "unknown route"));
                return;
            }
            switch (seg[2]) {
                case "health", "status" -> {
                    if (!"GET".equals(method)) { methodNotAllowed(ex); return; }
                    respond(ex, 200, status());
                    return;
                }
                case "plugins" -> {
                    handlePlugins(ex, method, seg);
                    return;
                }
                case "console" -> {
                    if (!"POST".equals(method)) { methodNotAllowed(ex); return; }
                    handleConsole(ex);
                    return;
                }
                case "logs" -> {
                    if (!"GET".equals(method)) { methodNotAllowed(ex); return; }
                    handleLogs(ex);
                    return;
                }
                case "events" -> {
                    if (!"GET".equals(method)) { methodNotAllowed(ex); return; }
                    handleEvents(ex);
                    return;
                }
                default -> {
                    respond(ex, 404, error("not-found", "unknown route"));
                    return;
                }
            }
        } catch (Exception e) {
            try { respond(ex, 500, error("internal-error", String.valueOf(e))); } catch (Exception ignored) { }
        } finally {
            try { ex.close(); } catch (Exception ignored) { }
        }
    }

    private boolean authorized(HttpExchange ex) {
        String auth = ex.getRequestHeaders().getFirst("Authorization");
        if (auth != null && auth.startsWith("Bearer ") && token.equals(auth.substring(7).trim())) return true;
        String alt = ex.getRequestHeaders().getFirst("X-Yeow-Token");
        if (alt != null && token.equals(alt.trim())) return true;
        // 允许 SSE/EventSource 风格的查询参数；仅本地测试使用。
        String query = ex.getRequestURI().getQuery();
        if (query != null) {
            for (String part : query.split("&")) {
                int eq = part.indexOf('=');
                if (eq > 0 && "token".equals(part.substring(0, eq))) {
                    try {
                        if (token.equals(URLDecoder.decode(part.substring(eq + 1), StandardCharsets.UTF_8))) return true;
                    } catch (Exception ignored) { }
                }
            }
        }
        return false;
    }

    private JsonObject status() {
        var out = new JsonObject();
        out.addProperty("ok", true);
        out.addProperty("platform", core.host().platformName());
        out.addProperty("minecraftVersion", core.host().minecraftVersion());
        out.addProperty("runtimeVersion", core.host().runtimeVersion());
        out.addProperty("console", core.host().supportsConsoleCommands());
        out.add("plugins", pluginsArray());
        return out;
    }

    private com.google.gson.JsonArray pluginsArray() {
        var arr = new com.google.gson.JsonArray();
        for (var entity : core.realPluginNames().stream().sorted().toList()) {
            var p = core.getPlugin(entity);
            if (p == null) continue;
            var o = new JsonObject();
            o.addProperty("name", p.name());
            o.addProperty("type", p.type());
            o.addProperty("running", p.isRunning());
            o.addProperty("virtual", p.isVirtual());
            o.addProperty("source", p.source());
            o.addProperty("ready", readyData.containsKey(entity));
            if (probeNames.containsKey(entity)) o.add("probes", probeNames.get(entity));
            if (p instanceof PluginThread pt) {
                o.addProperty("version", pt.version());
                o.addProperty("author", pt.author());
            }
            arr.add(o);
        }
        return arr;
    }

    private JsonObject pluginsJson() {
        var out = new JsonObject();
        out.add("plugins", pluginsArray());
        return out;
    }

    private void handlePlugins(HttpExchange ex, String method, String[] seg) throws IOException {
        if (seg.length == 3) {
            if (!"GET".equals(method)) { methodNotAllowed(ex); return; }
            respond(ex, 200, pluginsJson());
            return;
        }
        // /v1/plugins/:name/probes/:probe
        if (seg.length == 6 && "probes".equals(seg[4])) {
            if (!"POST".equals(method)) { methodNotAllowed(ex); return; }
            String name = URLDecoder.decode(seg[3], StandardCharsets.UTF_8);
            String probe = URLDecoder.decode(seg[5], StandardCharsets.UTF_8);
            handleProbe(ex, name, probe);
            return;
        }
        // /v1/plugins/load
        if (seg.length == 4 && "load".equals(seg[3])) {
            if (!"POST".equals(method)) { methodNotAllowed(ex); return; }
            JsonObject body = readJson(ex);
            String p = string(body, "path");
            if (p == null || p.isBlank()) {
                respond(ex, 400, error("invalid-argument", "path is required"));
                return;
            }
            File target = RuntimeCore.resolveLoadTarget(p, core.host().dataFolder());
            if (target == null || !target.isFile()) {
                respond(ex, 404, error("not-found", "plugin package not found: " + p));
                return;
            }
            boolean ok = core.registerPlugin(target.getAbsolutePath(), true);
            var out = new JsonObject();
            out.addProperty("ok", ok);
            out.addProperty("path", target.getAbsolutePath());
            respond(ex, ok ? 200 : 409, out);
            return;
        }
        // /v1/plugins/:name/reload|unload
        if (seg.length == 5) {
            String name = URLDecoder.decode(seg[3], StandardCharsets.UTF_8);
            String action = seg[4];
            if (!"POST".equals(method)) { methodNotAllowed(ex); return; }
            if (core.getPlugin(name) == null) {
                respond(ex, 404, error("not-found", "unknown plugin: " + name));
                return;
            }
            boolean ok = switch (action) {
                case "reload" -> core.reloadPlugin(name, null);
                case "unload" -> core.unloadPlugin(name);
                default -> {
                    respond(ex, 404, error("not-found", "unknown plugin action: " + action));
                    yield false;
                }
            };
            if (ok || "reload".equals(action) || "unload".equals(action)) {
                var out = new JsonObject();
                out.addProperty("ok", ok);
                out.addProperty("plugin", name);
                respond(ex, ok ? 200 : 409, out);
            }
            return;
        }
        respond(ex, 404, error("not-found", "unknown route"));
    }

    /** 插件侧 test.* 通道消息（PluginThread 转发；只在测试桥开启时会有实际效果）。 */
    public void pluginMessage(String plugin, String type, JsonObject params) {
        if (!running || plugin == null || type == null) return;
        switch (type) {
            case "register" -> {
                String cb = string(params, "callbackId");
                if (cb != null && !cb.isBlank()) probeCallbacks.put(plugin, cb);
            }
            case "probes" -> {
                JsonElement names = params == null ? null : params.get("names");
                if (names != null) probeNames.put(plugin, names);
            }
            case "ready" -> {
                JsonElement data = params == null ? null : params.get("data");
                readyData.put(plugin, data == null ? com.google.gson.JsonNull.INSTANCE : data);
                addEvent(plugin, "ready", null, data);
            }
            case "emit" -> {
                String name = string(params, "name");
                JsonElement data = params == null ? null : params.get("data");
                addEvent(plugin, "emit", name, data);
            }
            case "complete" -> {
                String probeId = string(params, "probeId");
                if (probeId != null) yeow.channel.SyncCallbackHelper.complete(probeId, params);
            }
            default -> { }
        }
    }

    private void addEvent(String plugin, String type, String name, JsonElement data) {
        synchronized (events) {
            long seq = ++nextEventSeq;
            events.addLast(new TestEvent(seq, System.currentTimeMillis(), plugin, type, name,
                data == null ? com.google.gson.JsonNull.INSTANCE : data.deepCopy()));
            while (events.size() > 1000) events.removeFirst();
        }
    }

    private void handleEvents(HttpExchange ex) throws IOException {
        long since = 0;
        int limit = 200;
        String plugin = null;
        String query = ex.getRequestURI().getQuery();
        if (query != null) {
            for (String part : query.split("&")) {
                int eq = part.indexOf('=');
                if (eq <= 0) continue;
                String k = part.substring(0, eq);
                String v = URLDecoder.decode(part.substring(eq + 1), StandardCharsets.UTF_8);
                try {
                    if ("since".equals(k)) since = Long.parseLong(v);
                    else if ("limit".equals(k)) limit = Math.max(1, Math.min(1000, Integer.parseInt(v)));
                    else if ("plugin".equals(k)) plugin = v;
                } catch (Exception ignored) { }
            }
        }
        var arr = new com.google.gson.JsonArray();
        long next = since;
        synchronized (events) {
            for (TestEvent e : events) {
                if (e.seq <= since) continue;
                if (plugin != null && !plugin.equals(e.plugin)) continue;
                var o = new JsonObject();
                o.addProperty("seq", e.seq);
                o.addProperty("time", e.time);
                o.addProperty("plugin", e.plugin);
                o.addProperty("type", e.type);
                if (e.name != null) o.addProperty("name", e.name);
                o.add("data", e.data);
                arr.add(o);
                next = Math.max(next, e.seq);
                if (arr.size() >= limit) break;
            }
        }
        var out = new JsonObject();
        out.add("events", arr);
        out.addProperty("next", next);
        respond(ex, 200, out);
    }

    private void handleProbe(HttpExchange ex, String plugin, String probe) throws IOException {
        JsonObject body = readJson(ex);
        JsonElement args = body.has("args") ? body.get("args") : body;
        String callbackId = probeCallbacks.get(plugin);
        if (callbackId == null) {
            respond(ex, 404, error("probe-unavailable", "plugin has not registered a test probe callback: " + plugin));
            return;
        }
        var entity = core.getPlugin(plugin);
        if (!(entity instanceof PluginThread pt)) {
            respond(ex, 404, error("not-found", "plugin not found: " + plugin));
            return;
        }
        String probeId = "probe#" + probeSeq.incrementAndGet();
        var pending = yeow.channel.SyncCallbackHelper.register(probeId);
        var data = new JsonObject();
        data.addProperty("_probeId", probeId);
        data.addProperty("name", probe);
        data.add("args", args == null ? com.google.gson.JsonNull.INSTANCE : args);
        try {
            pt.postMessage(yeow.channel.DownMessage.cb(callbackId, data));
        } catch (Exception e) {
            yeow.channel.SyncCallbackHelper.remove(probeId);
            respond(ex, 500, error("probe-send-failed", String.valueOf(e)));
            return;
        }
        long timeout = 10000;
        try {
            String q = ex.getRequestURI().getQuery();
            if (q != null) for (String part : q.split("&")) {
                if (part.startsWith("timeout=")) timeout = Math.max(100, Math.min(60000, Long.parseLong(part.substring(8))));
            }
        } catch (Exception ignored) { }
        Object result = yeow.channel.SyncCallbackHelper.waitFor(probeId, timeout);
        boolean done = pending.isDone();
        yeow.channel.SyncCallbackHelper.remove(probeId);
        if (!done) {
            respond(ex, 504, error("probe-timeout", "test probe timed out: " + plugin + "/" + probe));
            return;
        }
        if (result instanceof JsonObject jo) {
            if (jo.has("error") && !jo.get("error").isJsonNull()) {
                respond(ex, 500, error("probe-error", jo.get("error").getAsString()));
                return;
            }
            var out = new JsonObject();
            out.add("result", jo.has("result") ? jo.get("result") : com.google.gson.JsonNull.INSTANCE);
            respond(ex, 200, out);
            return;
        }
        var out = new JsonObject();
        out.addProperty("result", result == null ? null : String.valueOf(result));
        respond(ex, 200, out);
    }

    private void handleConsole(HttpExchange ex) throws IOException {
        if (!core.host().supportsConsoleCommands()) {
            respond(ex, 501, error("not-implemented", "console commands are not implemented on this platform yet"));
            return;
        }
        JsonObject body = readJson(ex);
        String command = string(body, "command");
        if (command == null || command.isBlank()) {
            respond(ex, 400, error("invalid-argument", "command is required"));
            return;
        }
        boolean executed = core.host().dispatchConsoleCommand(command.replaceFirst("^/+", ""));
        var out = new JsonObject();
        out.addProperty("ok", executed);
        respond(ex, 200, out);
    }

    private void handleLogs(HttpExchange ex) throws IOException {
        long since = 0;
        int limit = 200;
        String query = ex.getRequestURI().getQuery();
        if (query != null) {
            for (String part : query.split("&")) {
                int eq = part.indexOf('=');
                if (eq <= 0) continue;
                String k = part.substring(0, eq);
                String v = URLDecoder.decode(part.substring(eq + 1), StandardCharsets.UTF_8);
                try {
                    if ("since".equals(k)) since = Long.parseLong(v);
                    if ("limit".equals(k)) limit = Math.max(1, Math.min(1000, Integer.parseInt(v)));
                } catch (Exception ignored) { }
            }
        }
        var arr = new com.google.gson.JsonArray();
        long next = since;
        synchronized (logs) {
            for (LogEntry e : logs) {
                if (e.seq <= since) continue;
                var o = new JsonObject();
                o.addProperty("seq", e.seq);
                o.addProperty("time", e.time);
                o.addProperty("level", e.level);
                o.addProperty("logger", e.logger);
                o.addProperty("message", e.message);
                arr.add(o);
                next = Math.max(next, e.seq);
                if (arr.size() >= limit) break;
            }
        }
        var out = new JsonObject();
        out.add("logs", arr);
        out.addProperty("next", next);
        respond(ex, 200, out);
    }

    private JsonObject readJson(HttpExchange ex) throws IOException {
        byte[] bytes = ex.getRequestBody().readNBytes(MAX_BODY + 1);
        if (bytes.length > MAX_BODY) throw new IOException("request body too large");
        if (bytes.length == 0) return new JsonObject();
        try {
            JsonElement el = JsonParser.parseString(new String(bytes, StandardCharsets.UTF_8));
            return el != null && el.isJsonObject() ? el.getAsJsonObject() : new JsonObject();
        } catch (Exception e) {
            throw new IOException("invalid JSON body: " + e.getMessage());
        }
    }

    private static String string(JsonObject obj, String key) {
        JsonElement el = obj == null ? null : obj.get(key);
        return el == null || el.isJsonNull() ? null : el.getAsString();
    }

    private static JsonObject error(String code, String message) {
        var e = new JsonObject();
        e.addProperty("code", code);
        e.addProperty("message", message);
        var out = new JsonObject();
        out.add("error", e);
        return out;
    }

    private static void respond(HttpExchange ex, int status, JsonObject body) throws IOException {
        byte[] bytes = GSON.toJson(body).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        ex.getResponseHeaders().set("Cache-Control", "no-store");
        ex.sendResponseHeaders(status, bytes.length);
        try (var out = ex.getResponseBody()) { out.write(bytes); }
    }

    private static void methodNotAllowed(HttpExchange ex) throws IOException {
        respond(ex, 405, error("method-not-allowed", "method not allowed"));
    }

    private record LogEntry(long seq, long time, String level, String logger, String message) { }

    private record TestEvent(long seq, long time, String plugin, String type, String name, JsonElement data) { }
}
