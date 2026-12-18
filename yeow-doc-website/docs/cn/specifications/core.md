# 核心规范清单（Core）

> 本页由 `yeow-doc-website/scripts/spec-tiers.mjs` 从 `spec-tiers.json` 生成，**请勿手改**；分档调整请编辑元数据后重新生成。
> 核心档定义见 [三档规范](tiers.md)。

## 核心任务 (110)

| 模块 | 任务 |
| --- | --- |
| server | `server.broadcast`、`server.getMaxPlayers`、`server.getMotd`、`server.getVersion` |
| player | `player.get`、`player.getAll`、`player.getDisplayName`、`player.getExp`、`player.getFood`、`player.getGamemode`、`player.getHealth`、`player.getItemInMainHand`、`player.getItemInOffHand`、`player.getLevel`、`player.getLocation`、`player.getPing`、`player.getWorld`、`player.hasPermission`、`player.isOnline`、`player.isSneaking`、`player.isSprinting`、`player.kick`、`player.performCommand`、`player.sendActionBar`、`player.sendMessage`、`player.sendTabHeader`、`player.sendTitle`、`player.setDisplayName`、`player.setExp`、`player.setFood`、`player.setGamemode`、`player.setHealth`、`player.setItemInMainHand`、`player.setItemInOffHand`、`player.setLevel`、`player.teleport` |
| world | `world.dropItem`、`world.get`、`world.getAll`、`world.getBiome`、`world.getBlock`、`world.getBlockLightLevel`、`world.getDifficulty`、`world.getEntities`、`world.getEnvironment`、`world.getHighestBlockY`、`world.getNearbyEntities`、`world.getPlayers`、`world.getSeed`、`world.getSkyLightLevel`、`world.getSpawnLocation`、`world.getStorm`、`world.getThundering`、`world.getTime`、`world.setBlock`、`world.setDifficulty`、`world.setSpawnLocation`、`world.setStorm`、`world.setThundering`、`world.setTime`、`world.spawnEntity`、`world.spawnItem` |
| entity | `entity.damage`、`entity.get`、`entity.getCustomName`、`entity.getHealth`、`entity.getLocation`、`entity.getMaxHealth`、`entity.getName`、`entity.getType`、`entity.getVelocity`、`entity.getWorld`、`entity.isDead`、`entity.remove`、`entity.setCustomName`、`entity.setHealth`、`entity.setVelocity`、`entity.teleport` |
| inventory | `inventory.addItem`、`inventory.clear`、`inventory.fill`、`inventory.getContents`、`inventory.getItem`、`inventory.getSize`、`inventory.getType`、`inventory.removeItem`、`inventory.setContents`、`inventory.setItem`、`inventory.setItems` |
| pdc | `pdc.get`、`pdc.getAll`、`pdc.has`、`pdc.keys`、`pdc.remove`、`pdc.set` |
| command | `command.dispatch`、`command.register`、`command.tabComplete`、`command.unregisterAll` |
| event | `event.complete`、`event.subscribe`、`event.unsubscribe` |
| permission | `permission.complete`、`permission.register`、`permission.subscribeCheck`、`permission.unsubscribeCheck` |
| block | `block.breakNaturally` |
| material | `material.getMaxDurability`、`material.isAir`、`material.isSolid` |

## 核心事件 (21)

`playerJoin`、`playerQuit`、`playerChat`、`playerCommand`、`playerDeath`、`playerRespawn`、`playerTeleport`、`playerItemConsume`、`playerDropItem`、`playerPickupItem`、`playerExpChange`、`playerLevelChange`、`playerGameModeChange`、`entityDamage`、`entityDeath`、`entityRegainHealth`、`entityTarget`、`blockBreak`、`blockPlace`、`inventoryClose`、`serverCommand`

## 核心值域 (9)

`registry-key`、`gamemode`、`difficulty`、`environment`、`inventory-type`、`text-color`、`message-key`、`block-state`、`death-type`

## 核心文本特性 (11)

`escape`、`newline`、`named-color`、`hex-color`、`bold`、`italic`、`underlined`、`strikethrough`、`obfuscated`、`reset`、`message-object`

## 核心格式 (12)

`package`、`manifest`、`frames`、`callbacks`、`lifecycle`、`permissions`、`errors`、`location`、`item-basic`、`message`、`block-state`、`event-envelope`
