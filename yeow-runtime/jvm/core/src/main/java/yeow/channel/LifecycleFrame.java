package yeow.channel;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.List;

/**
 * {@code lifecycle} 通道帧语义（**主插件与 Worker 共用**）。
 *
 * <p>该通道承担两种互不相干的用途：
 * <ul>
 *   <li>{@code gc-collect}：JS 句柄回收上报（{@code init.js} 的 {@code _flushGC} 在每次
 *       消息分发后、只要 GC 队列非空就自动发送），载荷 {@code p.ids} 为待释放的句柄 id 列表
 *       ——**不是**卸载信号，执行单元必须继续运行；</li>
 *   <li>其余（{@code unloadDone} 等）：卸载信号，执行单元据此结束消息循环。</li>
 * </ul>
 *
 * <p>此前这两条语义由 {@code PluginThread} 与 {@code WorkerThread} 各自实现，且发生了分叉：
 * Worker 侧把**所有** lifecycle 帧一律当作卸载信号，于是 Worker 中任意 JS 句柄被 GC 后
 * （BossBar / 自定义 Inventory 等）其消息循环静默退出——插件侧看不到任何日志。
 * 把语义收敛到本类即可杜绝这类分叉。
 */
public final class LifecycleFrame {

    /** 句柄回收上报的操作名（{@code init.js} 的 {@code _flushGC} 发送）。 */
    public static final String GC_COLLECT = "gc-collect";

    private LifecycleFrame() {}

    /** 是否为卸载信号（要求执行单元结束消息循环）。 */
    public static boolean isUnload(String t) {
        return !GC_COLLECT.equals(t);
    }

    /**
     * {@code gc-collect} 帧待释放的句柄 id。
     *
     * <p>缺省 / 非数组 / 元素非标量一律按"无事可做"处理（返回空列表）：该帧由运行时自动发送，
     * 畸形载荷不得影响消息循环。
     */
    public static List<String> collectedIds(JsonObject p) {
        if (p == null || !p.has("ids") || !p.get("ids").isJsonArray()) return List.of();
        var arr = p.getAsJsonArray("ids");
        var out = new ArrayList<String>(arr.size());
        for (JsonElement el : arr) {
            if (el != null && el.isJsonPrimitive()) out.add(el.getAsString());
        }
        return out;
    }
}
