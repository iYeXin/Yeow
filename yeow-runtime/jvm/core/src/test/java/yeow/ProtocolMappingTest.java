package yeow;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

/**
 * 统一上行帧 {@code (channel, t, p)} 的 task 权限节点解析
 * （{@link PermissionGate#taskNodes(String, JsonObject)} / {@link PermissionGate#nodeFor(String, String, JsonObject)}）。
 */
class ProtocolMappingTest {

    private static JsonObject p(String json) { return JsonParser.parseString(json).getAsJsonObject(); }

    @Test
    void singleTask() {
        assertArrayEquals(new String[]{"task:player.get"}, PermissionGate.taskNodes("player.get", p("{}")));
    }

    @Test
    void batchTasks() {
        assertArrayEquals(new String[]{"task:a", "task:b"},
            PermissionGate.taskNodes(null, p("{\"tasks\":[{\"type\":\"a\"},{\"type\":\"b\"},{\"n\":1}]}")));
    }

    @Test
    void emptyTypeAndNoTasks() {
        assertNull(PermissionGate.taskNodes(null, p("{}")));
        assertNull(PermissionGate.taskNodes("", p("{}")));
    }

    @Test
    void nullParamsTolerated() {
        assertArrayEquals(new String[]{"task:x"}, PermissionGate.taskNodes("x", null));
    }

    @Test
    void nodeForFrame() {
        assertEquals("task:player.get", PermissionGate.nodeFor("task", "player.get", p("{}")));
        assertEquals("fs:readFile", PermissionGate.nodeFor("fs", "readFile", p("{}")));
        assertEquals("log:INFO", PermissionGate.nodeFor("log", null, p("{}")));
        assertEquals("env:", PermissionGate.nodeFor("env", null, null));
        assertNull(PermissionGate.nodeFor("debug", "payload", p("{}")));
    }
}
