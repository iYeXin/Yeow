package yeow.compat;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Collections;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 版本兼容的 {@code org.bukkit.Registry} 访问 shim。
 *
 * <p><b>为什么需要它</b>：注册表常量字段在不同 Paper 版本间**存在性与命名都不同**（用 {@code javap} 对
 * paper-api jar 实测）：
 * <ul>
 *   <li>{@code Registry.PARTICLE_TYPE}：1.18.2 / 1.19.4 **不存在**（1.20.4+ 才有）；</li>
 *   <li>{@code Registry.EFFECT}：1.18.2 / 1.19.4 **不存在**，其旧名是 {@code Registry.POTION_EFFECT_TYPE}；</li>
 *   <li>{@code MATERIAL} / {@code ENTITY_TYPE} / {@code ATTRIBUTE} / {@code ENCHANTMENT} / {@code SOUNDS}：这些版本都有。</li>
 * </ul>
 * 直接写 {@code Registry.EFFECT} 会编译为 {@code getstatic}，在旧版本上运行期抛
 * {@code NoSuchFieldError}（实测 1.19.4：{@code NoSuchFieldError: Registry PARTICLE_TYPE}）。
 *
 * <p><b>额外陷阱（本 shim 的存在理由之二）</b>：{@code org.bukkit.Registry} 在 1.18/1.19 是**类**、
 * 在 1.20.4+ 是**接口**。按 1.21.4 API 编译时，任何对注册表**实例方法**的调用都会编译成
 * {@code invokeinterface}，在旧版（类）上会抛 {@code IncompatibleClassChangeError}。因此这里
 * **只把注册表当 {@code Object} 处理**：取字段与方法全部反射，迭代时只经由 {@link Iterable}
 * （JDK 接口，与 Bukkit 的形态无关）。
 *
 * <p><b>语义契约</b>：字段/方法不可用或未命中时一律返回 {@code null}（不抛异常），由调用方走既有的
 * 旧式枚举回退路径（例如 {@code Particle.valueOf(...)}、{@code PotionEffectType.getByName(...)}），
 * 从而与改动前的行为一致。
 *
 * <p>本类位于 core 模块，**刻意不引用任何 {@code org.bukkit} 类型**（core 平台无关）。
 */
public final class RegistryCompat {

    private static final String REGISTRY_CLASS = "org.bukkit.Registry";

    /** 候选字段名串 -> 注册表对象（缺失记为 empty）。 */
    private static final Map<String, Optional<Object>> REGISTRIES = new ConcurrentHashMap<>();

    /** 注册表实现类 -> 其按键查询方法。 */
    private static final Map<Class<?>, Method> GET_METHODS = new ConcurrentHashMap<>();

    private RegistryCompat() {}

    /**
     * 按候选顺序取注册表对象（新名在前、旧名在后），例如 {@code registry("EFFECT", "POTION_EFFECT_TYPE")}。
     *
     * @return 注册表对象；候选字段在该版本都不存在时返回 {@code null}
     */
    public static Object registry(String... candidates) {
        if (candidates == null || candidates.length == 0) return null;
        String cacheKey = String.join("|", candidates);
        return REGISTRIES.computeIfAbsent(cacheKey, k -> Optional.ofNullable(resolve(candidates))).orElse(null);
    }

    private static Object resolve(String[] candidates) {
        try {
            Class<?> type = Class.forName(REGISTRY_CLASS);
            for (String name : candidates) {
                try {
                    Field field = type.getField(name);
                    Object value = field.get(null);
                    if (value != null) return value;
                } catch (NoSuchFieldException | IllegalAccessException | SecurityException ignored) {
                    // 该版本没有这个字段（或不可读）-> 试下一个候选名
                }
            }
        } catch (Throwable ignored) {
            // Registry 类不存在 / 反射受限 -> 交由调用方回退
        }
        return null;
    }

    /**
     * 反射调用注册表的按键查询（{@code get(NamespacedKey)}）。
     *
     * @return 注册项；注册表不可用、键不匹配或未命中时返回 {@code null}
     */
    public static Object get(Object registry, Object key) {
        if (registry == null || key == null) return null;
        Class<?> type = registry.getClass();
        try {
            Method method = GET_METHODS.get(type);
            if (method == null) {
                method = findGet(type, key);
                if (method == null) return null;
                GET_METHODS.putIfAbsent(type, method);
            }
            if (!method.getParameterTypes()[0].isInstance(key)) return null;
            return method.invoke(registry, key);
        } catch (Throwable ignored) {
            return null;
        }
    }

    /** 便捷组合：取候选字段对应的注册表并按键查询。 */
    public static Object lookup(Object key, String... candidates) {
        return get(registry(candidates), key);
    }

    /**
     * 以 {@link Iterable} 视图暴露注册表内容（顺序与注册表自身迭代顺序一致）。
     *
     * <p>对 {@code Iterable}（JDK 接口）分派是安全的：无论 {@code Registry} 在目标版本是类还是接口，
     * 这里都不会对 {@code Registry} 自身产生编译期方法分派，因此不会触发
     * {@code IncompatibleClassChangeError}。
     *
     * @return 可迭代视图；注册表不可用时返回空集合
     */
    @SuppressWarnings("unchecked")
    public static Iterable<Object> iterable(Object registry) {
        if (registry instanceof Iterable<?> it) return (Iterable<Object>) it;
        return Collections.emptyList();
    }

    /**
     * 命名空间键 → 旧版常量名：剥掉 {@code namespace:} 前缀、{@code -} → {@code _}、转大写。
     * 例：{@code minecraft:flame} → {@code FLAME}、{@code minecraft:jump-boost} → {@code JUMP_BOOST}。
     */
    public static String legacyName(String key) {
        if (key == null) return null;
        String s = key;
        int i = s.indexOf(':');
        if (i >= 0) s = s.substring(i + 1);
        return s.replace('-', '_').toUpperCase(java.util.Locale.ROOT);
    }

    /**
     * 现代键名 → 旧版常量名（历史改名）。新版仍用现代名，因此查找顺序固定为"现代名优先、别名兜底"。

     * <p>本表只收录**已用 javap 核实过**的旧名（例如 1.18.2/1.19.4/1.20.4 上
     * {@code PotionEffectType} 有 {@code FAST_DIGGING} 而无 {@code HASTE}）。
     */
    private static final Map<String, String> LEGACY_ALIASES = Map.ofEntries(
        Map.entry("HASTE", "FAST_DIGGING"),
        Map.entry("STRENGTH", "INCREASE_DAMAGE"),
        Map.entry("INSTANT_HEALTH", "HEAL"),
        Map.entry("INSTANT_DAMAGE", "HARM"),
        Map.entry("JUMP_BOOST", "JUMP"),
        Map.entry("NAUSEA", "CONFUSION"),
        Map.entry("RESISTANCE", "DAMAGE_RESISTANCE"),
        Map.entry("SLOWNESS", "SLOW"),
        Map.entry("MINING_FATIGUE", "SLOW_DIGGING"));

    /**
     * 旧版回退：把命名空间键解析为某个类型的常量（枚举常量 → 静态字段 → 别名表）。
     *
     * <p>旧版（1.18–1.20.4）的 {@code Particle}/{@code Material}/{@code EntityType} 是**枚举**、
     * {@code PotionEffectType} 是带静态字段的**类**；新版是注册表。这里两种形态都覆盖，
     * 取不到返回 {@code null}（不抛异常），由调用方给出可读错误。
     */
    @SuppressWarnings({"unchecked", "rawtypes"})
    public static Object constant(Class<?> type, String key) {
        String name = legacyName(key);
        if (type == null || name == null) return null;
        String alias = LEGACY_ALIASES.get(name);
        String[] candidates = alias != null && !alias.equals(name) ? new String[] {name, alias} : new String[] {name};
        for (String candidate : candidates) {
            if (type.isEnum()) {
                try {
                    return Enum.valueOf((Class) type, candidate);
                } catch (IllegalArgumentException ignored) {
                    // 该版本身份名不同（或不是枚举常量）-> 试别名/静态字段
                }
            }
            try {
                Field f = type.getField(candidate);
                if (java.lang.reflect.Modifier.isStatic(f.getModifiers())) return f.get(null);
            } catch (ReflectiveOperationException | SecurityException ignored) {
                // 无此常量 -> 试下一个候选
            }
        }
        return null;
    }

    private static Method findGet(Class<?> registryClass, Object key) {
        for (Method m : registryClass.getMethods()) {
            if (!"get".equals(m.getName()) || m.getParameterCount() != 1) continue;
            if (m.getParameterTypes()[0].isInstance(key)) return m;
        }
        return null;
    }
}
