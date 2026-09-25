package yeow.channel;

/**
 * Java → JS 下行消息：以参数三元组 {@code (t, p, r)} 投递给绑定句柄 {@code $hm}
 * （见 {@code QuickJSContext#callHandleArgs}），取代旧的 JSON 信封
 * {@code {"t":..,"p":..,"r":..}} —— 下行不再携带包装嵌套。
 *
 * @param t    消息类型：cb / INIT / LOAD / DISABLE / RELOAD / DEBUG
 * @param p    主字符串载荷（回调 id / ping）；可为 null
 * @param r    结果对象；{@code rawR} 为 true 时是已序列化的 JSON 字符串
 * @param rawR r 是否为现成 JSON（true 时 r 必须为 String 或 null）
 */
public record DownMessage(String t, String p, Object r, boolean rawR) {
    /** 无载荷控制消息（INIT/LOAD/DISABLE/RELOAD）。 */
    public static DownMessage of(String t) { return new DownMessage(t, null, null, true); }

    /** 带单字符串载荷的控制消息（DEBUG:ping）。 */
    public static DownMessage of(String t, String p) { return new DownMessage(t, p, null, true); }

    /** 回调结果（对象，由 JS 线程序列化）。 */
    public static DownMessage cb(String cbId, Object result) { return new DownMessage("cb", cbId, result, false); }

    /** 回调结果（已是 JSON 字符串；null 表示 JSON null）。 */
    public static DownMessage cbRaw(String cbId, String resultJson) { return new DownMessage("cb", cbId, resultJson, true); }
}
