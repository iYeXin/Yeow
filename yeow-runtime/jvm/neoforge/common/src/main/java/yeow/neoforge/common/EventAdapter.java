package yeow.neoforge.common;

/**
 * 事件适配器：版本层负责"把 Yeow 事件键挂到该版本的事件总线"（幂等，惰性）。
 *
 * <p>实现约定：
 * <ul>
 *   <li>不支持的键要**告警并回滚注册标记**（不能静默忽略，否则插件以为订阅成功）；</li>
 *   <li>载荷字段必须与 Paper 的同名事件一致（`player` 是 uuid 字符串、`block` 是注册名……）；</li>
 *   <li>可取消事件在 `modsApplier` 里读 {@code cancelled} 并调用该版本的取消 API。</li>
 * </ul>
 */
public interface EventAdapter {

    void ensureRegistered(String eventType, EventSink sink);
}
