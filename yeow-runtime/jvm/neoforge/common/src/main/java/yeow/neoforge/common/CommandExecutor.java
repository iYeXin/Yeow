package yeow.neoforge.common;

import java.util.List;
import java.util.Map;

/**
 * 插件命令的执行/补全入口（版本层的 Brigadier 命令回调调用这里）。
 *
 * <p>返回码与 Brigadier 约定一致：1 = 已执行，0 = 被拒绝/未执行。
 */
public interface CommandExecutor {

    int execute(CommandSpec spec, Map<String, Object> sender, String[] args, String label);

    List<String> complete(CommandSpec spec, Map<String, Object> sender, String[] args);
}
