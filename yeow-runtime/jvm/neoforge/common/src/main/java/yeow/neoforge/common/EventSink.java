package yeow.neoforge.common;

import java.util.Map;
import java.util.function.Consumer;

/**
 * 事件落点：版本层把该版本的 MC 事件翻译成 Yeow 的 **camelCase 事件键 + Paper 同形载荷**，
 * 然后调用 {@link #dispatch}。
 *
 * <p>{@code modsApplier} 由版本层提供（闭包持有 MC 事件对象）：common 在 JS 于超时前
 * `event.complete` 后调用它，把 `cancelled` 等字段写回。只读事件传 {@code null}。
 */
public interface EventSink {

    void dispatch(String eventType, Map<String, Object> data,
                  Consumer<Map<String, Object>> modsApplier);
}
