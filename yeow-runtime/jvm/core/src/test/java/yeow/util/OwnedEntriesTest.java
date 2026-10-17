package yeow.util;

import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

/**
 * 按**条目身份**从注册表移除归属条目。
 *
 * <p>回归守护：命令注销此前按 {@code cmd.getName()} 匹配注册表的值，于是卸载一个插件会连带摘掉
 * 其它插件注册的**同名**命令（Bukkit 让同名命令共存于 {@code fallbackPrefix:name} 键下，但两者都是
 * 名为该名字的 {@code Command} 实例），并随即 {@code syncCommands()} 从客户端补全中抹掉。
 */
class OwnedEntriesTest {

    /** 未覆写 equals/hashCode 的哑条目——身份语义与 Bukkit {@code Command} 一致。 */
    private static final class Entry {
        final String name;
        Entry(String name) { this.name = name; }
    }

    @Test
    void removesOnlyOwnedInstancesEvenWhenNamesCollide() {
        var mine = new Entry("foo");
        var theirs = new Entry("foo"); // 同名、不同实例
        Map<String, Entry> known = new LinkedHashMap<>();
        known.put("a:foo", mine);   // SimpleCommandMap 的 fallbackPrefix 键
        known.put("b:foo", theirs); // 另一插件注册的同名命令
        known.put("foo", mine);     // 先到者同时占用裸名键

        assertEquals(2, OwnedEntries.removeAll(known, Set.of(mine)));
        assertEquals(1, known.size());
        assertSame(theirs, known.get("b:foo"), "其它插件的同名命令不得被移除");
    }

    @Test
    void removesNothingWhenNoInstanceIsOwned() {
        Map<String, Entry> known = new LinkedHashMap<>();
        known.put("b:foo", new Entry("foo"));

        assertEquals(0, OwnedEntries.removeAll(known, Set.of(new Entry("foo"))));
        assertEquals(1, known.size());
    }

    @Test
    void toleratesEmptyOrNullInputs() {
        Map<String, Entry> known = new LinkedHashMap<>();
        known.put("x", new Entry("x"));

        assertEquals(0, OwnedEntries.removeAll(known, List.of()));
        assertEquals(0, OwnedEntries.removeAll(known, null));
        assertEquals(0, OwnedEntries.removeAll(null, Set.of(new Entry("x"))));
        assertEquals(1, known.size());
    }
}
