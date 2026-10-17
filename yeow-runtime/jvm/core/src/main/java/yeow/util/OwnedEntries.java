package yeow.util;

import java.util.Collection;
import java.util.Map;

/**
 * 注册表（{@code 名称 → 条目}）的**归属移除**：只移除本次卸载的属主真正注册过的那些条目实例。
 *
 * <p>平台命令表就是这种结构：Bukkit 的 {@code CommandMap} 以 {@code 名称 → Command} 保存条目，
 * 且让**同名命令并存**（第二个注册者落到 {@code fallbackPrefix:name} 键下，裸名键则只属于先到者）。
 * 因此"按名字匹配值"来注销会连其它插件的同名命令一起摘掉——必须按条目**身份**匹配。
 *
 * <p>对未覆写 {@code equals} 的类型（如 Bukkit {@code Command}），{@link Collection#contains}
 * 即实例身份比较。
 */
public final class OwnedEntries {

    private OwnedEntries() {}

    /**
     * 从 {@code known} 的值中移除 {@code owned} 里出现的条目实例，返回实际移除的数量。
     *
     * @param known 注册表（原地修改）
     * @param owned 本次卸载属主拥有的条目（null / 空 = 无事可做）
     */
    public static <T> int removeAll(Map<String, T> known, Collection<T> owned) {
        if (known == null || known.isEmpty() || owned == null || owned.isEmpty()) return 0;
        int before = known.size();
        known.values().removeIf(owned::contains);
        return before - known.size();
    }
}
