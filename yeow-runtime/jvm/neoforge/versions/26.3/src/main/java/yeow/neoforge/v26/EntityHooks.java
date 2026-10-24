package yeow.neoforge.v26;

import net.minecraft.world.entity.Entity;

/**
 * 26.3 的分叉实现：26.3 把 `Entity#setInvulnerable(boolean)` 改名为
 * `Entity#setPermanentlyInvulnerable(boolean)`，语义等价（Bukkit 的 invulnerable）。
 *
 * <p>由 `versions/26.3/build.gradle` 排除家族里的同名文件后生效；26.1 / 26.2 仍用家族版本。
 */
final class EntityHooks {
    private EntityHooks() {}

    static void setInvulnerable(Entity e, boolean value) {
        e.setPermanentlyInvulnerable(value);
    }
}
