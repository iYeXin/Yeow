package yeow.neoforge.common;

import java.util.Map;

/**
 * 物品载荷（**平台中立**）：`{type, amount, meta?}` 的强类型形态。
 *
 * <p>`null` 表示空物品（空气）——setItem / setContents 里用它清空槽位。
 * `meta` 只包含该平台能无损映射的字段（见 `COVERAGE.md` 的已知限制）。
 */
public record ItemSpec(String type, int amount, Map<String, Object> meta) {

    public boolean isEmpty() { return type == null || type.isEmpty(); }

    public static ItemSpec empty() { return new ItemSpec("", 0, null); }
}
