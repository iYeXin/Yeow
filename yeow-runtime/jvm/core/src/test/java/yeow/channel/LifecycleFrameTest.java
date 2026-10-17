package yeow.channel;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * {@code lifecycle} 帧语义（主插件与 Worker 共用）。
 *
 * <p>回归守护：Worker 侧曾把**所有** lifecycle 帧都当作卸载信号，于是 init.js 每次消息分发后
 * 自动发送的 {@code gc-collect}（句柄回收上报）会直接终止 Worker 的消息循环——Worker 中一旦有
 * JS 句柄被 GC（BossBar / 自定义 Inventory）即静默失效，且无任何日志。
 */
class LifecycleFrameTest {

    private static JsonObject p(String json) { return JsonParser.parseString(json).getAsJsonObject(); }

    @Test
    void gcCollectIsNotUnload() {
        assertFalse(LifecycleFrame.isUnload(LifecycleFrame.GC_COLLECT));
    }

    @Test
    void everyOtherLifecycleFrameIsUnload() {
        assertTrue(LifecycleFrame.isUnload("unloadDone"));
        assertTrue(LifecycleFrame.isUnload(""));
        assertTrue(LifecycleFrame.isUnload(null));
    }

    @Test
    void collectedIdsReadsArray() {
        assertEquals(List.of("a", "b"), LifecycleFrame.collectedIds(p("{\"ids\":[\"a\",\"b\"]}")));
        assertEquals(List.of(), LifecycleFrame.collectedIds(p("{\"ids\":[]}")));
    }

    @Test
    void collectedIdsToleratesMalformedPayload() {
        assertEquals(List.of(), LifecycleFrame.collectedIds(null));
        assertEquals(List.of(), LifecycleFrame.collectedIds(p("{}")));
        assertEquals(List.of(), LifecycleFrame.collectedIds(p("{\"ids\":null}")));
        assertEquals(List.of(), LifecycleFrame.collectedIds(p("{\"ids\":\"not-an-array\"}")));
    }

    @Test
    void collectedIdsSkipsNonPrimitiveElements() {
        assertEquals(List.of("a"), LifecycleFrame.collectedIds(p("{\"ids\":[\"a\",{},[1]]}")));
    }
}
