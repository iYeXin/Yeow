package yeow;

import com.google.gson.JsonObject;

import java.io.File;
import java.util.Map;
import java.util.logging.Logger;

/**
 * 平台桥：core 对宿主平台的**全部**逆依赖点（唯一平台耦合面，编译期由模块边界强制）。
 *
 * Paper/Bukkit 实现见 {@code yeow.paper.YeowRuntime}；其他 JVM 平台（Folia 等）
 * 实现本接口即可接入同一套引擎。
 */
public interface PlatformHost {

    /** 宿主日志器（JS 插件日志、引擎告警统一输出）。 */
    Logger logger();

    /** Minecraft 版本（env 通道）。 */
    String minecraftVersion();

    /** 运行时自身版本（env 通道 yeow.version；未知时返回 null）。 */
    String runtimeVersion();

    /** 平台名（env 通道 yeow.platform，如 "paper"）。 */
    String platformName();

    /**
     * 运行时能力快照（env 的 {@code spec} + {@code capabilities}）。
     *
     * <p>默认从 classpath 的 {@code /yeow/spec-capabilities.json} 读取——该文件由
     * {@code yeow-runtime/spec-capabilities.mjs} 从规范分档元数据 + 实现生成，由各平台打进
     * 自己的运行时 jar（Paper/Folia 资源目录；NeoForge common 资源）。宿主也可以覆写本方法直接给出
     * 能力表；返回 {@code null} 表示未提供（插件侧按 Core-only 兜底）。</p>
     *
     * <p>形状：{@code { "level": "core|standard|extension|none",
     * "capabilities": { "tasks": { "<task>": "full|approx|none" }, "events": { ... } } }}。</p>
     */
    default Map<String, Object> specCapabilities() {
        try (var in = PlatformHost.class.getResourceAsStream("/yeow/spec-capabilities.json")) {
            if (in == null) return null;
            var json = new String(in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
            @SuppressWarnings("unchecked")
            var map = (Map<String, Object>) new com.google.gson.Gson().fromJson(json, Map.class);
            return map;
        } catch (Exception e) {
            return null;
        }
    }

    /** 运行时数据目录（plugins/Yeow，插件扫描/缓存/报告）。 */
    File dataFolder();

    /** 当前线程是否宿主游戏线程（Paper：主线程）。 */
    boolean isGameThread();

    /** 在游戏线程上执行（非游戏线程调用时投递；游戏线程上直接执行）。 */
    void onGameThread(Runnable r);

    /**
     * 清理插件的平台侧资源：命令注销、事件退订、GUI/BossBar 句柄释放。
     * 插件卸载、热重载、Worker 卸载时由引擎调用。
     */
    void purgePlatformResources(String pluginName);

    /** 命令注册表变更后同步（刷新客户端 Tab 补全列表）。 */
    void syncCommands();

    /**
     * 在游戏线程上执行 {@code r} 并等待完成；已在游戏线程时**就地执行**（不排队）。
     *
     * <p>宿主侧资源清理（命令表注销 / 玩家视图与 BossBar 释放）只能在游戏线程上做：命令表等
     * 宿主结构并非线程安全，跨线程改写在主线程遍历它（Tab 补全 / 派发）时可能损坏或抛错。
     * 而**卸载与重载都可能从非游戏线程发起**——dev 热重载在 JDK HttpClient 的 WebSocket 线程、
     * 挂起自恢复在 `yeow-recovery` 线程——两者的阻塞部分（等 JS 线程退出，最长 5s+2s）又
     * 绝不能在游戏线程上跑（会冻结 tick）。因此：**阻塞部分留在调用线程，宿主 API 部分经本方法
     * 回到游戏线程**。
     *
     * <p>等待是有界的：若游戏线程在 {@code timeoutMs} 内没能执行（例如正卡在事件自旋里——
     * 事件自旋只排空 Yeow 任务池，不会执行宿主调度器队列），本方法告警并返回 false，
     * 由调用方继续。资源清理被推迟/跳过是显式告警的，不静默。
     *
     * @param what 告警文案（说明在等什么，便于定位）
     * @return true = 已执行；false = 等待超时（未执行）
     */
    default boolean onGameThreadAndWait(Runnable r, long timeoutMs, String what) {
        if (r == null) return true;
        if (isGameThread()) {
            r.run();
            return true;
        }
        var done = new java.util.concurrent.CompletableFuture<Void>();
        try {
            onGameThread(() -> {
                try {
                    r.run();
                } catch (Throwable t) {
                    logger().warning("[Yeow] " + what + " failed on the game thread: " + t);
                } finally {
                    done.complete(null);
                }
            });
        } catch (Throwable t) {
            logger().warning("[Yeow] " + what + " could not be scheduled on the game thread: " + t);
            return false;
        }
        try {
            done.get(timeoutMs, java.util.concurrent.TimeUnit.MILLISECONDS);
            return true;
        } catch (Exception e) {
            logger().warning("[Yeow] " + what + " did not run on the game thread within " + timeoutMs
                + "ms (" + e.getClass().getSimpleName() + ") — host resources may linger");
            return false;
        }
    }

    /**
     * 测试桥用的控制台命令入口（可选能力；默认不支持）。实现方负责把命令投递到合适的宿主线程。
     * 返回 false 表示未执行/命令无效，调用方自行区分；生产路径不依赖此方法。
     */
    default boolean supportsConsoleCommands() { return false; }

    default boolean dispatchConsoleCommand(String command) { return false; }

    /**
     * debug 通道 `command` 节点（运行时内部测试，如性能基准）。
     * **可选接口**：默认不实现（返回 not implemented），平台按需覆写；
     * core 只转发结果，不关心具体逻辑——指令解析、执行线程等均由平台实现负责
     * （Paper：切主线程执行世界修改；Folia：按区块把修改投递到对应 region 线程）。
     * 开放条件（仅开发模式）与协议解析在 core（PluginThread）。
     */
    default Object debugCommand(JsonObject p) {
        return java.util.Map.of("err", "not implemented", "code", "not-implemented");
    }
}
