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
                // 规范允许 {pluginName, eventType} 或 {pluginName, callbackId}
                var et = p.has("eventType") && !p.get("eventType").isJsonNull() ? p.get("eventType").getAsString() : null;
                var cb = p.has("callbackId") && !p.get("callbackId").isJsonNull() ? p.get("callbackId").getAsString() : null;
                events.unsubscribe(p.get("pluginName").getAsString(), et, cb);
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
            case "server.getBlocks" -> ops.blockTypes();

            // ── player ───────────────────────────────────────────────
            case "player.get" -> resolvePlayer(p);
            case "player.getAll" -> ops.allPlayers();
            case "player.snap" -> ops.playerSnapshot(requireUuid(p));
            case "player.sendMessage" -> ops.sendMessage(requireUuid(p), text(p.get("message")));
            case "player.getLocation" -> ops.playerLocation(requireUuid(p));
            case "player.getWorld" -> ops.playerWorld(requireUuid(p));
            case "player.getHealth" -> ops.playerHealth(requireUuid(p));
            case "player.setHealth" -> ops.setPlayerHealth(requireUuid(p), p.get("value").getAsDouble());
            case "player.getPing" -> ops.playerPing(requireUuid(p));
            case "player.getGamemode" -> ops.playerGamemode(requireUuid(p));
            case "player.setGamemode" -> ops.setPlayerGamemode(requireUuid(p), str(p, "value"));
            case "player.getFood" -> ops.playerFood(requireUuid(p));
            case "player.setFood" -> ops.setPlayerFood(requireUuid(p), p.get("value").getAsInt());
            case "player.getSaturation" -> ops.playerSaturation(requireUuid(p));
            case "player.getExp" -> ops.playerExp(requireUuid(p));
            case "player.setExp" -> ops.setPlayerExp(requireUuid(p), p.get("value").getAsDouble());
            case "player.getLevel" -> ops.playerLevel(requireUuid(p));
            case "player.setLevel" -> ops.setPlayerLevel(requireUuid(p), p.get("value").getAsInt());
            case "player.getTotalExperience" -> ops.playerTotalExperience(requireUuid(p));
            case "player.giveExp" -> ops.givePlayerExperience(requireUuid(p), p.get("amount").getAsInt());
            case "player.getWalkSpeed" -> ops.playerWalkSpeed(requireUuid(p));
            case "player.setWalkSpeed" -> ops.setPlayerWalkSpeed(requireUuid(p), p.get("value").getAsDouble());
            case "player.getFlySpeed" -> ops.playerFlySpeed(requireUuid(p));
            case "player.setFlySpeed" -> ops.setPlayerFlySpeed(requireUuid(p), p.get("value").getAsDouble());
            case "player.getAllowFlight" -> ops.playerAllowFlight(requireUuid(p));
            case "player.setAllowFlight" -> ops.setPlayerAllowFlight(requireUuid(p), p.get("value").getAsBoolean());
            case "player.getFlying" -> ops.playerFlying(requireUuid(p));
            case "player.setFlying" -> ops.setPlayerFlying(requireUuid(p), p.get("value").getAsBoolean());
            case "player.getDisplayName" -> ops.playerDisplayName(requireUuid(p));
            case "player.setDisplayName" -> ops.setPlayerDisplayName(requireUuid(p), optString(p, "value"));
            case "player.isSneaking" -> ops.playerSneaking(requireUuid(p));
            case "player.isSprinting" -> ops.playerSprinting(requireUuid(p));
            case "player.getBedLocation" -> ops.playerBedLocation(requireUuid(p));
            case "player.teleport" -> ops.teleportPlayer(requireUuid(p), world(p),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(),
                p.get("yaw").getAsDouble(), p.get("pitch").getAsDouble());
            case "player.performCommand" -> ops.performPlayerCommand(requireUuid(p), str(p, "command"));
            case "player.kick" -> ops.kickPlayer(requireUuid(p), optString(p, "reason"));
            case "player.getItemInMainHand" -> ops.playerMainHand(requireUuid(p));
            case "player.setItemInMainHand" -> setHand(true, p);
            case "player.getItemInOffHand" -> ops.playerOffHand(requireUuid(p));
            case "player.setItemInOffHand" -> setHand(false, p);
            case "player.isOnline" -> resolvePlayer(p) != null;
            case "player.hasPermission" -> {
                var uuid = requireUuid(p);
                var node = permissionNode(p);
                var answer = permissions.check(uuid.toString(), node);
                // 没有权限管理插件回答 → 按节点默认策略（all / op / none；未注册按 op）
                yield answer != null ? answer : permissions.defaultAllows(node, uuid.toString());
            }

            // ── recipe ───────────────────────────────────────────────
            case "recipe.getForItem" -> ops.recipesForItem(itemSpec(p, "item") == null ? "" : itemSpec(p, "item").type());

            // ── advancement ──────────────────────────────────────────
            case "advancement.grant" -> ops.advancementGrant(requireUuid(p), str(p, "key"));
            case "advancement.revoke" -> ops.advancementRevoke(requireUuid(p), str(p, "key"));
            case "advancement.awardCriteria" -> ops.advancementAwardCriteria(requireUuid(p), str(p, "key"), str(p, "criteria"));
            case "advancement.revokeCriteria" -> ops.advancementRevokeCriteria(requireUuid(p), str(p, "key"), str(p, "criteria"));
            case "advancement.getProgress" -> ops.advancementProgress(requireUuid(p), str(p, "key"));

            // ── player 消息/音效/客户端侧 ────────────────────────────
            case "player.isOp" -> ops.playerIsOp(requireUuid(p));
            case "player.isFlying" -> ops.playerFlying(requireUuid(p));
            case "player.playSound" -> ops.playerPlaySound(requireUuid(p), str(p, "sound"),
                p.has("volume") ? p.get("volume").getAsFloat() : 1f,
                p.has("pitch") ? p.get("pitch").getAsFloat() : 1f);
            case "player.stopSound" -> ops.playerStopSound(requireUuid(p), str(p, "sound"));
            case "player.stopAllSounds" -> ops.playerStopAllSounds(requireUuid(p));
            case "player.sendTitle" -> ops.playerSendTitle(requireUuid(p), optString(p, "title"), optString(p, "subtitle"),
                p.has("fadeIn") ? p.get("fadeIn").getAsInt() : 10,
                p.has("stay") ? p.get("stay").getAsInt() : 70,
                p.has("fadeOut") ? p.get("fadeOut").getAsInt() : 20);
            case "player.sendActionBar" -> ops.playerSendActionBar(requireUuid(p), messageText(p));
            case "player.sendTabHeader" -> ops.playerSendTabHeader(requireUuid(p), optString(p, "header"), optString(p, "footer"));
            case "player.sendBlockChange" -> ops.playerSendBlockChange(requireUuid(p), optString(p, "world"),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(),
                str(p, "blockType"), stateMap(p, "state"));
            case "player.sendResourcePack" -> ops.playerSendResourcePack(requireUuid(p), str(p, "url"), optString(p, "hash"),
                messageText(p, "prompt"), boolOr(p, "force", false));
            case "player.setBorder" -> ops.playerSetBorder(requireUuid(p), p.get("size").getAsDouble());

            // ── server / block / material 杂项 ──────────────────────
            case "server.getItems" -> ops.itemTypes();
            case "server.getMaterials" -> ops.materialTypes();
            case "server.setMotd" -> ops.setMotd(str(p, "motd"));
            case "block.breakNaturally" -> ops.breakNaturally(world(p),
                p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
            case "material.isAir" -> ops.materialIsAir(str(p, "type"));
            case "material.isSolid" -> ops.materialIsSolid(str(p, "type"));
            case "material.getMaxDurability" -> ops.materialMaxDurability(str(p, "type"));

            // ── bossbar ──────────────────────────────────────────────
            case "bossbar.create" -> ops.bossbarCreate(str(p, "id"), str(p, "title"),
                str(p, "color"), str(p, "style"),
                p.has("progress") && !p.get("progress").isJsonNull() ? p.get("progress").getAsDouble() : 1.0,
                boolOr(p, "visible", true), pluginOf(p));
            case "bossbar.destroy" -> ops.bossbarDestroy(str(p, "id"));
            case "bossbar.setTitle" -> ops.bossbarSetTitle(str(p, "id"), str(p, "title"));
            case "bossbar.setProgress" -> ops.bossbarSetProgress(str(p, "id"), p.get("progress").getAsDouble());
            case "bossbar.setColor" -> ops.bossbarSetColor(str(p, "id"), str(p, "color"));
            case "bossbar.setStyle" -> ops.bossbarSetStyle(str(p, "id"), str(p, "style"));
            case "bossbar.setVisible" -> ops.bossbarSetVisible(str(p, "id"), p.get("visible").getAsBoolean());
            case "bossbar.addPlayer" -> ops.bossbarAddPlayer(str(p, "id"), requireUuid(p));
            case "bossbar.removePlayer" -> ops.bossbarRemovePlayer(str(p, "id"), requireUuid(p));
            case "bossbar.removeAll" -> ops.bossbarRemoveAll(str(p, "id"));
            case "bossbar.addFlag" -> ops.bossbarSetFlag(str(p, "id"), str(p, "flag"), true);
            case "bossbar.removeFlag" -> ops.bossbarSetFlag(str(p, "id"), str(p, "flag"), false);

            // ── inventory ────────────────────────────────────────────
            case "inventory.getItem" -> ops.invGetItem(invTarget(p), p.get("slot").getAsInt());
            case "inventory.setItem" -> ops.invSetItem(invTarget(p), p.get("slot").getAsInt(), itemSpec(p, "item"));
            case "inventory.setItems" -> ops.invSetItems(invTarget(p), intList(p, "slots"), itemSpec(p, "item"));
            case "inventory.fill" -> ops.invFill(invTarget(p), itemSpec(p, "item"));
            case "inventory.addItem" -> ops.invAddItem(invTarget(p), itemSpec(p, "item"));
            case "inventory.removeItem" -> ops.invRemoveItem(invTarget(p), itemSpec(p, "item"));
            case "inventory.clear" -> ops.invClear(invTarget(p),
                p.has("slot") && !p.get("slot").isJsonNull() ? p.get("slot").getAsInt() : null);
            case "inventory.getSize" -> ops.invSize(invTarget(p));
            case "inventory.getType" -> ops.invType(invTarget(p));
            case "inventory.getContents" -> ops.invContents(invTarget(p));
            case "inventory.setContents" -> ops.invSetContents(invTarget(p), itemSpecList(p));
            case "inventory.create" -> ops.invCreate(str(p, "id"),
                p.has("size") ? p.get("size").getAsInt() : 9, str(p, "title"), pluginOf(p));
            case "inventory.open" -> ops.invOpen(str(p, "id"), requireUuid(p));
            case "inventory.close" -> ops.invClose(str(p, "id"));
            case "inventory.closePlayer" -> ops.invClosePlayer(str(p, "id"), requireUuid(p));
            case "inventory.getViewers" -> ops.invViewers(str(p, "id"));
            case "inventory.destroy" -> ops.invDestroy(str(p, "id"));

            // ── pdc ──────────────────────────────────────────────────
            case "pdc.get" -> ops.pdcGet(pdcTarget(p), pdcKey(p));
            case "pdc.set" -> ops.pdcSet(pdcTarget(p), pdcKey(p), str(p, "value"));
            case "pdc.has" -> ops.pdcHas(pdcTarget(p), pdcKey(p));
            case "pdc.remove" -> ops.pdcRemove(pdcTarget(p), pdcKey(p));
            case "pdc.keys" -> ops.pdcKeys(pdcTarget(p));
            case "pdc.getAll" -> ops.pdcGetAll(pdcTarget(p), pluginOf(p));

            // ── scoreboard ───────────────────────────────────────────
            case "scoreboard.createBoard" -> ops.createBoard(str(p, "id"));
            case "scoreboard.deleteBoard" -> ops.deleteBoard(str(p, "id"));
            case "scoreboard.createObjective" -> ops.createObjective(board(p), str(p, "name"),
                str(p, "criteria"), str(p, "displayName"));
            case "scoreboard.deleteObjective" -> ops.deleteObjective(board(p), str(p, "name"));
            case "scoreboard.getObjectives" -> ops.getObjectives(board(p));
            case "scoreboard.setObjectiveDisplay" -> ops.setObjectiveDisplay(board(p), str(p, "name"), optString(p, "slot"));
            case "scoreboard.getScore" -> ops.getScore(board(p), str(p, "objective"), str(p, "entry"));
            case "scoreboard.setScore" -> ops.setScore(board(p), str(p, "objective"), str(p, "entry"),
                p.get("value").getAsInt());
            case "scoreboard.resetScore" -> ops.resetScore(board(p), str(p, "objective"), str(p, "entry"));
            case "scoreboard.createTeam" -> ops.createTeam(board(p), str(p, "name"));
            case "scoreboard.deleteTeam" -> ops.deleteTeam(board(p), str(p, "name"));
            case "scoreboard.getTeam" -> ops.getTeam(board(p), str(p, "name"));
            case "scoreboard.getTeams" -> ops.getTeams(board(p));
            case "scoreboard.setTeamDisplayName" -> ops.setTeamDisplayName(board(p), str(p, "name"), str(p, "displayName"));
            case "scoreboard.setTeamPrefix" -> ops.setTeamPrefix(board(p), str(p, "name"), str(p, "prefix"));
            case "scoreboard.setTeamSuffix" -> ops.setTeamSuffix(board(p), str(p, "name"), str(p, "suffix"));
            case "scoreboard.setTeamColor" -> ops.setTeamColor(board(p), str(p, "name"), str(p, "color"));
            case "scoreboard.setTeamFriendlyFire" -> ops.setTeamFriendlyFire(board(p), str(p, "name"),
                p.get("allow").getAsBoolean());
            case "scoreboard.setTeamSeeInvisible" -> ops.setTeamSeeInvisible(board(p), str(p, "name"),
                p.get("canSee").getAsBoolean());
            case "scoreboard.setTeamOption" -> ops.setTeamOption(board(p), str(p, "name"), str(p, "option"), str(p, "value"));
            case "scoreboard.teamAddEntry" -> ops.teamAddEntry(board(p), str(p, "name"), str(p, "entry"));
            case "scoreboard.teamRemoveEntry" -> ops.teamRemoveEntry(board(p), str(p, "name"), str(p, "entry"));
            case "scoreboard.teamGetEntries" -> ops.teamGetEntries(board(p), str(p, "name"));
            case "scoreboard.setPlayerBoard" -> ops.setPlayerBoard(requireUuid(p), optString(p, "board"));

            // ── entity ───────────────────────────────────────────────
            case "entity.get" -> {
                var u = entityUuid(p);
                yield ops.entityGet(u) != null ? Map.of("uuid", u.toString()) : null;
            }
            case "entity.snap" -> ops.entitySnapshot(requireEntityUuid(p));
            case "entity.getType" -> ops.entityType(requireEntityUuid(p));
            case "entity.getName" -> ops.entityName(requireEntityUuid(p));
            case "entity.getCustomName" -> ops.entityCustomName(requireEntityUuid(p));
            case "entity.setCustomName" -> ops.setEntityCustomName(requireEntityUuid(p), optString(p, "value"));
            case "entity.setCustomNameVisible" -> ops.setEntityCustomNameVisible(requireEntityUuid(p),
                p.get("value").getAsBoolean());
            case "entity.getWorld" -> ops.entityWorld(requireEntityUuid(p));
            case "entity.getLocation" -> ops.entitySnapshot(requireEntityUuid(p)).get("location");
            case "entity.teleport" -> ops.teleportEntity(requireEntityUuid(p), world(p),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(),
                p.get("yaw").getAsDouble(), p.get("pitch").getAsDouble());
            case "entity.isGlowing" -> ops.entityGlowing(requireEntityUuid(p));
            case "entity.setGlowing" -> ops.setEntityGlowing(requireEntityUuid(p), p.get("value").getAsBoolean());
            case "entity.isInvulnerable" -> ops.entityInvulnerable(requireEntityUuid(p));
            case "entity.setInvulnerable" -> ops.setEntityInvulnerable(requireEntityUuid(p), p.get("value").getAsBoolean());
            case "entity.isSilent" -> ops.entitySilent(requireEntityUuid(p));
            case "entity.setSilent" -> ops.setEntitySilent(requireEntityUuid(p), p.get("value").getAsBoolean());
            case "entity.hasGravity" -> ops.entityHasGravity(requireEntityUuid(p));
            case "entity.setGravity" -> ops.setEntityGravity(requireEntityUuid(p), p.get("value").getAsBoolean());
            case "entity.getPassengers" -> ops.entityPassengers(requireEntityUuid(p));
            case "entity.getVehicle" -> ops.entityVehicle(requireEntityUuid(p));
            case "entity.getBoundingBox" -> ops.entityBoundingBox(requireEntityUuid(p));
            case "entity.remove" -> ops.entityRemove(requireEntityUuid(p));
            case "entity.isDead" -> ops.entityDead(requireEntityUuid(p));
            case "entity.getHealth" -> ops.entityHealth(requireEntityUuid(p));
            case "entity.setHealth" -> ops.setEntityHealth(requireEntityUuid(p), p.get("value").getAsDouble());
            case "entity.getMaxHealth" -> ops.entityMaxHealth(requireEntityUuid(p));
            case "entity.addPotionEffect" -> ops.addPotionEffect(requireEntityUuid(p), str(p, "type"),
                intOr(p, "duration", 200), intOr(p, "amplifier", 0),
                boolOr(p, "ambient", true), boolOr(p, "particles", true), boolOr(p, "icon", true));
            case "entity.removePotionEffect" -> ops.removePotionEffect(requireEntityUuid(p), str(p, "type"));
            case "entity.clearPotionEffects" -> ops.clearPotionEffects(requireEntityUuid(p));
            case "entity.getActivePotionEffects" -> ops.entityActivePotionEffects(requireEntityUuid(p));
            case "entity.getVelocity" -> ops.entityVelocity(requireEntityUuid(p));
            case "entity.setVelocity" -> ops.setEntityVelocity(requireEntityUuid(p),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble());
            case "entity.getFireTicks" -> ops.entityFireTicks(requireEntityUuid(p));
            case "entity.setFireTicks" -> ops.setEntityFireTicks(requireEntityUuid(p), p.get("value").getAsInt());
            case "entity.getTicksLived" -> ops.entityTicksLived(requireEntityUuid(p));
            case "entity.setTicksLived" -> ops.setEntityTicksLived(requireEntityUuid(p), p.get("value").getAsInt());
            case "entity.isOnGround" -> ops.entityOnGround(requireEntityUuid(p));
            case "entity.damage" -> ops.damageEntity(requireEntityUuid(p), p.get("amount").getAsDouble(),
                optUuid(p, "damager"));
            case "entity.setTarget" -> ops.setEntityTarget(requireEntityUuid(p), optString(p, "targetUuid"),
                world(p), dbl(p, "x"), dbl(p, "y"), dbl(p, "z"), dbl(p, "speed"));

            // ── world ────────────────────────────────────────────────
            case "world.get" -> ops.worldGet(world(p));
            case "world.getAll" -> ops.worldAll();
            case "world.snap" -> ops.worldSnapshot(world(p));
            case "world.getBlock" -> ops.block(world(p), p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
            case "world.setBlock" -> ops.setBlock(world(p), p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt(),
                p.get("blockType").getAsString());
            // 26.x：世界时间是 WorldClock（读取 Level#getOverworldClockTime，写入 ServerClockManager）
            case "world.getTime" -> ops.worldTime(world(p));
            case "world.setTime" -> ops.setWorldTime(world(p), p.get("value").getAsLong());
            case "world.getEnvironment" -> ops.worldEnvironment(world(p));
            case "world.getHighestBlockY" -> ops.highestBlockY(world(p), p.get("x").getAsInt(), p.get("z").getAsInt());
            case "world.getSeed" -> ops.worldSeed(world(p));
            case "world.getGameRules" -> ops.worldGameRules(world(p));
            case "world.getGameRule" -> ops.worldGameRule(world(p), str(p, "rule"));
            case "world.setGameRule" -> ops.setWorldGameRule(world(p), str(p, "rule"), jsonValue(p.get("value")));
            case "world.getBorder" -> ops.worldBorder(world(p));
            case "world.getDifficulty" -> ops.worldDifficulty(world(p));
            case "world.setDifficulty" -> ops.setWorldDifficulty(world(p), str(p, "value"));
            case "world.getStorm" -> ops.worldStorm(world(p));
            case "world.setStorm" -> ops.setWorldStorm(world(p), p.get("value").getAsBoolean());
            case "world.getThundering" -> ops.worldThundering(world(p));
            case "world.setThundering" -> ops.setWorldThundering(world(p), p.get("value").getAsBoolean());
            case "world.getSpawnLocation" -> ops.worldSpawnLocation(world(p));
            case "world.getBiome" -> ops.worldBiome(world(p), p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
            case "world.getBlockLightLevel" -> ops.blockLight(world(p), p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
            case "world.getSkyLightLevel" -> ops.skyLight(world(p), p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
            case "chunk.getSnapshot" -> ops.chunkSnapshot(world(p), p.get("x").getAsInt(), p.get("z").getAsInt());
            case "chunk.getTopSnapshot" -> ops.chunkTopSnapshot(world(p), p.get("x").getAsInt(), p.get("z").getAsInt(),
                boolOr(p, "withHeight", false));
            case "world.getChunkAt" -> ops.chunkAt(world(p), p.get("x").getAsInt(), p.get("z").getAsInt());
            case "world.isChunkLoaded" -> ops.chunkLoaded(world(p), p.get("x").getAsInt(), p.get("z").getAsInt());
            case "world.isChunkGenerated" -> ops.chunkGenerated(world(p), p.get("x").getAsInt(), p.get("z").getAsInt());
            case "world.loadChunk" -> ops.loadChunk(world(p), p.get("x").getAsInt(), p.get("z").getAsInt());
            case "world.unloadChunk" -> ops.unloadChunk(world(p), p.get("x").getAsInt(), p.get("z").getAsInt());
            case "world.playSound" -> ops.playSound(world(p), str(p, "sound"),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(),
                p.has("volume") ? p.get("volume").getAsFloat() : 1f,
                p.has("pitch") ? p.get("pitch").getAsFloat() : 1f);
            case "world.spawnParticle" -> ops.spawnParticle(world(p), str(p, "particle"),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(),
                p.has("count") ? p.get("count").getAsInt() : 1,
                dbl0(p, "offsetX"), dbl0(p, "offsetY"), dbl0(p, "offsetZ"),
                dbl0(p, "speed"));
            case "world.dropItem" -> ops.dropItem(world(p),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(),
                itemSpec(p, "item"));
            case "world.strikeLightning" -> ops.strikeLightning(world(p),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(), false);
            case "world.strikeLightningEffect" -> ops.strikeLightning(world(p),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(), true);
            case "world.setBorderCenter" -> ops.setBorderCenter(world(p), p.get("x").getAsDouble(), p.get("z").getAsDouble());
            case "world.setBorderSize" -> ops.setBorderSize(world(p), p.get("size").getAsDouble());
            case "world.setBorderDamage" -> ops.setBorderDamage(world(p), dbl(p, "amount"), dbl(p, "buffer"));
            case "world.setBorderWarning" -> ops.setBorderWarning(world(p),
                p.has("distance") && !p.get("distance").isJsonNull() ? p.get("distance").getAsInt() : null,
                p.has("time") && !p.get("time").isJsonNull() ? p.get("time").getAsInt() : null);
            case "world.setBorderMoving" -> ops.setBorderMoving(world(p),
                p.get("from").getAsDouble(), p.get("to").getAsDouble(), p.get("seconds").getAsLong());
            case "world.setSpawnLocation" -> ops.setWorldSpawn(world(p),
                p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
            case "world.spawnEntity" -> ops.spawnEntity(world(p), str(p, "type"),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble());
            case "world.getEntities" -> ops.worldEntities(world(p));
            case "world.getPlayers" -> ops.worldPlayers(world(p));
            case "world.getNearbyEntities" -> ops.worldNearbyEntities(world(p),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(),
                p.get("radius").getAsDouble());
            case "world.createExplosion" -> ops.createExplosion(world(p),
                p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble(),
                p.has("power") ? p.get("power").getAsFloat() : 4f,
                boolOr(p, "setFire", false), boolOr(p, "breakBlocks", true));
            case "world.spawnItem" -> {
                var item = p.getAsJsonObject("item");
                yield ops.spawnItem(world(p), item.get("type").getAsString(),
                    item.has("amount") ? item.get("amount").getAsInt() : 1,
                    p.get("x").getAsDouble(), p.get("y").getAsDouble(), p.get("z").getAsDouble());
            }
            // 26.x 没有 Bukkit WorldType 对应物（Paper 在异常时同样返回 null）
            case "world.getWorldType" -> null;

            default -> throw new IllegalArgumentException("Not implemented on neoforge: " + type);
        };
    }

    // ── 解析辅助 ───────────────────────────────────────────────────

    /** 手持物品读写（`item` 为空/air → 清空）。 */
    private Object setHand(boolean main, JsonObject p) {
        var uuid = requireUuid(p);
        var item = p.has("item") && !p.get("item").isJsonNull() ? p.getAsJsonObject("item") : null;
        var type = item != null && item.has("type") ? item.get("type").getAsString() : "";
        var amount = item != null && item.has("amount") ? item.get("amount").getAsInt() : 1;
        Map<String, Object> meta = null;
        if (item != null && item.has("meta") && item.get("meta").isJsonObject()) {
            meta = toMap(item.getAsJsonObject("meta"));
        }
        return main ? ops.setPlayerMainHand(uuid, type, amount, meta)
            : ops.setPlayerOffHand(uuid, type, amount, meta);
    }

    /** JsonObject → 普通 Map（供物品 meta 这类小对象跨 SPI 传递）。 */
    private static Map<String, Object> toMap(JsonObject o) {
        var m = new LinkedHashMap<String, Object>();
        for (var e : o.entrySet()) m.put(e.getKey(), toJava(e.getValue()));
        return m;
    }

    private static Object toJava(JsonElement e) {
        if (e == null || e.isJsonNull()) return null;
        if (e.isJsonPrimitive()) {
            var prim = e.getAsJsonPrimitive();
            if (prim.isBoolean()) return prim.getAsBoolean();
            if (prim.isNumber()) return prim.getAsDouble();
            return prim.getAsString();
        }
        if (e.isJsonArray()) {
            var list = new ArrayList<Object>();
            for (var el : e.getAsJsonArray()) list.add(toJava(el));
            return list;
        }
        return toMap(e.getAsJsonObject());
    }

    private static Object jsonValue(JsonElement e) { return toJava(e); }

    private static String str(JsonObject p, String key) {
        return p.has(key) && !p.get(key).isJsonNull() ? p.get(key).getAsString() : null;
    }

    private static String optString(JsonObject p, String key) { return str(p, key); }

    /** Inventory 寻址：id（自定义）→ uuid（玩家）→ world+x+y+z（容器方块）。 */
    private static InvTarget invTarget(JsonObject p) {
        var id = optString(p, "id");
        if (id != null && !id.isEmpty()) return InvTarget.ofCustom(id);
        var uuid = optString(p, "uuid");
        if (uuid != null && !uuid.isEmpty()) return InvTarget.ofPlayer(uuid);
        if (p.has("x") && p.has("y") && p.has("z")
            && !p.get("x").isJsonNull() && !p.get("y").isJsonNull() && !p.get("z").isJsonNull()) {
            return InvTarget.ofBlock(world(p), p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
        }
        throw new IllegalArgumentException("inventory target requires id / uuid / world+xyz");
    }

    /** `{type, amount, meta?}`；缺省/空 item 返回 null（= 清空）。 */
    private static ItemSpec itemSpec(JsonObject p, String field) {
        if (!p.has(field) || p.get(field).isJsonNull()) return null;
        return itemSpecOf(p.getAsJsonObject(field));
    }

    private static ItemSpec itemSpecOf(JsonObject o) {
        if (o == null) return null;
        var type = o.has("type") && !o.get("type").isJsonNull() ? o.get("type").getAsString() : "";
        var amount = o.has("amount") && !o.get("amount").isJsonNull() ? o.get("amount").getAsInt() : 1;
        Map<String, Object> meta = o.has("meta") && o.get("meta").isJsonObject()
            ? toMap(o.getAsJsonObject("meta")) : null;
        return new ItemSpec(type, amount, meta);
    }

    private static List<ItemSpec> itemSpecList(JsonObject p) {
        var out = new ArrayList<ItemSpec>();
        if (!p.has("items") || !p.get("items").isJsonArray()) return out;
        for (var el : p.getAsJsonArray("items")) {
            out.add(el == null || el.isJsonNull() ? null : itemSpecOf(el.getAsJsonObject()));
        }
        return out;
    }

    private static List<Integer> intList(JsonObject p, String field) {
        var out = new ArrayList<Integer>();
        if (!p.has(field) || !p.get(field).isJsonArray()) return out;
        for (var el : p.getAsJsonArray(field)) out.add(el.getAsInt());
        return out;
    }

    /** PDC 寻址：uuid → 方块（world+x+y+z）→ 世界。 */
    private static PdcTarget pdcTarget(JsonObject p) {
        var uuid = optString(p, "uuid");
        if (uuid != null && !uuid.isEmpty()) return PdcTarget.ofEntity(uuid);
        if (p.has("x") && p.has("y") && p.has("z")
            && !p.get("x").isJsonNull() && !p.get("y").isJsonNull() && !p.get("z").isJsonNull()) {
            return PdcTarget.ofBlock(world(p), p.get("x").getAsInt(), p.get("y").getAsInt(), p.get("z").getAsInt());
        }
        return PdcTarget.ofWorld(world(p));
    }

    /** PDC key：`namespace:key`；裸 key 用插件命名空间（`_plugin`，缺省 `yeow`）；小写 + 字符校验。 */
    static String pdcKey(JsonObject p) {
        var raw = str(p, "key");
        if (raw == null || raw.isEmpty()) throw new IllegalArgumentException("pdc key required");
        var full = (raw.contains(":") ? raw : pluginOf(p) + ":" + raw).toLowerCase(java.util.Locale.ROOT);
        if (!full.matches("[a-z0-9/._-]+:[a-z0-9/._-]+")) {
            throw new IllegalArgumentException("Invalid pdc key: " + raw);
        }
        return full;
    }

    private static String pluginOf(JsonObject p) {
        return p.has("_plugin") && !p.get("_plugin").isJsonNull() ? p.get("_plugin").getAsString() : "yeow";
    }

    /** 计分板寻址：`board` 字段（自定义 id）；缺省/空 → 主计分板。 */
    private static String board(JsonObject p) { return optString(p, "board"); }

    private static int intOr(JsonObject p, String key, int dflt) {
        return p.has(key) && !p.get(key).isJsonNull() ? p.get(key).getAsInt() : dflt;
    }

    private static boolean boolOr(JsonObject p, String key, boolean dflt) {
        return p.has(key) && !p.get(key).isJsonNull() ? p.get(key).getAsBoolean() : dflt;
    }

    /** Message 对象：`{text}` / 纯文本 / null → 空串。 */
    private static String messageText(JsonObject p, String field) {
        if (!p.has(field) || p.get(field).isJsonNull()) return null;
        var el = p.get(field);
        if (el.isJsonObject()) {
            var o = el.getAsJsonObject();
            return o.has("text") && !o.get("text").isJsonNull() ? o.get("text").getAsString() : "";
        }
        return el.getAsString();
    }

    private static String messageText(JsonObject p) { return messageText(p, "message"); }

    private static Map<String, Object> stateMap(JsonObject p, String field) {
        return p.has(field) && p.get(field).isJsonObject() ? toMap(p.getAsJsonObject(field)) : null;
    }

    private static double dbl0(JsonObject p, String key) {
        return p.has(key) && !p.get(key).isJsonNull() ? p.get(key).getAsDouble() : 0.0;
    }

    private static Double dbl(JsonObject p, String key) {
        return p.has(key) && !p.get(key).isJsonNull() ? p.get(key).getAsDouble() : null;
    }

    private static UUID entityUuid(JsonObject p) { return UUID.fromString(str(p, "uuid")); }

    /** 实体必须存在（不存在时抛错，而不是静默返回 null——插件要能立刻看出问题）。 */
    private UUID requireEntityUuid(JsonObject p) {
        var u = entityUuid(p);
        if (ops.entityGet(u) == null) throw new IllegalArgumentException("Entity not found: " + u);
        return u;
    }

    private static UUID optUuid(JsonObject p, String key) {
        var s = str(p, key);
        if (s == null || s.isEmpty()) return null;
        try { return UUID.fromString(s); } catch (Exception e) { return null; }
    }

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
        if (name == null) return null;
        // identifier 可能直接是 UUID（yeow-api 的 Player.get(uuid) 走这条路）：先按 UUID 解析
        try {
            var m = ops.playerByUuid(UUID.fromString(name));
            if (m != null) return m;
        } catch (Exception ignored) { }
        return ops.playerByName(name);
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











