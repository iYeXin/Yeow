package yeow;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

/**
 * 任务错误对象的统一形状：err / code / type / task / stack。
 *
 * <p>核心不变量：未知任务类型一律抛 {@link NotImplementedException}，文案与平台无关
 * （{@code Not implemented: <type>}），{@code code} 为 {@code not-implemented}。</p>
 */
class TaskErrorsTest {

    @Test
    void notImplemented() {
        var e = new NotImplementedException("world.does.not.exist");
        assertEquals("Not implemented: world.does.not.exist", e.getMessage());
        var o = TaskErrors.object(e, "world.does.not.exist", true);
        assertEquals("Not implemented: world.does.not.exist", o.get("err"));
        assertEquals("not-implemented", o.get("code"));
        assertEquals("NotImplementedException", o.get("type"));
        assertEquals("world.does.not.exist", o.get("task"));
        assertTrue(String.valueOf(o.get("stack")).contains("NotImplementedException"));
    }

    @Test
    void codeClassification() {
        assertEquals("platform-unsupported", TaskErrors.code(new UnsupportedOperationException("x")));
        assertEquals("permission-denied", TaskErrors.code(new SecurityException("x")));
        assertEquals("invalid-argument", TaskErrors.code(new IllegalArgumentException("x")));
        assertEquals("not-implemented", TaskErrors.code(new NotImplementedException("t")));
        assertEquals("error", TaskErrors.code(new IllegalStateException("x")));
    }

    @Test
    void batchItemHasNoStack() {
        var o = TaskErrors.object(new IllegalArgumentException("bad"), "player.get", false);
        assertFalse(o.containsKey("stack"));
        assertEquals("invalid-argument", o.get("code"));
        assertEquals("player.get", o.get("task"));
    }
}
