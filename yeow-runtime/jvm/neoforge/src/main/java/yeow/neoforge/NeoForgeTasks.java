package yeow.neoforge;

import com.google.gson.JsonObject;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Blocks;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * NeoForge 任务实现（PoC：只覆盖一小撮任务类型，验证 core ↔ 平台链路可行）。
 *
 * <p>任务名与载荷形状**必须**与 Paper/Folia 一致（`yeow-api` 按同一套名字调用），
 * 这里刻意只实现「形状简单、语义明确」的一批：
 * <ul>
 *   <li>{@code server.getVersion} / {@code server.getMaxPlayers} / {@code server.getMotd} / {@code server.broadcast}</li>
 *   <li>{@code player.get} / {@code player.getAll} / {@code player.sendMessage} / {@code player.getLocation}
 *       / {@code player.getHealth} / {@code player.setHealth}</li>
 *   <li>{@code world.getBlock} / {@code world.setBlock}</li>
 *   <li>控制帧：{@code event.subscribe} / {@code event.unsubscribe} / {@code event.complete}、
 *       {@code permission.*}（PoC 为无操作，见 README）</li>
 * </ul>
 * 其余任务一律抛「Not implemented on neoforge」，由调度器包成错误对象回给 JS——
 * 插件侧看到的是明确的「平台未实现」，而不是静默失败或假结果。
 */
final class NeoForgeTasks {
    private NeoForgeTasks() { }

    static Object execute(String type, JsonObject p) {
        var server = YeowNeoForge.server();
        if (server == null) throw new IllegalStateException("server is not running");

        return switch (type) {
            // ── 控制帧：事件桥 ────────────────────────────────────────
            case "event.subscribe" -> {
                var et = p.get("eventType").getAsString();
                var mode = p.has("mode") ? p.get("mode").getAsString() : "";
                var bridge = YeowNeoForge.instance().events();
                if ("watch".equals(mode)) bridge.subscribeWatch(p.get("pluginName").getAsString(), et, p.get("callbackId").getAsString());
                else bridge.subscribe(p.get("pluginName").getAsString(), et, p.get("callbackId").getAsString());
                yield true;
            }
            case "event.unsubscribe" -> {
                YeowNeoForge.instance().events().unsubscribe(p.get("pluginName").getAsString(), p.get("eventType").getAsString());
                yield true;
            }
            case "event.complete" -> {
                YeowNeoForge.instance().events().complete(p);
                yield true;
            }
            // ── 控制帧：权限（收拢到 Yeow 自己的模型：权限管理插件经 onPermissionCheck 提供）──
            // `permission.register`：节点 + 默认值进 Yeow 注册表（NeoForge 没有可写的 Bukkit 权限表，
            //   所以默认策略由我们自己的注册表承担：all / op / none）。
            case "permission.register" -> {
                var node = p.has("node") ? p.get("node").getAsString() : null;
                var def = p.has("default") && !p.get("default").isJsonNull() ? p.get("default").getAsString() : "op";
                YeowNeoForge.instance().permissions().register(node, def);
                yield true;
            }
            case "permission.subscribeCheck" -> {
                YeowNeoForge.instance().permissions().subscribe(
                    p.get("pluginName").getAsString(), p.get("callbackId").getAsString());
                yield true;
            }
            case "permission.unsubscribeCheck" -> {
                YeowNeoForge.instance().permissions().unsubscribe(p.get("pluginName").getAsString());
                yield true;
            }
            case "permission.complete" -> {
                YeowNeoForge.instance().permissions().complete(p);
                yield true;
            }

            // ── 控制帧：命令（注册/派发/注销，协议与 Paper 一致）──────
            case "command.register" -> YeowNeoForge.instance().commands().register(p);
            case "command.unregisterAll" -> YeowNeoForge.instance().commands().unregisterAll(p.get("pluginName").getAsString());
            case "command.dispatch" -> YeowNeoForge.instance().commands().dispatch(p);
            case "command.tabComplete" -> YeowNeoForge.instance().commands().tabComplete(p);

            // ── server ───────────────────────────────────────────────
            case "server.getVersion" -> server.getServerVersion();
            case "server.getMaxPlayers" -> server.getMaxPlayers();
            case "server.getMotd" -> server.getMotd();
            case "server.getTps" -> null; // 与 Folia 一致：没有全局 TPS 时返回 null，插件自行降级
            case "server.broadcast" -> {
                server.getPlayerList().broadcastSystemMessage(
                    Component.literal(text(p.get("message"))), false);
                yield true;
            }

            // ── player ───────────────────────────────────────────────
            case "player.get" -> {
                var pl = player(p);
                yield pl != null ? Map.of("uuid", pl.getUUID().toString(), "name", playerName(pl)) : null;
            }
            case "player.getAll" -> {
                var out = new ArrayList<Map<String, Object>>();
                for (var pl : server.getPlayerList().getPlayers()) {
                    out.add(Map.of("uuid", pl.getUUID().toString(), "name", playerName(pl)));
                }
                yield out;
            }
            case "player.sendMessage" -> {
                requirePlayer(p).sendSystemMessage(Component.literal(text(p.get("message"))));
                yield true;
            }
            case "player.getLocation" -> {
                var pl = requirePlayer(p);
                var m = new LinkedHashMap<String, Object>();
                m.put("x", pl.getX()); m.put("y", pl.getY()); m.put("z", pl.getZ());
                m.put("yaw", (double) pl.getYRot()); m.put("pitch", (double) pl.getXRot());
                m.put("world", levelName(pl.level()));
                yield m;
            }
            case "player.getHealth" -> requirePlayer(p).getHealth();
            case "player.setHealth" -> {
                requirePlayer(p).setHealth(p.get("value").getAsFloat());
                yield true;
            }
            case "player.isOnline" -> player(p) != null;
            // Yeow 生态权限检查：先问权限管理插件（permission.subscribeCheck），无人回答回退 OP 等级。
            // 与 Paper 的 player.hasPermission 同语义（payload 兼容字符串与 { node } 两种形态）。
            case "player.hasPermission" -> {
                var pl = requirePlayer(p);
                var perm = p.get("permission");
                var node = perm != null && perm.isJsonObject()
                    ? perm.getAsJsonObject().get("node").getAsString()
                    : (perm != null && !perm.isJsonNull() ? perm.getAsString() : "");
                var bridge = YeowNeoForge.instance().permissions();
                var answer = bridge.check(pl.getUUID().toString(), node);
                if (answer != null) yield answer;
                // 没有权限管理插件回答 → 按节点默认策略（all / op / none；未注册按 op）
                yield bridge.defaultAllows(node, pl.getUUID().toString());
            }

            // ── world ────────────────────────────────────────────────
            case "world.getBlock" -> {
                var lvl = level(p);
                var pos = pos(p);
                var st = lvl.getBlockState(pos);
                var m = new LinkedHashMap<String, Object>();
                m.put("type", BuiltInRegistries.BLOCK.getKey(st.getBlock()).toString());
                m.put("x", pos.getX()); m.put("y", pos.getY()); m.put("z", pos.getZ());
                // PoC：方块属性（BlockState 的 property map）暂不展开，返回空对象（形状保持）
                m.put("state", Map.of());
                m.put("world", levelName(lvl));
                yield m;
            }
            case "world.setBlock" -> {
                var lvl = level(p);
                var pos = pos(p);
                var raw = p.get("blockType").getAsString();
                var id = Identifier.tryParse(raw);
                if (id == null) throw new IllegalArgumentException("Invalid block id: " + raw);
                var block = BuiltInRegistries.BLOCK.getValue(id);
                if (block == null || block == Blocks.AIR && !"minecraft:air".equals(id.toString())) {
                    throw new IllegalArgumentException("Unknown block type: " + raw);
                }
                lvl.setBlock(pos, block.defaultBlockState(), 3);
                yield true;
            }
            // 26.1 把世界时间改成了 WorldClock（LevelData 不再有 getDayTime）：
            // 读取 = Level#getOverworldClockTime；写入 = ServerClockManager#setTotalTicks。
            case "world.getTime" -> level(p).getOverworldClockTime();
            case "world.setTime" -> {
                var registry = server.registryAccess().lookupOrThrow(net.minecraft.core.registries.Registries.WORLD_CLOCK);
                var clock = registry.getOrThrow(net.minecraft.world.clock.WorldClocks.OVERWORLD);
                server.clockManager().setTotalTicks(clock, p.get("value").getAsLong());
                yield true;
            }

            default -> throw new IllegalArgumentException("Not implemented on neoforge: " + type);
        };
    }

    // ── 解析辅助 ───────────────────────────────────────────────────

    static String playerName(ServerPlayer pl) {
        var name = pl.getName();
        return name != null ? name.getString() : pl.getStringUUID();
    }

    /** 玩家解析：uuid → 名字 → identifier（与 Paper 的 resolve 一致的优先级）。 */
    static ServerPlayer player(JsonObject p) {
        var server = YeowNeoForge.server();
        if (server == null || p == null) return null;
        if (p.has("uuid") && !p.get("uuid").isJsonNull()) {
            try { return server.getPlayerList().getPlayer(UUID.fromString(p.get("uuid").getAsString())); }
            catch (Exception ignored) { }
        }
        String name = null;
        if (p.has("name") && !p.get("name").isJsonNull()) name = p.get("name").getAsString();
        else if (p.has("identifier") && !p.get("identifier").isJsonNull()) name = p.get("identifier").getAsString();
        return name != null ? server.getPlayerList().getPlayerByName(name) : null;
    }

    private static ServerPlayer requirePlayer(JsonObject p) {
        var pl = player(p);
        if (pl == null) throw new IllegalArgumentException("Player not found: " + (p.has("uuid") ? p.get("uuid") : p.get("identifier")));
        return pl;
    }

    /** 世界解析：按 {@code world} 名匹配维度路径（overworld / the_nether / the_end），缺省主世界。 */
    static ServerLevel level(JsonObject p) {
        var server = YeowNeoForge.server();
        if (server == null) throw new IllegalStateException("server is not running");
        var wanted = p != null && p.has("world") && !p.get("world").isJsonNull() ? p.get("world").getAsString() : null;
        if (wanted == null || wanted.isEmpty()) return server.overworld();
        for (var lvl : server.getAllLevels()) {
            if (wanted.equals(levelName(lvl)) || wanted.equals(lvl.dimension().identifier().toString())) return lvl;
        }
        throw new IllegalArgumentException("World not found: " + wanted);
    }

    /** 维度名：{@code dimension().identifier().getPath()}（overworld / the_nether / the_end）。 */
    static String levelName(Level level) {
        return level.dimension().identifier().getPath();
    }

    private static BlockPos pos(JsonObject p) {
        return new BlockPos(p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
    }

    /** 文本参数：字符串原样；{@code {text}} 取 text；其余 JSON 字符串化。 */
    static String text(com.google.gson.JsonElement e) {
        if (e == null || e.isJsonNull()) return "";
        if (e.isJsonPrimitive()) return e.getAsString();
        if (e.isJsonObject() && e.getAsJsonObject().has("text")) return e.getAsJsonObject().get("text").getAsString();
        return e.toString();
    }
}
