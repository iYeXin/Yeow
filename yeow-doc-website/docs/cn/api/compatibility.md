# 跨平台兼容与三档规范

Yeow 的服务端规范分为 **核心（Core）**、**标准（Standard）**、**扩展（Extension）** 三档（定义见 [三档规范](../specifications/tiers.md)）。本页面向插件开发者，说明这三档对写插件意味着什么、怎么写跨平台插件，以及哪些常见写法会踩坑。

## 一句话原则

- **只用 Core**：插件在任何合格的 Yeow 运行时上都能跑，**不需要能力探测**。推荐作为可移植插件的默认目标。
- **用到 Standard**：主流运行时（Paper / Folia / NeoForge）基本都会实现，但可能有**已声明的近似**；对取消语义、精确字段、平台指标要留降级路径。
- **用到 Extension**：**必须**先用 `supports()` 探测并提供降级路径；没有跨平台承诺。

## 如何判断当前运行时支持什么

```ts
import { getEnv, supports } from 'yeow-api';

const env = getEnv();
env.spec.level;                              // 'none' | 'core' | 'standard' | 'extension'
supports('task:player.setPlayerListName');   // 'full' | 'approx' | 'none'
supports('event:playerMove');                // 'full' | 'approx' | 'none'
supports('text:gradient');                   // 文本能力（MiniMessage 渐变）；另有 format:/value: 两类
supports('format:item-meta-full');           // 格式能力（完整 ItemStack.meta）
supports('value:game-rules');                // 值域能力
```

- `env.spec.level` 是运行时宣示的**最高连续已实现档位**（综合 tasks/events/text/formats/values）；逐项支持度以 `supports()`（即 `env.capabilities`）为准。
- 任务/事件/文本能力/格式/值域都可以查询：任务 id 就是规范里的 `player.get`，事件名就是 `playerJoin`，文本/格式/值域键见 [三档规范](../specifications/tiers.md) 与 `spec-tiers` 元数据。
- **旧运行时**（没有注入 `capabilities`）下 `supports()` 按 **Core-only** 兜底：只有 Core 档条目返回 `full`，其余返回 `none`。因此探测代码不需要判断运行时版本。
- `≈ approx` 表示「已实现但存在已声明限制」（例如某运行时无法真正取消某个事件、或字段是近似值），具体限制见各平台文档与 [能力矩阵](../specifications/capability-matrix.md)。

```ts
if (supports('task:player.setPlayerListName') === 'full') {
  await player.setPlayerListName('<gold>VIP</gold>');
} else {
  await player.setDisplayName('VIP'); // 降级
}
```

## 三档速查（生成物）

下表由构建工具从分档元数据生成，逐项见 [核心规范清单](../specifications/core.md) 与 [能力矩阵](../specifications/capability-matrix.md)。

<!-- spec-tier-overview:start -->
| 模块 | 核心 | 标准 | 扩展 |
| --- | --- | --- | --- |
| `server` | 4 | 4 | 1 |
| `player` | 32 | 19 | 3 |
| `world` | 24 | 22 | 1 |
| `entity` | 16 | 23 | 0 |
| `inventory` | 11 | 6 | 0 |
| `pdc` | 6 | 0 | 0 |
| `command` | 4 | 0 | 0 |
| `event` | 3 | 0 | 0 |
| `permission` | 4 | 0 | 0 |
| `block` | 1 | 0 | 0 |
| `material` | 3 | 0 | 0 |
| `scoreboard` | 0 | 24 | 0 |
| `bossbar` | 0 | 12 | 0 |
| `advancement` | 0 | 5 | 0 |
| `recipe` | 0 | 1 | 2 |
| `chunk` | 0 | 0 | 2 |
| 事件（事件名） | 21 | 13 | 7 |

（各单元格为条目数；逐项清单见 [核心规范清单](../specifications/core.md) 与 [能力矩阵](../specifications/capability-matrix.md)。）
<!-- spec-tier-overview:end -->

## 写 Core-only 插件

- 只调用 Core 档任务/事件（见 [核心规范清单](../specifications/core.md)）。
- 核心值域用**注册键 / 规范串 / 规范枚举**，不要用平台专有枚举名：
  - 方块/物品/实体/生物群系/音效/粒子/附魔/药水效果/属性/伤害类型 → `minecraft:xxx` 注册键（如 `minecraft:block.note_block.pling`，不是 Paper 的 `Sound` 枚举名）。
  - 游戏模式 `survival|creative|adventure|spectator`、难度 `peaceful|easy|normal|hard`、环境 `NORMAL|NETHER|THE_END|CUSTOM`、文本颜色名/十六进制。
  - 事件原因：`entityDamage.cause` 用 R1 伤害类型键（如 `minecraft:player_attack`），**不要**用 `ENTITY_ATTACK` 这类旧枚举。
- 文本用 MiniMessage 的**核心子集**：命名颜色、`<#rrggbb>`、粗体/斜体/下划线/删除线/混淆/重置、`<newline>`、反斜杠转义、标签嵌套。
  - 不支持的效果（例如渐变）可以退化为普通样式，但**受支持的标签不会把原始 `<...>` 标签显示给玩家**；未识别的自定义标签可能按字面输出，插件不应依赖其被消费。
  - `Message` 对象至少保证 `{ text }` 纯文本兜底；`{ key, args }` 的本地化展开属于 Standard。
- 核心事件的核心合同包括：载荷里的核心字段、文档标注的可回写字段、以及可取消事件的取消语义；标注为「标准字段」的字段（如 `joinMessage`、`playerDeath.deathMessage` 的回写、`playerRespawn.respawnLocation` 的回写）不要当成 Core 保证。
- 不要依赖 `playerChat.format`（已废弃：不在载荷中，写入被忽略）。

## 不要依赖的平台/版本细节

| 不要依赖 | 应该怎么做 |
| --- | --- |
| Paper/Bukkit 枚举名（`Sound`、`Material`、`ChatColor`、`ClickType`、`DisplaySlot`、`DamageCause` 等） | 用注册键或核心/标准规范枚举；输入宽松兼容不等于输出规范 |
| 固定写法的游戏规则名（`doDaylightCycle` 等） | 游戏规则是 **Standard**、版本相关（26.x 改名如 `advanceTime`）；用 `world.getGameRules()` 动态读取，入参兼容历史别名 |
| `Message.key` 的本地化 | Core 只保证 `text` 兜底；`key/args` 需要标准档支持（`supports()` 无法逐字段判断，平台文档为准） |
| 输出里不规范的字符串 | 核心值域出参严格规范（R1/R2/R4/R5），不要对大小写/命名空间做假设 |
| 只读事件里的写字段 | 只有文档标注可回写的字段（及 `cancelled`）才保证生效；标注「标准字段」的除外 |

## 扩展能力（使用前必须探测）

以下能力属于 **Extension** 档，跨平台可用性参差，使用前务必 `supports()` 并在缺失时降级：

- 任务：`server.getTps`、`player.setPlayerListName`、`player.setBorder`、`world.getWorldType`、`chunk.getSnapshot` / `chunk.getTopSnapshot`、`recipe.add` / `recipe.remove`、`player.getFlying`（`player.isFlying` 的兼容别名）。
- 事件：`blockFade`、`blockSpread`、`blockExplode`、`serverPing`、`projectileLaunch`、`playerResourcePackStatus`、`inventoryClick`（部分平台仅对自定义菜单生效）。
- 协议/服务：`service.registerNative`（原生子进程）与区块快照格式。

## 标准档里的已知近似（参考运行时）

这些条目语义清晰且高频，但不同平台只能近似或能力不同；具体以 [能力矩阵](../specifications/capability-matrix.md) 与各平台文档为准：

- 事件取消：`entityExplode`（无法真正阻止爆炸时改用清空方块）、`inventoryOpen`（改为立即关闭）、`playerInteract`（仅部分交互类型可取消）。
- 事件产生方式：`playerMove` / `playerToggleSneak` / `playerToggleFlight` / `foodLevelChange` 在无独立事件的平台用 tick 状态对比（同 tick 往返可能漏）；`entitySpawn` 可能因区块重载重复触发；`blockGrow` 可能只覆盖特征生长。
- 计分板/BossBar/进度/配方：主流运行时大多可用，但 Folia 不能创建全局记分板目标/队伍；`recipe.add/remove` 在数据包驱动的平台需要额外路径（属 Extension）。
- 传送/床点/出生点的 `yaw`/`pitch`：原版数据不保存朝向，固定为 0。

## 常见问题

**Q：同一个插件想同时支持 Paper、Folia、NeoForge，怎么做？**
A：把功能限制在 Core 档即可。需要平台特性时用 `supports('task:...')` / `supports('event:...')` 探测并降级。

**Q：`supports()` 返回 `approx` 还能用吗？**
A：能用，但要按平台文档接受其近似语义（例如取消是「伤害归零」还是真取消）；对业务正确性敏感的逻辑请把它当可能不完全生效。

**Q：`getEnv().spec.level` 是 `standard`，我能假设所有 Standard 都可用吗？**
A：`level` 是「最高连续已实现档位」，但逐项仍可能有 `approx`；以 `capabilities` / `supports()` 为准，并为近似留余地。

**Q：运行时返回 `Not implemented: <type>`（`code: not-implemented`）是什么意思？**
A：该任务类型在运行时未实现（Extension 未做，或这是未知任务）。插件应通过错误对象的 `code` 判断，不要解析平台文案。

**Q：`playerChat` 还能改消息/取消吗？**
A：**能**（Core 合同）：`e.message = …` 与 `e.cancelled = true` 在 Paper/Folia（`AsyncChatEvent`）与 NeoForge（`ServerChatEvent`）上均生效。`format` 字段已废弃。

**Q：文本颜色/样式能随意用完整 MiniMessage 吗？**
A：核心保证的是子集；完整 MiniMessage（渐变、点击、悬浮、字体等）属于 Standard，实时数据标签属于 Extension。禁用效果会降级，不会把原始标签露给玩家。

## 延伸阅读

- [三档规范](../specifications/tiers.md) — 档位定义与硬规则
- [核心规范清单](../specifications/core.md) — Core 档全量条目
- [值域附录](../specifications/values.md) — 值域三档与格式规则
- [能力矩阵](../specifications/capability-matrix.md) — 参考运行时逐项实现情况
