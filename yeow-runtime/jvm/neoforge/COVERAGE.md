# NeoForge 规范覆盖清单

> 本文件由 `node yeow-runtime/jvm/neoforge/coverage.mjs` 生成，**不要手改**（改完源码重跑即可）。
> 事实来源：规范 `specifications/task`（任务期望面）、`yeow-api/src/event.ts` 的 `EventMap`（事件期望面）、
> Paper `Tasks.java` / `EventBridge.EVENTS`（参考实现）、NeoForge `TaskTable.java` / `V26Events.java`（当前实现）。

**图例**：✅ 已实现（NeoForge 有对应 case）；⬜ 未实现；`H` = 只在 Paper 参考实现里出现（规范页未列，
可能是平台扩展或待补文档）。

## 汇总

| 类别 | 已实现 / 总数 | 覆盖率 |
| --- | ---: | ---: |
| 规范游戏任务 | 215 / 218 | 99% |
| 游戏任务（含 Paper 扩展） | 219 / 222 | 99% |
| 控制帧（event/command/permission） | 11 / 11 | 100% |
| 事件（EventMap） | 35 / 41 | 85% |

## 核心机制

| 机制 | 状态 | 实现位置 / 说明 |
| --- | --- | --- |
| 任务派发 + 未实现错误 | ✅ | `common/TaskTable`（唯一 switch；未实现抛 `Not implemented on neoforge: <type>`） |
| 事件拦截（可回写 / 可取消） | ✅ | `common/EventDispatcher` + 版本层 `modsApplier`；`event.complete` 的 `mods` 回写 |
| 事件只读订阅 | ✅ | `event.subscribe`（`mode: watch`）不等完成帧、不回写 |
| 事件超时 / 慢事件告警 | ✅ | `AdaptiveWait`（100µs 自旋 ↔ 100µs park）；超时记 `EventMetric` → core 的 `event.timeout` 告警 |
| 多插件订阅合并 | ✅ | 串行投递；`cancelled` 任一为 true 即取消（与 Paper 一致） |
| 命令注册 / 别名 / 注销 / 派发 | ✅ | `common/CommandBridge` + `V26Commands`（Brigadier literal + greedy 参数） |
| Tab 补全（异步请求-响应） | ✅ | `command.tabComplete` + `SyncCallbackHelper`；Brigadier `suggests` 内混合等待 |
| 权限节点注册 / 检查器 / 默认值 | ✅ | `common/PermissionModel`：`onPermissionCheck` 优先 → `all/op/none` → 未注册按 `op`；控制台恒允许 |
| 权限与命令执行共用一条链路 | ✅ | `CommandBridge.execute` 先 `permissions.check`，再按节点默认值 |
| `/yeow` 管理命令 | ✅ | core `AdminCommand`（`/yeow` 用 OP 判定，引导性，不依赖插件） |
| 调度（HIGH/NORMAL/LOW + tick 预算） | ✅ | `common/SchedulerCore`（`ServerTickEvent.Post` 驱动） |
| 定时器 / Worker / fs / http / assets / util | ✅ | core 通道（平台无关） |
| 二进制传输 | ⬜ | `BinaryCodec.ENABLED=false`（core 级开关，与平台无关） |

## advancement.*（5/5）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `advancement.awardCriteria` | ✅ | ✓ | ✓ |
| `advancement.getProgress` | ✅ | ✓ | ✓ |
| `advancement.grant` | ✅ | ✓ | ✓ |
| `advancement.revoke` | ✅ | ✓ | ✓ |
| `advancement.revokeCriteria` | ✅ | ✓ | ✓ |

## block.*（1/1）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `block.breakNaturally` | ✅ | ✓ | ✓ |

## bossbar.*（12/12）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `bossbar.addFlag` | ✅ | ✓ | ✓ |
| `bossbar.addPlayer` | ✅ | ✓ | ✓ |
| `bossbar.create` | ✅ | ✓ | ✓ |
| `bossbar.destroy` | ✅ | ✓ | ✓ |
| `bossbar.removeAll` | ✅ | ✓ | ✓ |
| `bossbar.removeFlag` | ✅ | ✓ | ✓ |
| `bossbar.removePlayer` | ✅ | ✓ | ✓ |
| `bossbar.setColor` | ✅ | ✓ | ✓ |
| `bossbar.setProgress` | ✅ | ✓ | ✓ |
| `bossbar.setStyle` | ✅ | ✓ | ✓ |
| `bossbar.setTitle` | ✅ | ✓ | ✓ |
| `bossbar.setVisible` | ✅ | ✓ | ✓ |

## chunk.*（2/2）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `chunk.getSnapshot` | ✅ | ✓ | ✓ |
| `chunk.getTopSnapshot` | ✅ | ✓ | ✓ |

## entity.*（39/39）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `entity.addPotionEffect` | ✅ | ✓ | ✓ |
| `entity.clearPotionEffects` | ✅ | ✓ | ✓ |
| `entity.damage` | ✅ | ✓ | ✓ |
| `entity.get` | ✅ | ✓ | ✓ |
| `entity.getActivePotionEffects` | ✅ | ✓ | ✓ |
| `entity.getBoundingBox` | ✅ | ✓ | ✓ |
| `entity.getCustomName` | ✅ | ✓ | ✓ |
| `entity.getFireTicks` | ✅ | ✓ | ✓ |
| `entity.getHealth` | ✅ | ✓ | ✓ |
| `entity.getLocation` | ✅ | ✓ | ✓ |
| `entity.getMaxHealth` | ✅ | ✓ | ✓ |
| `entity.getName` | ✅ | ✓ | ✓ |
| `entity.getPassengers` | ✅ | ✓ | ✓ |
| `entity.getTicksLived` | ✅ | ✓ | ✓ |
| `entity.getType` | ✅ | ✓ | ✓ |
| `entity.getVehicle` | ✅ | ✓ | ✓ |
| `entity.getVelocity` | ✅ | ✓ | ✓ |
| `entity.getWorld` | ✅ | ✓ | ✓ |
| `entity.hasGravity` | ✅ | ✓ | ✓ |
| `entity.isDead` | ✅ | ✓ | ✓ |
| `entity.isGlowing` | ✅ | ✓ | ✓ |
| `entity.isInvulnerable` | ✅ | ✓ | ✓ |
| `entity.isOnGround` | ✅ | ✓ | ✓ |
| `entity.isSilent` | ✅ | ✓ | ✓ |
| `entity.remove` | ✅ | ✓ | ✓ |
| `entity.removePotionEffect` | ✅ | ✓ | ✓ |
| `entity.setCustomName` | ✅ | ✓ | ✓ |
| `entity.setCustomNameVisible` | ✅ | ✓ | ✓ |
| `entity.setFireTicks` | ✅ | ✓ | ✓ |
| `entity.setGlowing` | ✅ | ✓ | ✓ |
| `entity.setGravity` | ✅ | ✓ | ✓ |
| `entity.setHealth` | ✅ | ✓ | ✓ |
| `entity.setInvulnerable` | ✅ | ✓ | ✓ |
| `entity.setSilent` | ✅ | ✓ | ✓ |
| `entity.setTarget` | ✅ | ✓ | ✓ |
| `entity.setTicksLived` | ✅ | ✓ | ✓ |
| `entity.setVelocity` | ✅ | ✓ | ✓ |
| `entity.snap` | ✅ | ✓ | ✓ |
| `entity.teleport` | ✅ | ✓ | ✓ |

## inventory.*（17/17）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `inventory.addItem` | ✅ | ✓ | ✓ |
| `inventory.clear` | ✅ | ✓ | ✓ |
| `inventory.close` | ✅ | ✓ | ✓ |
| `inventory.closePlayer` | ✅ | ✓ | ✓ |
| `inventory.create` | ✅ | ✓ | ✓ |
| `inventory.destroy` | ✅ | ✓ | ✓ |
| `inventory.fill` | ✅ | ✓ | ✓ |
| `inventory.getContents` | ✅ | ✓ | ✓ |
| `inventory.getItem` | ✅ | ✓ | ✓ |
| `inventory.getSize` | ✅ | ✓ | ✓ |
| `inventory.getType` | ✅ | ✓ | ✓ |
| `inventory.getViewers` | ✅ | ✓ | ✓ |
| `inventory.open` | ✅ | ✓ | ✓ |
| `inventory.removeItem` | ✅ | ✓ | ✓ |
| `inventory.setContents` | ✅ | ✓ | ✓ |
| `inventory.setItem` | ✅ | ✓ | ✓ |
| `inventory.setItems` | ✅ | ✓ | ✓ |

## material.*（3/3）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `material.getMaxDurability` | ✅ | H | ✓ |
| `material.isAir` | ✅ | H | ✓ |
| `material.isSolid` | ✅ | H | ✓ |

## pdc.*（6/6）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `pdc.get` | ✅ | ✓ | ✓ |
| `pdc.getAll` | ✅ | ✓ | ✓ |
| `pdc.has` | ✅ | ✓ | ✓ |
| `pdc.keys` | ✅ | ✓ | ✓ |
| `pdc.remove` | ✅ | ✓ | ✓ |
| `pdc.set` | ✅ | ✓ | ✓ |

## player.*（53/54）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `player.get` | ✅ | ✓ | ✓ |
| `player.getAll` | ✅ | ✓ | ✓ |
| `player.getAllowFlight` | ✅ | ✓ | ✓ |
| `player.getBedLocation` | ✅ | ✓ | ✓ |
| `player.getDisplayName` | ✅ | ✓ | ✓ |
| `player.getExp` | ✅ | ✓ | ✓ |
| `player.getFlySpeed` | ✅ | ✓ | ✓ |
| `player.getFlying` | ✅ | H | — |
| `player.getFood` | ✅ | ✓ | ✓ |
| `player.getGamemode` | ✅ | ✓ | ✓ |
| `player.getHealth` | ✅ | ✓ | ✓ |
| `player.getItemInMainHand` | ✅ | ✓ | ✓ |
| `player.getItemInOffHand` | ✅ | ✓ | ✓ |
| `player.getLevel` | ✅ | ✓ | ✓ |
| `player.getLocation` | ✅ | ✓ | ✓ |
| `player.getPing` | ✅ | ✓ | ✓ |
| `player.getSaturation` | ✅ | ✓ | ✓ |
| `player.getTotalExperience` | ✅ | ✓ | ✓ |
| `player.getWalkSpeed` | ✅ | ✓ | ✓ |
| `player.getWorld` | ✅ | ✓ | ✓ |
| `player.giveExp` | ✅ | ✓ | ✓ |
| `player.hasPermission` | ✅ | ✓ | ✓ |
| `player.isFlying` | ✅ | ✓ | ✓ |
| `player.isOnline` | ✅ | ✓ | ✓ |
| `player.isOp` | ✅ | ✓ | ✓ |
| `player.isSneaking` | ✅ | ✓ | ✓ |
| `player.isSprinting` | ✅ | ✓ | ✓ |
| `player.kick` | ✅ | ✓ | ✓ |
| `player.performCommand` | ✅ | ✓ | ✓ |
| `player.playSound` | ✅ | ✓ | ✓ |
| `player.sendActionBar` | ✅ | ✓ | ✓ |
| `player.sendBlockChange` | ✅ | ✓ | ✓ |
| `player.sendMessage` | ✅ | ✓ | ✓ |
| `player.sendResourcePack` | ✅ | ✓ | ✓ |
| `player.sendTabHeader` | ✅ | ✓ | ✓ |
| `player.sendTitle` | ✅ | ✓ | ✓ |
| `player.setAllowFlight` | ✅ | ✓ | ✓ |
| `player.setBorder` | ✅ | ✓ | — |
| `player.setDisplayName` | ✅ | ✓ | ✓ |
| `player.setExp` | ✅ | ✓ | ✓ |
| `player.setFlySpeed` | ✅ | ✓ | ✓ |
| `player.setFlying` | ✅ | ✓ | ✓ |
| `player.setFood` | ✅ | ✓ | ✓ |
| `player.setGamemode` | ✅ | ✓ | ✓ |
| `player.setHealth` | ✅ | ✓ | ✓ |
| `player.setItemInMainHand` | ✅ | ✓ | ✓ |
| `player.setItemInOffHand` | ✅ | ✓ | ✓ |
| `player.setLevel` | ✅ | ✓ | ✓ |
| `player.setPlayerListName` | ⬜ | ✓ | ✓ |
| `player.setWalkSpeed` | ✅ | ✓ | ✓ |
| `player.snap` | ✅ | ✓ | ✓ |
| `player.stopAllSounds` | ✅ | ✓ | ✓ |
| `player.stopSound` | ✅ | ✓ | ✓ |
| `player.teleport` | ✅ | ✓ | ✓ |

## recipe.*（1/3）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `recipe.add` | ⬜ | ✓ | ✓ |
| `recipe.getForItem` | ✅ | ✓ | ✓ |
| `recipe.remove` | ⬜ | ✓ | ✓ |

## scoreboard.*（24/24）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `scoreboard.createBoard` | ✅ | ✓ | ✓ |
| `scoreboard.createObjective` | ✅ | ✓ | ✓ |
| `scoreboard.createTeam` | ✅ | ✓ | ✓ |
| `scoreboard.deleteBoard` | ✅ | ✓ | ✓ |
| `scoreboard.deleteObjective` | ✅ | ✓ | ✓ |
| `scoreboard.deleteTeam` | ✅ | ✓ | ✓ |
| `scoreboard.getObjectives` | ✅ | ✓ | ✓ |
| `scoreboard.getScore` | ✅ | ✓ | ✓ |
| `scoreboard.getTeam` | ✅ | ✓ | ✓ |
| `scoreboard.getTeams` | ✅ | ✓ | ✓ |
| `scoreboard.resetScore` | ✅ | ✓ | ✓ |
| `scoreboard.setObjectiveDisplay` | ✅ | ✓ | ✓ |
| `scoreboard.setPlayerBoard` | ✅ | ✓ | ✓ |
| `scoreboard.setScore` | ✅ | ✓ | ✓ |
| `scoreboard.setTeamColor` | ✅ | ✓ | ✓ |
| `scoreboard.setTeamDisplayName` | ✅ | ✓ | ✓ |
| `scoreboard.setTeamFriendlyFire` | ✅ | ✓ | ✓ |
| `scoreboard.setTeamOption` | ✅ | ✓ | ✓ |
| `scoreboard.setTeamPrefix` | ✅ | ✓ | ✓ |
| `scoreboard.setTeamSeeInvisible` | ✅ | ✓ | ✓ |
| `scoreboard.setTeamSuffix` | ✅ | ✓ | ✓ |
| `scoreboard.teamAddEntry` | ✅ | ✓ | ✓ |
| `scoreboard.teamGetEntries` | ✅ | ✓ | ✓ |
| `scoreboard.teamRemoveEntry` | ✅ | ✓ | ✓ |

## server.*（9/9）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `server.broadcast` | ✅ | ✓ | ✓ |
| `server.getBlocks` | ✅ | ✓ | ✓ |
| `server.getItems` | ✅ | ✓ | ✓ |
| `server.getMaterials` | ✅ | ✓ | ✓ |
| `server.getMaxPlayers` | ✅ | ✓ | ✓ |
| `server.getMotd` | ✅ | ✓ | ✓ |
| `server.getTps` | ✅ | ✓ | ✓ |
| `server.getVersion` | ✅ | ✓ | ✓ |
| `server.setMotd` | ✅ | ✓ | ✓ |

## world.*（47/47）

| 任务 | 状态 | 规范 | Paper |
| --- | --- | --- | --- |
| `world.createExplosion` | ✅ | ✓ | ✓ |
| `world.dropItem` | ✅ | ✓ | ✓ |
| `world.get` | ✅ | ✓ | ✓ |
| `world.getAll` | ✅ | ✓ | ✓ |
| `world.getBiome` | ✅ | ✓ | ✓ |
| `world.getBlock` | ✅ | ✓ | ✓ |
| `world.getBlockLightLevel` | ✅ | ✓ | ✓ |
| `world.getBorder` | ✅ | ✓ | ✓ |
| `world.getChunkAt` | ✅ | ✓ | ✓ |
| `world.getDifficulty` | ✅ | ✓ | ✓ |
| `world.getEntities` | ✅ | ✓ | ✓ |
| `world.getEnvironment` | ✅ | ✓ | ✓ |
| `world.getGameRule` | ✅ | ✓ | ✓ |
| `world.getGameRules` | ✅ | ✓ | ✓ |
| `world.getHighestBlockY` | ✅ | ✓ | ✓ |
| `world.getNearbyEntities` | ✅ | ✓ | ✓ |
| `world.getPlayers` | ✅ | ✓ | ✓ |
| `world.getSeed` | ✅ | ✓ | ✓ |
| `world.getSkyLightLevel` | ✅ | ✓ | ✓ |
| `world.getSpawnLocation` | ✅ | ✓ | ✓ |
| `world.getStorm` | ✅ | ✓ | ✓ |
| `world.getThundering` | ✅ | ✓ | ✓ |
| `world.getTime` | ✅ | ✓ | ✓ |
| `world.getWorldType` | ✅ | ✓ | ✓ |
| `world.isChunkGenerated` | ✅ | ✓ | ✓ |
| `world.isChunkLoaded` | ✅ | ✓ | ✓ |
| `world.loadChunk` | ✅ | ✓ | ✓ |
| `world.playSound` | ✅ | ✓ | ✓ |
| `world.setBlock` | ✅ | ✓ | ✓ |
| `world.setBorderCenter` | ✅ | ✓ | ✓ |
| `world.setBorderDamage` | ✅ | ✓ | ✓ |
| `world.setBorderMoving` | ✅ | ✓ | ✓ |
| `world.setBorderSize` | ✅ | ✓ | ✓ |
| `world.setBorderWarning` | ✅ | ✓ | ✓ |
| `world.setDifficulty` | ✅ | ✓ | ✓ |
| `world.setGameRule` | ✅ | ✓ | ✓ |
| `world.setSpawnLocation` | ✅ | ✓ | ✓ |
| `world.setStorm` | ✅ | ✓ | ✓ |
| `world.setThundering` | ✅ | ✓ | ✓ |
| `world.setTime` | ✅ | ✓ | ✓ |
| `world.snap` | ✅ | ✓ | ✓ |
| `world.spawnEntity` | ✅ | ✓ | ✓ |
| `world.spawnItem` | ✅ | ✓ | ✓ |
| `world.spawnParticle` | ✅ | ✓ | ✓ |
| `world.strikeLightning` | ✅ | ✓ | ✓ |
| `world.strikeLightningEffect` | ✅ | ✓ | ✓ |
| `world.unloadChunk` | ✅ | ✓ | ✓ |

## 控制帧（11/11）

| 帧 | 状态 |
| --- | --- |
| `command.dispatch` | ✅ |
| `command.register` | ✅ |
| `command.tabComplete` | ✅ |
| `command.unregisterAll` | ✅ |
| `event.complete` | ✅ |
| `event.subscribe` | ✅ |
| `event.unsubscribe` | ✅ |
| `permission.complete` | ✅ |
| `permission.register` | ✅ |
| `permission.subscribeCheck` | ✅ |
| `permission.unsubscribeCheck` | ✅ |

## 事件（35/41）

| 事件键 | 状态 | Paper |
| --- | --- | --- |
| `blockBreak` | ✅ | ✓ |
| `blockExplode` | ⬜ | ✓ |
| `blockFade` | ⬜ | ✓ |
| `blockGrow` | ✅ | ✓ |
| `blockPlace` | ✅ | ✓ |
| `blockSpread` | ⬜ | ✓ |
| `entityDamage` | ✅ | ✓ |
| `entityDeath` | ✅ | ✓ |
| `entityExplode` | ✅ | ✓ |
| `entityRegainHealth` | ✅ | ✓ |
| `entitySpawn` | ✅ | ✓ |
| `entityTarget` | ✅ | ✓ |
| `foodLevelChange` | ✅ | ✓ |
| `inventoryClick` | ✅ | ✓ |
| `inventoryClose` | ✅ | ✓ |
| `inventoryOpen` | ✅ | ✓ |
| `playerAdvancementDone` | ✅ | ✓ |
| `playerBucketEmpty` | ✅ | ✓ |
| `playerBucketFill` | ✅ | ✓ |
| `playerChat` | ✅ | ✓ |
| `playerCommand` | ✅ | ✓ |
| `playerDeath` | ✅ | ✓ |
| `playerDropItem` | ✅ | ✓ |
| `playerExpChange` | ✅ | ✓ |
| `playerGameModeChange` | ✅ | ✓ |
| `playerInteract` | ✅ | ✓ |
| `playerItemConsume` | ✅ | ✓ |
| `playerJoin` | ✅ | ✓ |
| `playerLevelChange` | ✅ | ✓ |
| `playerMove` | ✅ | ✓ |
| `playerPickupItem` | ✅ | ✓ |
| `playerQuit` | ✅ | ✓ |
| `playerResourcePackStatus` | ⬜ | ✓ |
| `playerRespawn` | ✅ | ✓ |
| `playerTeleport` | ✅ | ✓ |
| `playerToggleFlight` | ✅ | ✓ |
| `playerToggleSneak` | ✅ | ✓ |
| `projectileHit` | ✅ | ✓ |
| `projectileLaunch` | ⬜ | ✓ |
| `serverCommand` | ✅ | ✓ |
| `serverPing` | ⬜ | ✓ |

## 已知限制（34 项 · 待统一处理）

> 来自源码里的 `// LIMITATION(26.1): …` 标记——**暂时不能完美实现**的映射现实。改实现时同步删标记。

| 位置 | 限制 |
| --- | --- |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Commands.java:30` | command.register 的 usage 字段未使用（Brigadier 没有 usage 文本；仅存 description）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:63` | playerMove/playerToggleSneak/playerToggleFlight/foodLevelChange 没有独立事件，用 PlayerTickEvent 状态对比（可能漏掉同一 tick 内的往返）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:64` | joinMessage/quitMessage 在 26.1 的 join/quit 事件里不存在，载荷保持空串、不可回写。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:65` | entityDamage 的 cancelled 用"伤害归零"近似（Pre 事件不可取消）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:66` | entityExplode 的 cancelled 用"清空受影响方块"近似（Detonate 不可取消）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:67` | inventoryOpen 的 cancelled 用"立即关闭容器"近似（Open 不可取消）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:68` | playerInteract 的 cancelled 只在 Left/RightClickBlock 等子类生效（基类没有 setCanceled）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:69` | entitySpawn 用 EntityJoinLevelEvent（区块重载/跨维度也会触发，可能重复）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:70` | entityDamage.cause 用 DamageSource.getMsgId()（与 Bukkit 的 DamageCause 枚举命名不同）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:71` | playerDeath.deathMessage 只给 {text}（26.1 的死亡消息是可翻译组件，未展开 key/args）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:72` | blockGrow 用 BlockGrowFeatureEvent（只覆盖 feature 生长，不覆盖所有方块生长）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java:73` | 无上游事件的 7 个键：blockFade/blockSpread/blockExplode/inventoryClick/serverPing/projectileLaunch/playerResourcePackStatus（订阅时告警，需要 mixin）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:73` | world.getWorldType 没有对应物（返回 null）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:74` | 物品 meta 只映射 displayName/lore/damage/unbreakable（不写 enchantments/customModelData）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:75` | player.setLevel 走 giveExperienceLevels 触发事件，再强制写 experienceLevel。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:76` | worldSpawnLocation/playerBedLocation 的 yaw/pitch 固定 0（26.1 的 RespawnData 不携带面向）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:77` | entity.setTarget 的位置目标只在 PathfinderMob 上生效（取决于实体寻路能力）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:78` | entity.damage 的伤害类型由 damager 推导（playerAttack/mobAttack/generic），不暴露完整 DamageCause。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:79` | world.getHighestBlockY 先加载区块（未加载区块的高度图会返回 minY）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:80` | 部分 gamerule 改名（doDaylightCycle→advanceTime、doWeatherCycle→advanceWeather、doTileDrops→blockDrops 等），已用别名兼容；未列出的旧名会返回 null。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:81` | world.getBiome / getChunkAt / isChunkGenerated / loadChunk / unloadChunk / dropItem / 边界 setter / 特效未实现（映射路径见 COVERAGE）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:82` | player.setPlayerListName 未实现（26.1 的 tab list name 没有公开 setter）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:83` | pdc / inventory / scoreboard / bossbar / recipe / advancement 整族未实现（映射路径见 COVERAGE）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:84` | 自定义计分板（scoreboard.createBoard）只存在于内存注册表，重启即失效；不持久化。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:85` | scoreboard.setPlayerBoard 通过下发 objective/score/team/display 包实现（无服务端 per-player 计分板切换）；主计分板为默认状态。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:86` | 队伍颜色在 26.1 用 ChatFormatting、26.2+ 用 Optional<TeamColor>——由各版本目录的 ScoreboardHooks 分叉。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:87` | 世界级 PDC 用 `<gameDir>/yeow/pdc/<world>.json` 落盘（不是 MC 的 SavedData）；玩家/实体/方块实体用 `getPersistentData()` 的 `yeow_pdc` 子标签。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:88` | 方块 PDC 要求该坐标存在方块实体（箱子等）；普通方块明确报错（不静默写入）。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:89` | BossBar 用自建 `ServerBossEvent`（不进 `/bossbar` 命令的持久化列表，重启即失效）；JS GC 回收经 InstanceRegistry 释放。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:90` | 区块快照走 base64(short[] 小端序) 的 JSON 传输——完整区块约 200KB+，二进制传输启用前开销偏大。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:91` | world.getWorldType 无对应物（返回 null）；world.setSpawnLocation 走 RespawnData。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:92` | player.setPlayerListName 未实现——26.1 没有 setter，需写 ServerPlayer 的 tabListDisplayName（mixin/accessor）+ ClientboundPlayerInfoUpdatePacket。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:93` | player.setBorder 在规范中已移除（客户端边界），调用明确抛 UnsupportedOperationException；用 world.setBorderSize。 |
| `versions/_family26/src/main/java/yeow/neoforge/v26/V26McOps.java:94` | recipe.add / recipe.remove 未实现——26.x 的 RecipeManager 由数据包驱动且不可在运行时增删；正确路径是写数据包 JSON + `/reload`（需要平台侧文件/重载钩子）。 |

## 未实现项的映射路径（原则：可以暂不做，但不能做不到）

- **entity.***：`ServerLevel#getEntity(uuid)` / `getEntities()`、`EntityType#spawn`、`Entity#damage/remove/setDeltaMovement/teleportTo`、`Mob#setTarget`、`MobEffectInstance`。
- **inventory.***：`Inventory`/`AbstractContainerMenu`（`player.openMenu`、`containerMenu.getSlot`），ItemStack 序列化复用 `player.*Hand` 的实现。
- **pdc.***：26.1 的 `CustomData`（物品）/ `DataComponents.CUSTOM_DATA`、方块实体 `getPersistentData`、实体 `getPersistentData`。
- **scoreboard.***：`Scoreboard` / `Objective` / `PlayerTeam`（`level.getScoreboard()`）。
- **bossbar.***：`ServerBossEvent`（`player.getServer().getCustomBossEvents()` 或自建 `BossEvent` 广播）。
- **recipe.*** / **advancement.***：`RecipeManager` / `PlayerAdvancements`。
- **world.*** 余下：`spawnEntity`（`EntityType#spawn`）、`spawnItem`（`ItemEntity`）、`dropItem`、`createExplosion`、`getEntities/getNearbyEntities`、区块 API（`ChunkMap`/`ServerChunkCache`）、`getBiome`、光照、`playSound`/`spawnParticle`、`strikeLightning`、边界 setter。
- **player.*** 余下：`playSound`/`stopSound`/`stopAllSounds`（`ClientboundStopSoundPacket`）、`sendTitle`/`sendActionBar`/`sendTabHeader`（对应 `ClientboundSetTitleTextPacket` 等）、`sendBlockChange`、`sendResourcePack`、`setPlayerListName`（26.1 需 `ServerPlayer#setTabListName` 或队列包）、`isOp`（`permissions().hasPermission(...)`）、`setBorder`。
- **事件**：每个事件 = 版本层 `NeoForge.EVENT_BUS` 监听 + 载荷字段 + `modsApplier`；按 `player-events` / `entity-events` / `block-events` / `inventory-events` / `server-events` 逐页对齐。
- **无上游事件的 7 项**（`blockFade`/`blockSpread`/`blockExplode`/`inventoryClick`/`serverPing`/`projectileLaunch`/`playerResourcePackStatus`）：NeoForge 26.1 没有对应事件，需要 mixin（`LevelChunk#setBlockState` 对比、`AbstractContainerMenu#clicked`、`ServerStatusPing`）或在版本层近似；**不做静默降级**——订阅时明确告警（`event type not supported on neoforge yet`）。
