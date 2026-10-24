package yeow.neoforge.v26;

import net.minecraft.world.entity.Entity;

/**
 * 26.x 家族内**单一 API 分叉点**的收口（26.3 用版本目录覆盖本文件）。
 *
 * <p>26.1 / 26.2：`Entity#setInvulnerable(boolean)`。
 * 26.3：该方法改名为 `Entity#setPermanentlyInvulnerable(boolean)`。
 *
 * <p>为什么单独一个类：家族共享源码只能编译到一行 API；这是"薄版本层"允许的分叉方式——
 * `versions/26.3/build.gradle` 用 `sourceSets.main.java.exclude(...)` 排除本文件，
 * 由 `versions/26.3/src/main/java/yeow/neoforge/v26/EntityHooks.java` 提供实现。
 * 新增分叉时照此办理，不要把整包复制成 family。
 */
final class EntityHooks {
    private EntityHooks() {}

    static void setInvulnerable(Entity e, boolean value) {
        e.setInvulnerable(value);
    }
}
