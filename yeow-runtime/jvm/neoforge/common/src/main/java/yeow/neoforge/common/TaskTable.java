package yeow.neoforge.common;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 任务表：Yeow 任务类型 → 平台实现（**平台中立**，只有这一处 switch）。
 *
 * <p>分三类：
 * <ul>
 *   <li><b>控制帧</b>（`event.*` / `permission.*` / `command.*`）→ 对应桥；</li>
 *   <li><b>游戏操作</b>（`server.*` / `player.*` / `world.*`）→ {@link McOps}（版本层实现）；</li>
 *   <li><b>未实现</b> → 抛 {@code Not implemented on neoforge: <type>}，由调度器包成错误对象。
 *       不允许静默返回 null/假结果——插件必须能立刻看出"平台未实现"。</li>
 * </ul>
 *
 * <p>新增任务：在 {@link McOps} 加方法 → 这里加 case → 版本层实现。控制帧不需要动版本层。
 */
public final class TaskTable implements TaskExecutor {

    private final McOps ops;
    private final EventDispatcher events;
    private final PermissionModel permissions;
    private final CommandBridge commands;

    public TaskTable(McOps ops, EventDispatcher events, PermissionModel permissions, CommandBridge commands) {
        this.ops = ops;
        this.events = events;
        this.permissions = permissions;
        this.commands = commands;
    }

    @Override
    public Object execute(String type, JsonObject p) {
        return switch (type) {
            // ── 控制帧：事件 ─────────────────────────────────────────
            case "event.subscribe" -> {
                var et = p.get("eventType").getAsString();
                var mode = p.has("mode") ? p.get("mode").getAsString() : "";
                if ("watch".equals(mode)) {
                    events.subscribeWatch(p.get("pluginName").getAsString(), et, p.get("callbackId").getAsString());
                } else {
                    events.subscribe(p.get("pluginName").getAsString(), et, p.get("callbackId").getAsString());
                }
                yield true;
            }
            case "event.unsubscribe" -> {
                events.unsubscribe(p.get("pluginName").getAsString(), p.get("eventType").getAsString());
                yield true;
            }
            case "event.complete" -> {
                events.complete(p);
                yield true;
            }

            // ── 控制帧：权限（收拢到 Yeow 自己的模型）────────────────
            case "permission.register" -> {
                var node = p.has("node") ? p.get("node").getAsString() : null;
                var def = p.has("default") && !p.get("default").isJsonNull() ? p.get("default").getAsString() : "op";
                permissions.register(node, def);
                yield true;
            }
            case "permission.subscribeCheck" -> {
                permissions.subscribe(p.get("pluginName").getAsString(), p.get("callbackId").getAsString());
                yield true;
            }
            case "permission.unsubscribeCheck" -> {
                permissions.unsubscribe(p.get("pluginName").getAsString());
                yield true;
            }
            case "permission.complete" -> {
                permissions.complete(p);
                yield true;
            }

            // ── 控制帧：命令 ─────────────────────────────────────────
            case "command.register" -> commands.register(p);
            case "command.unregisterAll" -> commands.unregisterAll(p.get("pluginName").getAsString());
            case "command.dispatch" -> commands.dispatch(p);
            case "command.tabComplete" -> commands.tabComplete(p);

            // ── server ───────────────────────────────────────────────
            case "server.getVersion" -> ops.serverVersion();
            case "server.getMaxPlayers" -> ops.maxPlayers();
            case "server.getMotd" -> ops.motd();
            case "server.getTps" -> ops.tps();
            case "server.broadcast" -> ops.broadcast(text(p.get("message")));

            // ── player ───────────────────────────────────────────────
            case "player.get" -> resolvePlayer(p);
            case "player.getAll" -> ops.allPlayers();
            case "player.sendMessage" -> ops.sendMessage(requireUuid(p), text(p.get("message")));
            case "player.getLocation" -> ops.playerLocation(requireUuid(p));
            case "player.getHealth" -> ops.playerHealth(requireUuid(p));
            case "player.setHealth" -> ops.setPlayerHealth(requireUuid(p), p.get("value").getAsDouble());
            case "player.isOnline" -> resolvePlayer(p) != null;
            case "player.hasPermission" -> {
                var uuid = requireUuid(p);
                var node = permissionNode(p);
                var answer = permissions.check(uuid.toString(), node);
                // 没有权限管理插件回答 → 按节点默认策略（all / op / none；未注册按 op）
                yield answer != null ? answer : permissions.defaultAllows(node, uuid.toString());
            }

            // ── world ────────────────────────────────────────────────
            case "world.get" -> ops.worldGet(world(p));
            case "world.getAll" -> ops.worldAll();
            case "world.getBlock" -> ops.block(world(p), p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
            case "world.setBlock" -> ops.setBlock(world(p), p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt(),
                p.get("blockType").getAsString());
            // 26.x：世界时间是 WorldClock（读取 Level#getOverworldClockTime，写入 ServerClockManager）
            case "world.getTime" -> ops.worldTime(world(p));
            case "world.setTime" -> ops.setWorldTime(world(p), p.get("value").getAsLong());

            default -> throw new IllegalArgumentException("Not implemented on neoforge: " + type);
        };
    }

    // ── 解析辅助 ───────────────────────────────────────────────────

    /** 玩家解析：uuid → 名字 → identifier（与 Paper 的 resolve 优先级一致）。 */
    private Map<String, Object> resolvePlayer(JsonObject p) {
        if (p.has("uuid") && !p.get("uuid").isJsonNull()) {
            try {
                var m = ops.playerByUuid(UUID.fromString(p.get("uuid").getAsString()));
                if (m != null) return m;
            } catch (Exception ignored) { }
        }
        String name = null;
        if (p.has("name") && !p.get("name").isJsonNull()) name = p.get("name").getAsString();
        else if (p.has("identifier") && !p.get("identifier").isJsonNull()) name = p.get("identifier").getAsString();
        return name != null ? ops.playerByName(name) : null;
    }

    private UUID requireUuid(JsonObject p) {
        var m = resolvePlayer(p);
        if (m == null || m.get("uuid") == null) {
            throw new IllegalArgumentException("Player not found: "
                + (p.has("uuid") ? p.get("uuid") : p.get("identifier")));
        }
        return UUID.fromString(String.valueOf(m.get("uuid")));
    }

    private static String world(JsonObject p) {
        return p.has("world") && !p.get("world").isJsonNull() ? p.get("world").getAsString() : null;
    }

    /** 权限参数：字符串（协议文档格式）或对象 { node }。 */
    private static String permissionNode(JsonObject p) {
        var perm = p.get("permission");
        if (perm == null || perm.isJsonNull()) return "";
        return perm.isJsonObject() ? perm.getAsJsonObject().get("node").getAsString() : perm.getAsString();
    }

    /** 文本参数：字符串原样；{text} 取 text；其余 JSON 字符串化。 */
    static String text(JsonElement e) {
        if (e == null || e.isJsonNull()) return "";
        if (e.isJsonPrimitive()) return e.getAsString();
        if (e.isJsonObject() && e.getAsJsonObject().has("text")) return e.getAsJsonObject().get("text").getAsString();
        return e.toString();
    }

    /** 供测试/诊断：已知世界名。 */
    List<String> worlds() {
        return new ArrayList<>(ops.worlds());
    }

    /** 供诊断：空参数对象的统一形态。 */
    static Map<String, Object> empty() { return new LinkedHashMap<>(); }
}
