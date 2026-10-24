package yeow;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

/**
 * JS 侧上报解析（`debug.report`）：类型（jserror / warning）、位置兜底、
 * 旧 `debug.reportError` 载荷（无 `type`）兼容、dev-server 载荷与控制台日志行。
 */
class JSReportTest {

    private static JsonObject json(String s) { return new Gson().fromJson(s, JsonObject.class); }

    @Test
    void legacyPayloadWithoutTypeIsError() {
        var rep = JSReport.parse(json("{\"message\":\"boom\",\"stack\":\"at foo.js:3:9\",\"fileName\":\"foo.js\",\"lineNumber\":3,\"columnNumber\":9}"));
        assertFalse(rep.isWarning());
        assertEquals(JSReport.TYPE_ERROR, rep.type());
        assertEquals("boom", rep.message());
        assertEquals("foo.js", rep.fileName());
        assertEquals(3, rep.lineNumber());
        assertNull(rep.code());
    }

    @Test
    void unknownTypeFallsBackToError() {
        var rep = JSReport.parse(json("{\"type\":\"whatever\",\"message\":\"m\"}"));
        assertEquals(JSReport.TYPE_ERROR, rep.type());
        assertFalse(rep.isWarning());
    }

    @Test
    void warningPayloadKeepsCodeAndDetails() {
        var rep = JSReport.parse(json("{\"type\":\"warning\",\"code\":\"event.write-after-release\","
            + "\"message\":\"试图在事件结束后应用修改\",\"details\":{\"eventType\":\"blockBreak\",\"fields\":[\"cancelled\"]}}"));
        assertTrue(rep.isWarning());
        assertEquals("event.write-after-release", rep.code());
        assertEquals("试图在事件结束后应用修改", rep.message());
        var payload = rep.devPayload("my-plugin", "main");
        assertEquals("js-warning", payload.get("type"));
        assertEquals("my-plugin", payload.get("plugin"));
        assertEquals("event.write-after-release", payload.get("code"));
        assertTrue(payload.containsKey("details"));
    }

    @Test
    void locationFallsBackToStackFirstFrame() {
        var rep = JSReport.parse(json("{\"type\":\"warning\",\"code\":\"c\",\"message\":\"m\","
            + "\"stack\":\"Error: m\\n    at handler (main.js:42:7)\"}"));
        assertEquals("main.js", rep.fileName());
        assertEquals(42, rep.lineNumber());
        assertEquals(7, rep.columnNumber());
    }

    @Test
    void errorPayloadHasNoCode() {
        var payload = JSReport.parse(json("{\"message\":\"boom\"}")).devPayload("p", "worker-1");
        assertEquals("js-error", payload.get("type"));
        assertEquals("worker-1", payload.get("origin"));
        assertFalse(payload.containsKey("code"));
        assertEquals("boom", payload.get("message"));
        // stack 缺失时用 message + 位置合成一行，保证 dev-server 仍能定位
        assertTrue(String.valueOf(payload.get("stack")).contains("boom"));
    }

    @Test
    void logLineShowsTypeCodeAndLocation() {
        var rep = JSReport.parse(json("{\"type\":\"warning\",\"code\":\"event.write-readonly\",\"message\":\"只读\",\"fileName\":\"main.js\",\"lineNumber\":10,\"columnNumber\":2}"));
        var line = rep.logLine("my-plugin", "main");
        assertTrue(line.startsWith("[my-plugin] JS Warning: 只读 [event.write-readonly] at main.js:10:2"), line);
        // worker 来源带 origin 后缀
        assertTrue(rep.logLine("my-plugin", "w1").startsWith("[my-plugin:w1] JS Warning: "));
    }

    @Test
    void exceptionJsonPayloadIsUnwrapped() {
        var rep = JSReport.fromExceptionMessage("QuickJSException: {\"message\":\"inner\",\"stack\":\"at a.js:1:2\",\"fileName\":\"a.js\",\"lineNumber\":1,\"columnNumber\":2}");
        assertEquals(JSReport.TYPE_ERROR, rep.type());
        assertEquals("inner", rep.message());
        assertEquals("a.js", rep.fileName());
        assertEquals(1, rep.lineNumber());
    }

    @Test
    void exceptionPlainTextKeepsFirstLineAndLocation() {
        var rep = JSReport.fromExceptionMessage("TypeError: x is not a function\n    at main (main.js:88:5)");
        assertEquals("TypeError: x is not a function", rep.message());
        assertEquals("main.js", rep.fileName());
        assertEquals(88, rep.lineNumber());
        assertEquals(5, rep.columnNumber());
    }

    @Test
    void nullMessageDoesNotThrow() {
        var rep = JSReport.fromExceptionMessage(null);
        assertEquals("unknown", rep.message());
        assertEquals(JSReport.TYPE_ERROR, rep.type());
        assertEquals(0, rep.lineNumber());
    }

    @Test
    void stackIsTruncatedInLogLine() {
        var rep = JSReport.parse(json("{\"message\":\"m\",\"stack\":\"l1\\nl2\\nl3\\nl4\\nl5\"}"));
        var line = rep.logLine("p", "p");
        assertTrue(line.contains("l1") && line.contains("l3"), line);
        assertFalse(line.contains("l4"), line);
    }
}
