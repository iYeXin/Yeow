package yeow;

import com.google.gson.Gson;
import com.google.gson.JsonParser;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 统一错误对象的最小兜底：为**通道层**遗留的纯 {@code {"err": "..."}} 响应补上
 * {@code code: "error"}。
 *
 * <p>任务错误的 {@code code} 由 {@link TaskErrors} 精确分类；权限拒绝在构造时已带
 * {@code permission-denied}。本类只处理尚未迁移的通道错误（fs/http/service 等）：
 * 仅当结果就是单个 {@code err} 字段的对象（Map 或 JSON 字符串）时补 {@code "code":"error"}，
 * 不触碰带其他字段的数据对象，避免把正常载荷误当错误。</p>
 */
public final class ErrorEnvelope {
    private static final Gson GSON = new Gson();

    private ErrorEnvelope() {}

    public static Object decorate(Object result) {
        if (result instanceof Map<?, ?> m) {
            if (m.size() == 1 && m.containsKey("err") && !m.containsKey("code")) {
                var out = new LinkedHashMap<String, Object>();
                out.put("err", m.get("err"));
                out.put("code", "error");
                return out;
            }
            return result;
        }
        if (result instanceof String s && s.length() > 1 && s.charAt(0) == '{') {
            try {
                var el = JsonParser.parseString(s);
                if (el.isJsonObject()) {
                    var o = el.getAsJsonObject();
                    if (o.size() == 1 && o.has("err") && !o.has("code")) {
                        o.addProperty("code", "error");
                        return GSON.toJson(o);
                    }
                }
            } catch (Exception ignored) {}
        }
        return result;
    }
}
