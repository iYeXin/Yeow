---
title: V1 前规划
---

# V1 前规划（v1-pre）

> **本页只写规划，不构成实现承诺，也不要求任何运行时实现。**
> V1 之前，基础层（任务/事件协议、载荷形状、取消语义、平台能力模型）仍可能发生破坏性变化；
> 此时往规范里增加更多任务/事件，只会带来无意义的复杂度与迁移成本。
> 因此本目录**不新增规范条目**，只记录「V1 冻结后再评估」的候选池与判断依据。

## 定位与原则

- **v1-pre 是候选池**：所有条目都可能在 V1 前被修改、合并或丢弃，插件**不应**依赖其中任何内容。
- **先修基础，再扩面**：只有「跨平台可实现 + 取消语义可表达 + 载荷可中立化」同时成立，才考虑进入规范。
- **不做的三件事**：不新增 `task` / `event` 条目；不改既有请求/响应/事件签名；不把平台专属枚举（Bukkit `Material` / `ChatColor` / `Sound` 等）引入核心值域。
- **进入规范的门槛**（V1 后）：规范条目 + **≥2 个平台实现** + e2e 断言 + 能力矩阵标注，缺一不可。

## 事件规划

### 1. 取消语义：先统一「取消」的含义

现状问题：`cancelled` 同时被用来表达「阻止动作」（`blockBreak`）、「改写结果」（`playerRespawn`）与「事后回滚」（`entityDeath`），而不同平台的取消能力并不一致。V1 规范修订建议按下表分层：

| 处理 | 事件 |
| --- | --- |
| **保留取消**（pre-action，阻止动作） | `blockBreak` / `blockPlace`、`playerInteract`（含未来的实体交互）、`inventoryClick`、`playerDropItem`、`playerPickupItem`、`playerTeleport`、`playerCommand`、`playerChat`、`playerItemConsume`（改到 `UseItem.Start`）、`entityDamage`（`LivingIncomingDamageEvent`）、`entityTarget`、`entityRegainHealth`、`entitySpawn`、`projectileHit`、`projectileLaunch`、`entityTame` / `entityBreed` / `entityMount`、`entityShootBow`、`blockDrops`、`blockFertilize`、`piston` |
| **去掉取消**（post-action / 信息性） | `playerJoin`、`playerQuit`、`inventoryClose`、`playerAdvancementDone`、`serverPing`、`playerResourcePackStatus` |
| **改为「可写字段」**（不用 cancelled 表达改结果） | `playerRespawn`（`respawnLocation`）、`playerDeath` / `entityDeath`（`drops` / `xp`）、`serverPing`（`motd` / 人数）、`playerChat`（`message`） |
| **只读**（无可靠取消能力） | `playerToggleSneak`、`playerToggleFlight`、`foodLevelChange`、`playerMove`（或显式 opt-in + 限流） |

### 2. 载荷中立化

- `cause` / `deathType` / `damageType` 统一为**命名空间 key**（如 `minecraft:player_attack`），不再混用枚举名与 `msgId`。
- `joinMessage` / `quitMessage` 移出核心事件（平台可写性不一致）；确有需要时改为 `messages` 扩展。
- `deathMessage` 统一为 Message 对象（`{key, args, text}`），不再只给 `text`。
- `inventoryType` 统一为「容器类型枚举」（`CHEST` / `FURNACE` / …），不再混用平台注册表 key。
- `playerTeleport.cause` 必须是真实来源（`PLUGIN` / `COMMAND` / `PORTAL` …），不能恒为 `PLUGIN`。
- 实体相关事件补充 `damager` / `sourceEntity`（伤害归因）。
- `entitySpawn` 明确「一次生成一次事件」，避免区块加载/跨维度重复触发。

### 3. 候补事件（V1 后评估，按价值排序）

| 优先级 | 事件 |
| --- | --- |
| **P0** | `playerInteractEntity`、`blockDrops`、`entityPickupItem`、`playerItemHeld`、`playerItemBreak`、`playerSwapHandItems`、`entityShootBow`、`blockFertilize` |
| **P1** | `playerBedEnter` / `playerBedLeave`、`entityTame`、`entityBreed`、`entityMount` / `entityDismount`、`entityTeleport`、`entityChangeBlock`、`blockPistonExtend` / `blockPistonRetract`、`playerCraftItem` / `playerSmeltItem`、`playerEnchant`、`playerTrade`、`entityTransform`、`playerChangedWorld`、`worldLoad` / `worldUnload` / `worldSave`、`timeSkip`、`gameRuleChange`、`difficultyChange`、`statAward`、`playerRespawnPosition` |
| **P2** | 其余（`playerHarvestCheck`、`playerBreakSpeed`、`livingFall`、`livingKnockback`、`livingBreathe`、`livingShieldBlock`、`livingUseTotem`、`mobEffectAdded` / `Removed`、`equipmentChange`、`explosionPrime`、`entityStruckByLightning`、`entityMobGriefing`、`chunkLoad` / `chunkUnload` …） |

### 4. 无上游事件的处理策略

| 事件 | 策略 | 说明 |
| --- | --- | --- |
| `projectileLaunch` | **mixin** | 跨平台实用（禁箭/改速度/射箭玩法），V1 后必须做 |
| `inventoryClick`（原版容器） | **mixin** | 跨平台实用（菜单/防刷），V1 后必须做；自定义 GUI 已可用 |
| `blockExplode` | **合成** | 无实体源的 `ExplosionEvent.Detonate` 可合成，无需 mixin |
| `serverPing` | mixin 或平台扩展 | 平台专属性强，价值中等 |
| `playerResourcePackStatus` | 平台扩展 | 低频 |
| `blockFade` / `blockSpread` | mixin 或 Paper 扩展 | 低频，Paper 绑定较重 |

### 5. 能力元数据（2026-12 已部分落地；剩余项留待 V1 后）

已落地（见 [三档规范](../tiers.md)）：
- 三档规范定义（核心/标准/扩展）、分档元数据 `spec-tiers.json` 与能力矩阵生成（[capability-matrix.md](../capability-matrix.md)，纳入 `consistency` 校验）；
- 运行时能力声明：`getEnv().spec.level`、`getEnv().capabilities.tasks/events`（`full` / `approx` / `none`）、`supports('task:<type>')` / `supports('event:<key>')`；
- 错误语义：错误对象 `code`（`not-implemented` / `platform-unsupported` / `permission-denied` / `invalid-argument` / `error`），未实现统一 `Not implemented: <type>`；
- 核心一致性套件 `node tests/run.mjs core`（只跑 Core 档，新平台接入验收面）。

仍属规划（V1 后）：事件级 `EventSpec`（`cancellable` / `cancelSemantics` / `frequency` 等字段，当前用「三档 + 平台近似覆盖表 + 平台限制文档」表达）、跨平台逐字段一致性 e2e、`mixin` 支持态的机器可读声明：

```ts
type Support = 'full' | 'approx' | 'mixin' | 'none';

interface EventSpec {
  key: string;
  platforms: Record<'paper' | 'folia' | 'neoforge', Support>;
  cancellable: 'always' | 'platform' | 'never';
  cancelSemantics?: 'prevent' | 'rollback' | 'suppress-result' | 'none';
  frequency: 'low' | 'high';
}
```

- 由 `coverage` 类工具从「规范 × 平台 × 实现」生成，而不是手写；
- `cancellable: 'platform'` 表示不同平台能力不同，插件必须用 `cancelSemantics` 判断实际效果。

## 任务规划

### 1. 值域去 Bukkit 化

- `Material` → 物品/方块注册表 key（保留枚举别名做兼容）；
- `ChatColor` / `Sound` / `InventoryType` / `DisplaySlot` / `ItemFlag` → 统一 key 或平台中立枚举；
- `ItemStack.meta` 补齐 `enchantments` / `customModelData` / `potionEffects` / `attributeModifiers`（当前实现只覆盖 4 项）。

### 2. 候选任务（V1 后评估）

| 优先级 | 任务 |
| --- | --- |
| **P0** | `block.getDrops`、`entity.getAttributes` / `setAttribute`、`player.getAttackCooldown` |
| **P1** | `player.getClientBrand` / `getLocale`、`server.getMotd`、`entity.getPose`、`world.getWeather`（若未覆盖） |
| **P2** | 其余平台能力（区块相关高级操作等） |

### 3. 能力不可移植项（统一声明，不假装支持）

`recipe.add` / `recipe.remove`（应定义「数据包 + reload」的异步语义）、`player.setPlayerListName`（accessor / mixin）、`player.setBorder`（已移除）、`world.getWorldType`（无对应）、自定义计分板持久化、per-player board（包实现）、世界级 PDC（JSON 落盘）。

## 规范机制（部分已落地）

- **能力矩阵**：`platforms` × `cancellable` × `support`，从实现生成并随覆盖文档校验——**已落地**（三档 + 平台近似覆盖表，纳入 `consistency`）；
- **错误语义**：区分 `not-implemented` 与 `approximated`，插件可据此决定降级策略——**已落地**（错误对象 `code`；近似项在能力表逐项声明，不在每次调用返回错误）；
- **跨平台一致性 e2e**：同一事件在多个平台断言同一组字段（现有 e2e 具备能力，缺的是字段清单）——**核心套件已落地**（`node tests/run.mjs core`），逐字段跨平台矩阵仍待补。

## 明确不做（V1 前）

- 不新增任何 `task` / `event` 条目；
- 不改任何现有请求 / 响应 / 事件字段签名；
- 不为平台专属事件写 mixin；
- 不把本页候选清单当作兼容承诺。

## V1 门槛（建议）

1. 任务/事件协议冻结（含取消语义与载荷字段）；
2. 能力矩阵生成并纳入 CI 校验（与规范漂移检查同一条流水线）；
3. 事件取消语义在三平台一致，或显式声明平台差异；
4. 跨平台载荷一致性 e2e 覆盖 P0 事件。
