package yeow.neoforge.common;

import java.util.List;

/**
 * 一条 Yeow 插件命令的注册信息（协议 `command.register` 解析后的形态）。
 *
 * @param plugin       插件名
 * @param name         主命令名
 * @param aliases      别名（每个都注册成等价命令）
 * @param permission   权限节点（null = 所有人可执行）
 * @param callbackId   执行回调（插件 JS 侧）
 * @param completerCbId Tab 补全回调（null = 无补全）
 * @param description  描述（平台展示用，可为空）
 */
public record CommandSpec(
    String plugin,
    String name,
    List<String> aliases,
    String permission,
    String callbackId,
    String completerCbId,
    String description
) {
    public List<String> names() {
        var out = new java.util.ArrayList<String>(1 + (aliases == null ? 0 : aliases.size()));
        out.add(name);
        if (aliases != null) out.addAll(aliases);
        return out;
    }
}
