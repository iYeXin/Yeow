package yeow.neoforge.v26;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.brigadier.context.CommandContext;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.permissions.Permissions;
import yeow.neoforge.common.CommandAdapter;
import yeow.neoforge.common.CommandExecutor;
import yeow.neoforge.common.CommandSpec;
import yeow.neoforge.common.Logging;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;

/**
 * 26.x 的命令适配（Brigadier）：注册/摘除/派发/同步 + sender 映射。
 *
 * <p>命令树是**扁平 literal + greedyString 参数**——Yeow 插件自己解析 argv（等价 Bukkit 的
 * `String[] args`）；权限/载荷/补全等待都在 common 的 `CommandBridge` 里。
 */
// LIMITATION(26.1): command.register 的 usage 字段未使用（Brigadier 没有 usage 文本；仅存 description）。
final class V26Commands implements CommandAdapter {
    private final Map<String, Set<String>> byPlugin = new ConcurrentHashMap<>();
    private volatile CommandDispatcher<CommandSourceStack> dispatcher;

    void setDispatcher(CommandDispatcher<CommandSourceStack> d) { this.dispatcher = d; }

    @Override
    public void registerAdmin(AdminExecutor admin) {
        var d = dispatcher;
        if (d == null) { Logging.logger().warning("/yeow not registered: dispatcher unavailable"); return; }
        d.register(Commands.literal("yeow")
            .requires(V26Commands::allowed)
            .executes(ctx -> {
                admin.run(sender(ctx.getSource()), new String[0], out(ctx.getSource()));
                return 1;
            })
            .then(Commands.argument("args", StringArgumentType.greedyString())
                .suggests((ctx, builder) -> {
                    // 管理命令的补全由 core 的 AdminCommand 提供（common 已封装）
                    for (var s : admin.complete(sender(ctx.getSource()), currentArgs(ctx))) builder.suggest(s);
                    return builder.buildFuture();
                })
                .executes(ctx -> {
                    admin.run(sender(ctx.getSource()), currentArgs(ctx), out(ctx.getSource()));
                    return 1;
                })));
    }

    @Override
    public boolean register(CommandSpec spec, CommandExecutor executor) {
        var d = dispatcher;
        if (d == null) return false;
        try {
            for (var n : spec.names()) {
                if (n == null || n.isEmpty()) continue;
                var root = Commands.literal(n);
                root.executes(ctx -> executor.execute(spec, sender(ctx.getSource()), new String[0], n));
                root.then(Commands.argument("args", StringArgumentType.greedyString())
                    .suggests((ctx, b) -> {
                        for (var s : executor.complete(spec, sender(ctx.getSource()), currentArgs(ctx))) b.suggest(s);
                        return b.buildFuture();
                    })
                    .executes(ctx -> executor.execute(spec, sender(ctx.getSource()), currentArgs(ctx), n)));
                d.register(root);
                byPlugin.computeIfAbsent(spec.plugin(), k -> ConcurrentHashMap.newKeySet()).add(n);
            }
            return true;
        } catch (Exception e) {
            Logging.logger().warning("command register failed for /" + spec.name() + ": " + e.getMessage());
            return false;
        }
    }

    @Override
    public void unregisterAll(String plugin) {
        var owned = byPlugin.remove(plugin);
        var d = dispatcher;
        if (owned == null || d == null) return;
        d.getRoot().getChildren().removeIf(n -> owned.contains(n.getName()));
    }

    @Override
    public void sync() {
        var s = YeowNeoForge.server();
        if (s == null) return;
        for (ServerPlayer p : s.getPlayerList().getPlayers()) s.getCommands().sendCommands(p);
    }

    @Override
    public boolean dispatch(String commandLine) {
        var s = YeowNeoForge.server();
        if (s == null) return false;
        var cmd = commandLine.startsWith("/") ? commandLine.substring(1) : commandLine;
        try {
            // 26.1 的 performPrefixedCommand 返回 void（未知命令只发给 source）——走 dispatcher 才能拿到结果
            s.getCommands().getDispatcher().execute(cmd, s.createCommandSourceStack());
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    // ── 辅助 ──────────────────────────────────────────────────────

    static Map<String, Object> sender(CommandSourceStack src) {
        var pl = src.getPlayer();
        var m = new LinkedHashMap<String, Object>();
        m.put("name", src.getTextName());
        m.put("uuid", pl != null ? pl.getUUID().toString() : "CONSOLE");
        m.put("isPlayer", pl != null);
        return m;
    }

    static boolean allowed(CommandSourceStack src) {
        return src.permissions().hasPermission(Permissions.COMMANDS_GAMEMASTER);
    }

    /** 输出适配：控制台/玩家都通过命令反馈（与 Paper 的 sendMessage 等价）。 */
    static Consumer<String> out(CommandSourceStack src) {
        return msg -> src.sendSuccess(() -> Component.literal(msg == null ? "" : msg), false);
    }

    /** 命令参数：greedyString → String[]（没有参数节点时为空数组）。 */
    static String[] currentArgs(CommandContext<CommandSourceStack> ctx) {
        try {
            var raw = StringArgumentType.getString(ctx, "args");
            // 规范：args 的最后一个元素是"正在输入中的参数"（可能为空字符串）
            if (raw == null || raw.isEmpty()) return new String[] { "" };
            return raw.trim().split("\\s+");
        } catch (Exception e) {
            return new String[0];
        }
    }

    /** 供诊断：已注册的插件命令名。 */
    List<String> registeredNames() {
        var out = new ArrayList<String>();
        byPlugin.values().forEach(out::addAll);
        return out;
    }
}




