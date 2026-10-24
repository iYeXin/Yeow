package yeow.neoforge.common;

import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * 命令适配器：版本层把 Yeow 的命令挂到该版本的命令系统（26.x：Brigadier）。
 *
 * <p>所有业务（权限判定、载荷构造、等待补全结果、Profile 采样）都在
 * {@link CommandBridge}；版本层只做"注册/摘除命令 + 把 sender 变成 Map"。
 */
public interface CommandAdapter {

    /** 注册 `/yeow` 管理命令：执行时调用 `admin.run(sender, args, out)`。 */
    void registerAdmin(AdminExecutor admin);

    /** 注册一条插件命令（含别名）；失败返回 false（不假装成功）。 */
    boolean register(CommandSpec spec, CommandExecutor executor);

    /** 摘除某插件注册的全部命令，随后同步命令树。 */
    void unregisterAll(String plugin);

    /** 把当前命令树推给在线玩家。 */
    void sync();

    /** 以控制台身份派发一条命令（`command.dispatch`）。 */
    boolean dispatch(String commandLine);

    /** 管理命令执行入口（sender 为 {@code {name, uuid, isPlayer}}）。 */
    interface AdminExecutor {
        void run(Map<String, Object> sender, String[] args, Consumer<String> out);

        /** Tab 补全（逻辑在 core 的 AdminCommand；返回已排序的建议）。 */
        List<String> complete(Map<String, Object> sender, String[] args);
    }
}
