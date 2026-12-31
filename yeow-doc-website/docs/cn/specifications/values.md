# 值域附录：枚举与集合规则（三档）

> 范围：task 任务与事件载荷中的枚举/集合值。档位定义见 [三档规范](tiers.md)。
>
> 本附录按 **核心（Core）/ 标准（Standard）/ 扩展（Extension）** 分档维护：核心值域在所有 Yeow 运行时都必须实现；标准值域应当尽可能实现（允许已声明的近似）；扩展值域可选实现。
>
> **核心值域铁律**：不出现平台专有枚举名（如 Paper 的 `Sound` / `ChatColor` / `ClickType` 枚举名）；注册键一律 R1；输入宽松、输出严格。

---

## 一、格式规则

| 规则 | 规范格式 | 档位 | 适用值域 |
| --- | --- | --- | --- |
| **R1 注册键** | `namespace:path` 小写（如 `minecraft:zombie`） | 核心 | 方块/物品/材料、实体类型、生物群系、音效、粒子、附魔、药水效果、属性、伤害类型、进度键、配方键 |
| **R2 小写规范串** | 小写（如 `survival`） | 核心 | 游戏模式、难度 |
| **R3 原版命名（版本相关，规范化 camelCase）** | 输出当前版本规则标识的**规范化 camelCase**（如 `keepInventory`、`advanceTime`）；入参宽松（大小写/下划线不敏感，兼容历史别名） | 标准 | 游戏规则 |
| **R4 翻译键** | 原版翻译键，小写点分（如 `death.attack.lava`） | 核心 | `Message.key` |
| **R5 保留枚举** | 大写下划线（如 `CHEST`） | 核心 / 标准 / 扩展 | 见各档「固定枚举」清单 |

**方向规则（核心）**：入参应当允许多种格式（1. 省略 `minecraft` 命名空间；2. 不区分大小写），出参应当严格遵循上表规则。

**运行时动态枚举**：`server.getBlocks` / `server.getItems` / `server.getMaterials`（方块/物品/材料，标准档）、`world.getGameRules`（游戏规则，标准档）、`world.getBiome(x, y, z)`（单点生物群系，核心档）。动态枚举的值随 Minecraft 版本变化，**不在规范中穷举**，以运行时所在版本的注册表为准。

**R3 补充（标准档）**：游戏规则是版本相关值域。输入必须兼容常见历史别名（例如 `doDaylightCycle` 兼容 `advanceTime`、`doWeatherCycle` 兼容 `advanceWeather`）；输出为当前运行版本的规范规则标识。插件不应把某个版本的规则名当作跨版本常量。

---

## 二、值域总表

| 值域 | 规范格式 | 档位 | 出参 |
| --- | --- | --- | --- |
| 方块 / 物品 / 材料（`type`、`blockType`、`item.type`） | R1 键 | 核心 | R1 键 |
| 实体类型（`entity.getType`、`spawnEntity.type`、事件 `entityType`/`projectileType`） | R1 键 | 核心 | R1 键 |
| 生物群系（`world.getBiome`） | R1 键 | 核心 | R1 键 |
| 伤害类型（`playerDeath.deathType`） | R1 键 | 核心 | R1 键 |
| 游戏模式 / 难度 | R2 小写 | 核心 | R2 小写 |
| 环境（`world.getEnvironment`） | R5 大写 | 核心 | R5 大写 |
| 物品栏类型（`inventory.getType`、事件 `inventoryType`） | R5 大写（规范化容器种类） | 核心 | R5 大写 |
| 文本颜色（Message / MiniMessage / legacy 文本） | 16 色名（小写）+ `#RRGGBB` | 核心 | —（仅文本解析） |
| `Message.key` | R4 翻译键 | 核心 | —（仅入参） |
| 方块状态（`world.getBlock` 的 `state`） | 键小写、值保留类型（数字/布尔/字符串） | 核心 | 严格小写、值保留类型 |
| 音效（`sound`） | R1 键 | 标准 | —（仅入参） |
| 粒子（`spawnParticle.particle`） | R1 键 | 标准 | —（仅入参） |
| 附魔（`meta.enchantments` 键） | R1 键 | 标准 | R1 键 |
| 药水效果（`type`） | R1 键（如 `minecraft:speed`） | 标准 | R1 键 |
| 属性（`meta.attributeModifiers[].attribute`） | R1 键（如 `minecraft:attack_damage`） | 标准 | R1 键 |
| 进度键（`advancement.*` 的 `key`） | R1 键 | 标准 | —（仅入参） |
| 配方键（`recipe.*` 的 `key`） | R1 键 | 标准 | R1 键 |
| 游戏规则 | R3 规范化 camelCase（版本相关） | 标准 | R3 规范化 camelCase |
| 玩家交互动作（`playerInteract.action`） | R5 大写 | 标准 | R5 大写 |
| 计分板展示槽（`scoreboard.setObjectiveDisplay`） | R5 大写 | 标准 | R5 大写 |
| 队伍颜色（`scoreboard.setTeamColor`） | R5 大写 | 标准 | R5 大写 |
| 队伍选项（`scoreboard.setTeamOption`） | R5 大写 | 标准 | R5 大写 |
| BossBar `color` / `style` / `flag` | R5 大写 | 标准 | R5 大写 |
| `ItemStack.meta.itemFlags` | R5 大写 | 标准 | R5 大写 |
| `entityDamage.cause`（伤害类型） | R1 键（如 `minecraft:fall`） | 标准 | R1 键 |
| `playerTeleport.cause` / `entityRegainHealth.reason` | R5 大写（规范化原因枚举） | 标准 | R5 大写 |
| 世界类型（`world.getWorldType`） | R5 大写 | 扩展 | R5 大写（不支持时为 `null`） |
| 资源包状态（`playerResourcePackStatus.status`） | R5 大写 | 扩展 | R5 大写 |
| 点击动作（`inventoryClick.action`） | R5 大写 | 扩展 | R5 大写 |

> 平台专有枚举名（Paper `Sound` 枚举、`Material` 枚举名、`ChatColor` 等）**不属于规范值域**；运行时可以把它们作为兼容输入（方向规则允许宽松），但规范输出必须是上表格式。

---

## 三、核心固定枚举（Core）

核心固定枚举由本规范维护，**所有 Yeow 运行时都必须完整实现**：

### 游戏模式（`player.getGamemode` / `setGamemode`）

`survival` / `creative` / `adventure` / `spectator`

### 难度（`world.getDifficulty` / `setDifficulty`）

`peaceful` / `easy` / `normal` / `hard`

### 环境（`world.getEnvironment`）

`NORMAL` / `NETHER` / `THE_END` / `CUSTOM`

### 物品栏类型（`inventory.getType`、事件 `inventoryType`）

`CHEST` / `DISPENSER` / `DROPPER` / `FURNACE` / `WORKBENCH` / `CRAFTING` / `ENCHANTING` / `BREWING` / `PLAYER` / `CREATIVE` / `MERCHANT` / `ENDER_CHEST` / `ANVIL` / `SMITHING` / `BEACON` / `HOPPER` / `SHULKER_BOX` / `BARREL` / `BLAST_FURNACE` / `LECTERN` / `SMOKER` / `LOOM` / `CARTOGRAPHY` / `GRINDSTONE` / `STONECUTTER` / `COMPOSTER` / `CHISELED_BOOKSHELF` / `JUKEBOX` / `DECORATED_POT` / `CRAFTER` / `SMITHING_NEW`

> 自定义 Inventory 为 `CUSTOM`；玩家物品栏为 `PLAYER`。这些名称是**规范化容器种类**，不是 Paper `InventoryType` 枚举的字面依赖；`PLAYER` / `CUSTOM` 为 Yeow 保留。

### 文本颜色（Message / MiniMessage / legacy）

`black` `dark_blue` `dark_green` `dark_aqua` `dark_red` `dark_purple` `gold` `gray` `dark_gray` `blue` `green` `aqua` `red` `light_purple` `yellow` `white`

- 另支持 `#RRGGBB` 十六进制颜色（MiniMessage 写法，如 `<#ff8800>` 或 `<color:#ff8800>`）。
- 文本**格式标签**（粗体/斜体/下划线/删除线/混淆/重置）属于核心 MiniMessage 子集；核心档允许样式效果降级，但**受支持的标签不得把原始标签代码显示给玩家**。未识别/不支持的标签按平台 MiniMessage 解析器处理（可能按字面输出），插件不应依赖未支持标签被消费。

---

## 四、标准值域（Standard）

标准值域适用于主流运行时；允许已声明的近似或实现顺序差异。

### 游戏规则（`world.getGameRules` / `getGameRule` / `setGameRule`）

- R3 原版命名，**版本相关**：输出统一为当前版本规则名的**规范化 camelCase**（如 `keepInventory`、`advanceTime`；即使底层注册名是 `advance_time` 也按 camelCase 输出）。
- 入参必须兼容常见历史别名（输入宽松）；出参为当前版本的规范规则标识。
- 动态枚举：`world.getGameRules`。
- 规则值统一以字符串表示（如 `"true"` / `"false"` / `"3"`）。

### 玩家交互动作（`playerInteract.action`）

`LEFT_CLICK_BLOCK` / `RIGHT_CLICK_BLOCK` / `LEFT_CLICK_AIR` / `RIGHT_CLICK_AIR` / `PHYSICAL`

### 队伍颜色（`scoreboard.setTeamColor`）

`BLACK` `DARK_BLUE` `DARK_GREEN` `DARK_AQUA` `DARK_RED` `DARK_PURPLE` `GOLD` `GRAY` `DARK_GRAY` `BLUE` `GREEN` `AQUA` `RED` `LIGHT_PURPLE` `YELLOW` `WHITE`

> 颜色名与核心文本颜色一致，此处按 R5 使用大写。

### 计分板展示槽（`scoreboard.setObjectiveDisplay`）

`BELOW_NAME` / `PLAYER_LIST` / `SIDEBAR` / `SIDEBAR_TEAM_BLACK` / `SIDEBAR_TEAM_DARK_BLUE` / `SIDEBAR_TEAM_DARK_GREEN` / `SIDEBAR_TEAM_DARK_AQUA` / `SIDEBAR_TEAM_DARK_RED` / `SIDEBAR_TEAM_DARK_PURPLE` / `SIDEBAR_TEAM_GOLD` / `SIDEBAR_TEAM_GRAY` / `SIDEBAR_TEAM_DARK_GRAY` / `SIDEBAR_TEAM_BLUE` / `SIDEBAR_TEAM_GREEN` / `SIDEBAR_TEAM_AQUA` / `SIDEBAR_TEAM_RED` / `SIDEBAR_TEAM_LIGHT_PURPLE` / `SIDEBAR_TEAM_YELLOW` / `SIDEBAR_TEAM_WHITE`（`null` 清除显示）

### 队伍选项（`scoreboard.setTeamOption`）

| 字段 | 值 |
| --- | --- |
| `option` | `NAME_TAG_VISIBILITY` / `DEATH_MESSAGE_VISIBILITY` / `COLLISION_RULE` |
| `value` | `ALWAYS` / `NEVER` / `FOR_OTHER_TEAMS` / `FOR_OWN_TEAM` |

### BossBar（`bossbar.*`）

| 字段 | 值 |
| --- | --- |
| `color` | `PINK` / `BLUE` / `RED` / `GREEN` / `YELLOW` / `PURPLE` / `WHITE`（默认 `PURPLE`） |
| `style` | `SOLID` / `SEGMENTED_6` / `SEGMENTED_10` / `SEGMENTED_12` / `SEGMENTED_20`（默认 `SOLID`） |
| `flag` | `DARKEN_SKY` / `PLAY_BOSS_MUSIC` / `CREATE_FOG` |

### ItemFlag（`ItemStack.meta.itemFlags`）

`HIDE_ENCHANTS` / `HIDE_ATTRIBUTES` / `HIDE_UNBREAKABLE` / `HIDE_DESTROYS` / `HIDE_PLACED_ON` / `HIDE_ADDITIONAL_TOOLTIP` / `HIDE_DYE` / `HIDE_ARMOR_TRIM` / `HIDE_STORED_ENCHANTS` / `HIDE_ITEM_SPECIFICS`

### 伤害类型（`entityDamage.cause`）

- R1 伤害类型键（如 `minecraft:fall`、`minecraft:player_attack`）；无法判定时使用 `minecraft:generic`。
- 旧版 R5 大写枚举名（如 `FALL`）**仅可作为兼容输入**，规范不再维护其完整清单。

### 传送原因 / 回血原因（`playerTeleport.cause` / `entityRegainHealth.reason`）

- R5 大写规范化枚举：
  - `playerTeleport.cause`：`PLUGIN` / `COMMAND` / `NETHER_PORTAL` / `END_PORTAL` / `ENDER_PEARL` / `CHORUS_FRUIT` / `UNKNOWN`
  - `entityRegainHealth.reason`：`MAGIC` / `REGEN` / `SATIATED` / `EATING` / `ENDER_PEARL` / `WITHER`
- 平台可以返回额外的近似值（如 `CUSTOM`）；插件应对未知值做容错。

---

## 五、扩展值域（Extension）

扩展值域由运行时按平台能力可选实现；插件使用前须经能力探测。

### 世界类型（`world.getWorldType`）

`NORMAL` / `FLAT` / `LARGE_BIOMES` / `AMPLIFIED`（平台不支持时返回 `null`）

### 资源包状态（`playerResourcePackStatus.status`）

`SUCCESSFULLY_LOADED` / `DECLINED` / `FAILED_DOWNLOAD` / `ACCEPTED` / `DOWNLOADED` / `INVALID_URL` / `FAILED_RELOAD` / `DISCARDED`

### 点击动作（`inventoryClick.action`）

`LEFT` / `SHIFT_LEFT` / `RIGHT` / `SHIFT_RIGHT` / `WINDOW_BORDER_LEFT` / `WINDOW_BORDER_RIGHT` / `MIDDLE` / `NUMBER_KEY` / `DOUBLE_CLICK` / `DROP` / `CONTROL_DROP` / `CREATIVE` / `SWAP_OFFHAND` / `UNKNOWN`

---

## 六、版本变迁域（规则 + 引用）

以下值域随 Minecraft 版本变化：Yeow 规范不穷举其具体值，要求运行时实现对应格式规则，并在当前版本提供正确的动态值。

### 方块 / 物品 / 材料（核心）

R1 键，小写（如 `minecraft:stone`、`minecraft:diamond_pickaxe`）；方块状态为键值对象（`state`，值保留类型，见下）。动态枚举：`server.getBlocks` / `server.getItems` / `server.getMaterials`（标准档接口）。[Minecraft Wiki – 方块](https://minecraft.wiki/w/Java_Edition_data_values#Blocks) · [物品](https://minecraft.wiki/w/Java_Edition_data_values#Items)

### 方块状态（核心）

**实现应当确保常见键名及对应值语义稳定**（如 `axis` / `facing` / `waterlogged` / `level`）。**完整键集合随版本变化，不在本规范穷举**；以运行时当前版本的方块状态定义及 [Minecraft Wiki – Block states](https://minecraft.wiki/w/Block_states) 为准。运行时可通过 `world.getBlock` 的 `state` 返回当前方块的实际键值。

**常用键值规范**（下表键名与值语义由规范保证稳定）：

| 键 | 类型 | 允许值 |
| --- | --- | --- |
| `waterlogged` / `lit` / `powered` / `open` / `snowy` / `hanging` / `enabled` / `attached` / `natural` | 布尔 | `true` / `false` |
| `axis` | 枚举 | `x` / `y` / `z`（原木/干草块/紫颂柱等） |
| `facing` | 枚举 | `north` / `south` / `east` / `west` / `up` / `down`；部分方块仅四向：`north` / `south` / `east` / `west`（如拉杆、按钮、活塞） |
| `half` | 枚举 | `top` / `bottom`（门、台阶、双层植物；门另含 `upper`/`lower`） |
| `face` | 枚举 | `floor` / `wall` / `ceiling`（按钮、拉杆） |
| `type` | 枚举 | 随方块：双层台阶 `top` / `bottom` / `double`、高植物 `upper` / `lower`、音符盒 `note`、仙人掌 `top` / `middle` / `bottom` |
| `level` | 整数 | 随方块上限不同：水 `0`–`15`、炼药锅 `0`–`3`；雪层见 `layers`（`1`–`8`） |
| `age` | 整数 | `0` 起，上限随作物不同（如小麦 `0`–`7`） |
| `rotation` | 整数 | `0`–`15`（头颅、物品展示） |
| `north` / `south` / `east` / `west` / `up` / `down` | 布尔 或 枚举 | 连接：多数布尔 `true` / `false`；墙为 `none` / `low` / `tall`；玻璃板/铁栏杆为布尔 |

> 其余键（如 `vault_state`、`trial_spawner_state` 等特殊方块专有键）值随版本/方块变化，以运行时与 Minecraft Wiki 为准。

### 实体类型（核心）

R1 键（如 `minecraft:zombie`）；[Minecraft Wiki – 实体](https://minecraft.wiki/w/Java_Edition_data_values#Entities) · [生物 ID 表](https://minecraft.wiki/w/Mob)

### 生物群系（核心）

R1 键（如 `minecraft:plains`）。[Minecraft Wiki – Biome](https://minecraft.wiki/w/Biome)

### 伤害类型（核心：`playerDeath.deathType`；标准：`entityDamage.cause`）

R1 键（如 `minecraft:fall`、`minecraft:mob_attack`）；无法判定时使用 `minecraft:generic`。[Minecraft Wiki – Damage type](https://minecraft.wiki/w/Damage_type)

### 音效（标准）

R1 键（如 `minecraft:block.note_block.pling`、`minecraft:entity.creeper.primed`）。**不是** Paper `Sound` 枚举名；运行时可以把旧枚举名/省略命名空间的形式作为兼容输入。[Minecraft Wiki – Sounds.json](https://minecraft.wiki/w/Sounds.json)

### 粒子（标准）

R1 键（如 `minecraft:flame`）。[Minecraft Wiki – Particle](https://minecraft.wiki/w/Particle)

### 附魔（标准）

R1 键（如 `minecraft:fortune`）。[Minecraft Wiki – Enchanting](https://minecraft.wiki/w/Enchanting)

### 药水效果（标准）

R1 键（如 `minecraft:speed`）；[Minecraft Wiki – Status effect](https://minecraft.wiki/w/Status_effect)

### 属性（标准）

R1 键（如 `minecraft:attack_damage`）；[Minecraft Wiki – Attribute](https://minecraft.wiki/w/Attribute)

### 进度键（标准）

R1 键（如 `minecraft:story/root`）。动态来源：运行时所在版本的数据包进度定义。

### 配方键（标准）

R1 键（如 `minecraft:iron_sword`）。动态来源：运行时所在版本的配方注册表。

### 游戏规则（标准）

R3 规范化 camelCase，版本相关；入参兼容大小写/下划线/历史别名，输出规范化 camelCase。动态枚举：`world.getGameRules`。

### 翻译键（核心）

R4 原版翻译键，小写点分（如 `death.attack.lava`、`item.minecraft.diamond`）；以原版 lang 文件为准，自定义键需资源包提供。[Minecraft Wiki – Language](https://minecraft.wiki/w/Language)

---

## 七、相对旧版值域附录的变化（迁移说明）

1. **游戏规则（R3）仍为规范化 camelCase 输出，但属版本相关标准域**：26.x 部分规则改名（如 `doDaylightCycle` → `advanceTime`），入参必须兼容历史别名与 snake_case（`advance_time`）。
2. **音效**改为明确的 R1 注册键（`minecraft:block.note_block.pling`），不再把 Paper `Sound` 枚举名当作规范值。
3. **`entityDamage.cause`** 改为 R1 伤害类型键；`playerTeleport.cause` / `entityRegainHealth.reason` 保持 R5 规范化枚举（平台可给 `CUSTOM` 等近似值）；旧 R5 伤害枚举清单不再维护（仅保留为兼容输入）。
4. **`inventoryType`（规范化容器枚举）、环境、游戏模式、难度、颜色名**明确为**核心**固定枚举；计分板/BossBar/ItemFlag/交互动作等为**标准**固定枚举；`world.getWorldType`、`playerResourcePackStatus.status`、`ClickType` 为**扩展**枚举。
5. **方块状态完整键清单**不再写死在规范里（版本相关的无底洞）；改为「常用键值规范 + 运行时/游戏版本为准」。
6. 伤害类型无法判定时由 `UNKNOWN` 改为 `minecraft:generic`（保持 R1 格式）。
