# Entity 事件

<!-- spec-tiers:start -->
> **档位速查**：核心 — `entityDamage`、`entityDeath`、`entityRegainHealth`、`entityTarget`；标准 — `entitySpawn`、`entityExplode`、`projectileHit`；扩展 — `projectileLaunch`
<!-- spec-tiers:end -->

> **字段级档位**：标注「标准字段」的字段不属于该事件的核心合同（核心运行时可以只读、返回空串或近似值）；未标注字段属于该事件的档位合同。

## `entityDamage`

| 字段 | 类型 | 说明 |
|------|------|------|
| `entity` | string (UUID) | 受伤的实体 |
| `damage` | number | 伤害值（**可回写**：`mods.damage` 覆盖伤害值；Bukkit 语义的 raw damage） |
| `cause` | string | 伤害类型（**标准字段**；R1 注册键，如 `minecraft:player_attack`、`minecraft:fall`；无法判定时 `minecraft:generic`） |
| `entityType` | string | 实体类型（minecraft 注册键，如 `minecraft:zombie`） |

> **核心合同**：`entity`、`damage`（可回写）与取消（`cancelled`，取消后本次伤害不结算）；`cause` 为标准字段。

## `entityDeath`

| 字段 | 类型 | 说明 |
|------|------|------|
| `entity` | string (UUID) | 死亡的实体 |
| `entityType` | string | 实体类型（minecraft 注册键，如 `minecraft:zombie`） |
| `entityName` | string | 实体名称 |

## `entitySpawn`

| 字段 | 类型 | 说明 |
|------|------|------|
| `entity` | string (UUID) | 生成的实体 |
| `entityType` | string | 实体类型（minecraft 注册键，如 `minecraft:zombie`） |
| `x` | number | X 坐标 |
| `y` | number | Y 坐标 |
| `z` | number | Z 坐标 |
| `world` | string | 世界名 |

## `entityExplode`

| 字段 | 类型 | 说明 |
|------|------|------|
| `entity` | string (UUID) | 爆炸的实体 |
| `entityType` | string | 实体类型（minecraft 注册键，如 `minecraft:zombie`） |
| `x` | number | X 坐标 |
| `y` | number | Y 坐标 |
| `z` | number | Z 坐标 |
| `blockCount` | number | 预计摧毁方块数 |

## `entityRegainHealth`

| 字段 | 类型 | 说明 |
|------|------|------|
| `entity` | string (UUID) | 回血的实体 |
| `amount` | number | 回血量（**可回写**：`mods.amount` 覆盖回血量） |
| `reason` | string | 回血原因（**标准字段**；`SATIATED`、`REGEN`、`EATING` 等规范化枚举；平台可能返回 `CUSTOM` 等近似值） |

## `entityTarget`

| 字段 | 类型 | 说明 |
|------|------|------|
| `entity` | string (UUID) | 切换目标的实体 |
| `target` | string \| null | 目标实体 UUID（**可回写**：`mods.target` 为目标 UUID 或 `null`（清除目标）；`null` 表示取消目标） |

---

## Projectile 事件

### `projectileLaunch`

| 字段 | 类型 | 说明 |
|------|------|------|
| `entity` | string (UUID) | 弹射物实体 |
| `projectileType` | string | 弹射物类型（minecraft 注册键，如 `minecraft:arrow`、`minecraft:snowball`） |
| `shooter` | string \| undefined | 发射者 UUID（仅生物发射时存在） |

### `projectileHit`

| 字段 | 类型 | 说明 |
|------|------|------|
| `entity` | string (UUID) | 弹射物实体 |
| `projectileType` | string | 弹射物类型（minecraft 注册键） |
| `hitEntity` | string \| null | 命中的实体 UUID |
| `hitBlock` | object \| null | `{ "x": <int>, "y": <int>, "z": <int>, "type": "<key>" }` |
