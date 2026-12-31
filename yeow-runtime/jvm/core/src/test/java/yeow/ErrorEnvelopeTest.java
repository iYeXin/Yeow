package yeow;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** 通道错误兜底：仅给「只有 err 字段」的遗留错误对象补 code，不触碰正常数据对象。 */
class ErrorEnvelopeTest {

    @Test
    void addsErrorCodeToPlainErrorMap() {
        var out = (Map<?, ?>) ErrorEnvelope.decorate(Map.of("err", "boom"));
        assertEquals("boom", out.get("err"));
        assertEquals("error", out.get("code"));
    }

    @Test
    void addsErrorCodeToPlainErrorJson() {
        assertEquals("{\"err\":\"boom\",\"code\":\"error\"}", ErrorEnvelope.decorate("{\"err\":\"boom\"}"));
    }

    @Test
    void leavesClassifiedAndDataObjectsAlone() {
        var coded = Map.of("err", "denied", "code", "permission-denied");
        assertSame(coded, ErrorEnvelope.decorate(coded));
        var data = Map.of("err", "not-an-error", "n", 1);
        assertSame(data, ErrorEnvelope.decorate(data));
        assertEquals("{\"err\":\"x\",\"n\":1}", ErrorEnvelope.decorate("{\"err\":\"x\",\"n\":1}"));
        assertEquals("true", ErrorEnvelope.decorate("true"));
        assertNull(ErrorEnvelope.decorate(null));
    }
}
