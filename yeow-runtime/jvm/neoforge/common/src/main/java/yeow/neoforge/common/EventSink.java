package yeow.neoforge.common;

import java.util.Map;
import java.util.function.Consumer;

/**
 * 事件落点：版本层把该版本的 MC 事件翻译成 Yeow 的 **camelCase 事件键 + Paper 同形载荷**，
 * 然后调用 {@link #dispatch}。
 *
 * <p>{@code cancellable} 对应载荷里的 `_cancellable`（规范要求）；{@code modsApplier} 由版本层提供
 * （闭包持有 MC 事件对象）：common 在 JS 于超时前 `event.complete` 后调用它，把 `cancelled` 等字段写回。
 * 只读事件（不可取消）传 {@code cancellable=false} + {@code modsApplier=null}。
 */
public interface EventSink {

    void dispatch(String eventType, Map<String, Object> data, boolean cancellable,
                  Consumer<Map<String, Object>> modsApplier);
}
