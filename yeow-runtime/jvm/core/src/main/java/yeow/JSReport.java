package yeow;

import com.google.gson.JsonObject;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * JS 侧上报（`debug` 通道的 `report`）：把"JS 侧反馈给运行时的诊断信息"统一成一条记录。
 *
 * <p><b>类型</b>（`type` 字段）：
 * <ul>
 *   <li>{@link #TYPE_ERROR}（`jserror`，默认）——未捕获异常 / `logError()` 手动上报；
 *       旧的 `debug.reportError` 载荷没有 `type`，按本类型处理（向前兼容插件里自带的旧 yeow-api 副本）。</li>
 *   <li>{@link #TYPE_WARNING}（`warning`）——**JS 侧自动检测到的用法问题**（如"事件已结束仍写事件字段"），
 *       主要由 yeow-api 上报；带稳定 `code`（如 `event.write-after-release`）便于检索与聚合。</li>
 * </ul>
 *
 * <p>同一份记录喂给两条出口（见 {@link #devPayload} / {@link #logLine}）：
 * 开发模式下转发 dev-server 做 source-map 定位并彩色打印；控制台始终输出一行
 * `[插件] JS Error|Warning: …`（生产环境唯一的可见出口）。
 */
public final class JSReport {

    public static final String TYPE_ERROR = "jserror";
    public static final String TYPE_WARNING = "warning";

    private static final int STACK_LINES = 3;

    private final String type;
    private final String code;
    private final String message;
    private final String stack;
    private final String fileName;
    private final int lineNumber;
    private final int columnNumber;
    private final String context;
    private final JsonObject details;

    private JSReport(String type, String code, String message, String stack, String fileName,
                     int lineNumber, int columnNumber, String context, JsonObject details) {
        this.type = type;
        this.code = code;
        this.message = message;
        this.stack = stack;
        this.fileName = fileName;
        this.lineNumber = lineNumber;
        this.columnNumber = columnNumber;
        this.context = context;
        this.details = details;
    }

    /** 解析 JS 侧上报载荷（`debug.report`；旧 `debug.reportError` 无 `type`，按 jserror 处理）。 */
    public static JSReport parse(JsonObject json) {
        json = json == null ? new JsonObject() : json;
        String type = str(json, "type");
        if (!TYPE_WARNING.equals(type)) type = TYPE_ERROR; // 未知/缺失类型一律按错误处理
        String message = str(json, "message");
        if (message == null || message.isEmpty()) message = "unknown";
        String stack = str(json, "stack");
        String fileName = str(json, "fileName");
        int line = num(json, "lineNumber");
        int col = num(json, "columnNumber");
        // fileName/lineNumber 缺失或不含位置信息时，从 stack 的第一帧兜底解析
        if (fileName == null || fileName.isEmpty() || "main.js".equals(fileName) || line <= 0) {
            var loc = locationFromStack(stack);
            if (loc != null) {
                if (fileName == null || fileName.isEmpty() || "main.js".equals(fileName)) fileName = loc.file();
                if (line <= 0) line = loc.line();
                if (col <= 0) col = loc.col();
            }
        }        String code = str(json, "code");
        String context = str(json, "context");
        JsonObject details = json.has("details") && json.get("details").isJsonObject()
            ? json.getAsJsonObject("details") : null;
        return new JSReport(type, code, message, orEmpty(stack), orEmpty(fileName), line, col, context, details);
    }

    /**
     * 桥层未捕获异常（`QuickJSException`）等价构造：消息可能是"前缀: {json 载荷}"或纯文本 + 位置信息。
     */
    public static JSReport fromExceptionMessage(String msgText) {
        String msg = msgText;
        String stack = "";
        String fileName = "main.js";
        int line = 0, col = 0;
        if (msgText != null) {
            var colonIdx = msgText.indexOf(':');
            if (colonIdx > 0) {
                var afterColon = msgText.substring(colonIdx + 1).trim();
                if (afterColon.startsWith("{")) msg = afterColon;
            }
        }
        if (msg != null && msg.startsWith("{")) {
            try {
                var json = new com.google.gson.Gson().fromJson(msg, JsonObject.class);
                var rep = parse(json);
                return new JSReport(TYPE_ERROR, null, rep.message, rep.stack,
                    rep.fileName, rep.lineNumber, rep.columnNumber, rep.context, rep.details);
            } catch (Exception ignored) {
                // 解析失败：退回纯文本处理
            }
        }
        var lines = msg != null ? msg.split("\n") : new String[]{""};
        msg = lines.length > 0 ? lines[0].trim() : msg;
        stack = msgText != null ? msgText : "";
        var loc = locationFromStack(stack);
        if (loc != null) { fileName = loc.file(); line = loc.line(); col = loc.col(); }
        return new JSReport(TYPE_ERROR, null, msg == null || msg.isEmpty() ? "unknown" : msg,
            stack, fileName, line, col, null, null);
    }

    public boolean isWarning() { return TYPE_WARNING.equals(type); }

    public String type() { return type; }

    public String code() { return code; }

    public String message() { return message; }

    public String stack() { return stack; }

    public String fileName() { return fileName; }

    public int lineNumber() { return lineNumber; }

    public int columnNumber() { return columnNumber; }

    /** dev-server 载荷（`type` = `js-error` / `js-warning`；缺省字段不出现，保持与旧 dev-server 兼容）。 */
    public Map<String, Object> devPayload(String plugin, String origin) {
        var out = new LinkedHashMap<String, Object>();
        out.put("type", isWarning() ? "js-warning" : "js-error");
        out.put("plugin", plugin);
        out.put("origin", origin);   // main 或 worker 名（dev-server 按 origin 选 source-map）
        out.put("message", message);
        if (code != null) out.put("code", code);
        if (context != null) out.put("context", context);
        if (details != null) out.put("details", details);
        out.put("stack", stack != null && !stack.isEmpty()
            ? stack
            : message + (lineNumber > 0 ? "\n    at " + fileName + ":" + lineNumber + ":" + columnNumber : ""));
        out.put("fileName", fileName);
        out.put("lineNumber", lineNumber);
        out.put("columnNumber", columnNumber);
        return out;
    }

    /**
     * 控制台日志行（生产环境唯一出口）：
     * `[插件] JS Warning: <message> [<code>] at <file>:<line>:<col>` + 最多 3 行栈。
     * Worker 来源标成 `[插件:worker名]`（`origin = "main"` 是主 bundle，不加后缀）。
     */
    public String logLine(String plugin, String origin) {
        var suffix = origin != null && !origin.isEmpty() && !"main".equals(origin) ? ":" + origin : "";
        var prefix = "[" + plugin + suffix + "]";
        var loc = lineNumber > 0 ? " at " + fileName + ":" + lineNumber + ":" + columnNumber : "";
        var sb = new StringBuilder(prefix)
            .append(isWarning() ? " JS Warning: " : " JS Error: ")
            .append(message);
        if (code != null) sb.append(" [").append(code).append(']');
        sb.append(loc);
        if (stack != null && !stack.isEmpty()) {
            var limit = stack.lines().limit(STACK_LINES)
                .collect(java.util.stream.Collectors.joining("\n[" + plugin + "]   "));
            sb.append("\n[").append(plugin).append("]   ").append(limit);
        }
        return sb.toString();
    }

    // ── 解析辅助 ────────────────────────────────────────────────────

    private static String str(JsonObject json, String key) {
        return json.has(key) && !json.get(key).isJsonNull() ? json.get(key).getAsString() : null;
    }

    private static int num(JsonObject json, String key) {
        try {
            return json.has(key) && !json.get(key).isJsonNull() ? json.get(key).getAsInt() : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    private static String orEmpty(String s) { return s == null ? "" : s; }

    /** 栈中的首个源码位置。 */
    private record Loc(String file, int line, int col) {}

    /** 从栈文本里解析首个 `file:line:col`（含 `(file:line:col)` 形式）；解析不出返回 null。 */
    private static Loc locationFromStack(String stack) {
        if (stack == null || stack.isEmpty()) return null;
        var m = java.util.regex.Pattern.compile("\\(?([^\\s(]+):(\\d+):(\\d+)\\)?").matcher(stack);
        if (!m.find()) return null;
        try {
            return new Loc(m.group(1), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3)));
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
