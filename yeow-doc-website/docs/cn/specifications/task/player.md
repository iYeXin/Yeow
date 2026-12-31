# Player 任务

<!-- spec-tiers:start -->
> **档位速查**：核心 — `player.get`、`player.getAll`、`player.getDisplayName`、`player.getExp`、`player.getFood`、`player.getGamemode`、`player.getHealth`、`player.getItemInMainHand`、`player.getItemInOffHand`、`player.getLevel`、`player.getLocation`、`player.getPing`、`player.getWorld`、`player.hasPermission`、`player.isOnline`、`player.isSneaking`、`player.isSprinting`、`player.kick`、`player.performCommand`、`player.sendActionBar`、`player.sendMessage`、`player.sendTabHeader`、`player.sendTitle`、`player.setDisplayName`、`player.setExp`、`player.setFood`、`player.setGamemode`、`player.setHealth`、`player.setItemInMainHand`、`player.setItemInOffHand`、`player.setLevel`、`player.teleport`；标准 — `player.getAllowFlight`、`player.getBedLocation`、`player.getFlySpeed`、`player.getSaturation`、`player.getTotalExperience`、`player.getWalkSpeed`、`player.giveExp`、`player.isFlying`、`player.isOp`、`player.playSound`、`player.sendBlockChange`、`player.sendResourcePack`、`player.setAllowFlight`、`player.setFlying`、`player.setFlySpeed`、`player.setWalkSpeed`、`player.snap`、`player.stopAllSounds`、`player.stopSound`；扩展 — `player.setPlayerListName`
<!-- spec-tiers:end -->

玩家相关操作。所有任务通过 `task` 通道发送。

---

## 查找

### `player.get`

按 UUID 或玩家名查找在线玩家。

- **请求**：`{ "identifier": "<uuid|name>" }`
- **返回**：`{ "uuid": "<uuid>", "name": "<name>" }` | `null`

### `player.getAll`

获取所有在线玩家。

- **请求**：`{}`
- **返回**：`[{ "uuid": "<uuid>", "name": "<name>" }, ...]`

---

## 属性读写

以下任务字段中 `uuid` 为玩家 UUID 字符串。

### 基础属性

| 任务 | 请求 | 返回 |
|------|------|------|
| `player.getPing` | `{ "uuid": "<uuid>" }` | `number` (ms) |
| `player.getGamemode` | `{ "uuid": "<uuid>" }` | `"creative" \| "survival" \| "adventure" \| "spectator"` |
| `player.setGamemode` | `{ "uuid": "<uuid>", "value": "<gamemode>" }` | `true` |
| `player.getHealth` | `{ "uuid": "<uuid>" }` | `number` |
| `player.setHealth` | `{ "uuid": "<uuid>", "value": <double> }` | `true` |
| `player.getFood` | `{ "uuid": "<uuid>" }` | `number` |
| `player.setFood` | `{ "uuid": "<uuid>", "value": <int> }` | `true` |
| `player.getExp` | `{ "uuid": "<uuid>" }` | `number` (0.0-1.0) |
| `player.setExp` | `{ "uuid": "<uuid>", "value": <float> }` | `true` |
| `player.getLevel` | `{ "uuid": "<uuid>" }` | `number` |
| `player.setLevel` | `{ "uuid": "<uuid>", "value": <int> }` | `true` |
| `player.getSaturation` | `{ "uuid": "<uuid>" }` | `number` |
| `player.getTotalExperience` | `{ "uuid": "<uuid>" }` | `number` |

### 布尔属性

| 任务 | 请求 | 返回 |
|------|------|------|
| `player.isOp` | `{ "uuid": "<uuid>" }` | `boolean` |
| `player.isOnline` | `{ "uuid": "<uuid>" }` | `boolean` |
| `player.isFlying` | `{ "uuid": "<uuid>" }` | `boolean` |
| `player.setFlying` | `{ "uuid": "<uuid>", "value": <boolean> }` | `true` |
| `player.isSneaking` | `{ "uuid": "<uuid>" }` | `boolean` |
| `player.isSprinting` | `{ "uuid": "<uuid>" }` | `boolean` |
| `player.getBedLocation` | `{ "uuid": "<uuid>" }` | `{ "x","y","z","yaw","pitch","world" }` \| `null` |
| `player.getAllowFlight` | `{ "uuid": "<uuid>" }` | `boolean` |
| `player.setAllowFlight` | `{ "uuid": "<uuid>", "value": <boolean> }` | `true` |

> 床重生点不保存朝向：`yaw` / `pitch` 固定为 0；没有床时返回 `null`。

### 速度属性

| 任务 | 请求 | 返回 |
|------|------|------|
| `player.getWalkSpeed` | `{ "uuid": "<uuid>" }` | `number` |
| `player.setWalkSpeed` | `{ "uuid": "<uuid>", "value": <float> }` | `true` |
| `player.getFlySpeed` | `{ "uuid": "<uuid>" }` | `number` |
| `player.setFlySpeed` | `{ "uuid": "<uuid>", "value": <float> }` | `true` |

### 位置与世界

| 任务 | 请求 | 返回 |
|------|------|------|
| `player.getWorld` | `{ "uuid": "<uuid>" }` | `string` (世界名) |
| `player.getLocation` | `{ "uuid": "<uuid>" }` | `{ "x": <double>, "y": <double>, "z": <double>, "yaw": <double>, "pitch": <double>, "world": "<name>" }` |
| `player.teleport` | `{ "uuid": "<uuid>", "x": <double>, "y": <double>, "z": <double>, "yaw": <double>, "pitch": <double>, "world": "<name>" }` | `true` |
| `player.sendBlockChange` | `{ "uuid": "<uuid>", "x": <double>, "y": <double>, "z": <double>, "world": "<name>"?, "blockType": "<key>", "state": { ... }? }` | `true` | 向玩家发送假方块变化（仅客户端视觉，不改变真实世界）。`blockType` 为方块 key（输入宽松：可省略 `minecraft:`、大小写不限）；`state` 为方块状态键值对（值保留类型——数字/布尔/字符串）；`world` 省略时默认玩家所在世界 |
| `player.getDisplayName` | `{ "uuid": "<uuid>" }` | `string` |
| `player.setDisplayName` | `{ "uuid": "<uuid>", "value": "<name>" }` | `true` |

> `getDisplayName`/`setDisplayName` 是**平台显示名的抽象**：核心合同只保证 get/set 往返；具体落在「玩家列表显示名/聊天显示名」还是「实体自定义名（头顶名）」由平台实现决定，插件不要依赖其展示位置。该字段不解析 MiniMessage（原始字符串）。

---

## 交互

### 消息与通知

| 任务 | 请求 | 返回 | 说明 |
|------|------|------|------|
| `player.sendMessage` | `{ "uuid": "<uuid>", "message": <Message> }` | `true` | 发送消息（`message` 为 [Message 对象](#message-对象可翻译组件) 或纯文本） |
| `player.sendActionBar` | `{ "uuid": "<uuid>", "message": <Message> }` | `true` | 发送操作栏消息（同上） |
| `player.sendTitle` | `{ "uuid": "<uuid>", "title": "<text>", "subtitle": "<text>", "fadeIn": <int>, "stay": <int>, "fadeOut": <int> }` | `true` | 发送标题/副标题（MiniMessage）。`fadeIn`/`stay`/`fadeOut` 单位为 tick（默认 10/70/20）；`title`/`subtitle` 传 `null` 清空对应栏 |
| `player.playSound` | `{ "uuid": "<uuid>", "sound": "<key>", "volume": <float>, "pitch": <float> }` | `true` | 播放音效（sound 为 R1 音效注册键，如 `minecraft:block.note_block.pling`；输入可省略命名空间并兼容旧枚举名） |
| `player.stopSound` | `{ "uuid": "<uuid>", "sound": "<key>" }` | `true` | 停止指定音效。`sound` 按注册表 key 解析（如 `minecraft:block.note_block.pling`），**未知音效返回错误**（不会误停所有音效） |
| `player.stopAllSounds` | `{ "uuid": "<uuid>" }` | `true` | 停止所有音效 |
| `player.kick` | `{ "uuid": "<uuid>", "reason": "<text>" }` | `true` | 踢出玩家 |
| `player.giveExp` | `{ "uuid": "<uuid>", "amount": <int> }` | `true` | 给予经验值 |
| `player.hasPermission` | `{ "uuid": "<uuid>", "permission": "<node>" }` | `boolean` | 检查权限。`permission` 为节点字符串，也接受对象 `{ "node": "<node>" }`（与命令注册的权限对象格式一致）；经 权限检查（`onPermissionCheck`） 生态事件优先，无处理时回退 Bukkit |
| `player.performCommand` | `{ "uuid": "<uuid>", "command": "<cmd>" }` | `boolean` | 以玩家身份执行命令（**不含 `/` 前缀**，如 `say hi`；与服务器 `command.dispatch`（控制台）相对） |

### Message 对象（可翻译组件）

涉及文本的载荷（如 `message` 字段）接受 **Message 对象** 或纯字符串：

```json
// 可翻译组件 + 纯文本兜底（key 与 text 可同时存在）
{ "key": "death.attack.player", "args": ["Steve", "Zombie"], "text": "§cSteve 被 Zombie 杀死了" }
// 纯文本（MiniMessage/legacy 解析）
{ "text": "<red>你死了</red>" }
// 纯字符串等价于 { "text": "<string>" }
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `key` | string | Minecraft 翻译键（如 `death.attack.player`）；存在时构造可翻译组件 |
| `args` | array | 翻译参数：string / number / 嵌套 Message（可选） |
| `text` | string | 纯文本兜底（`key` 缺失时使用；与 `key` 同时存在时二者都传递） |

**实现建议**：所有实现至少应支持 `text` 字段（纯文本）；`key`/`args` 为可翻译组件支持。`key` 与 `text` 同时存在时**两者都传递**（`key` 用于本地化，`text` 为跨实现转发兜底）。

### 资源包

| 任务 | 请求 | 返回 | 说明 |
|------|------|------|------|
| `player.sendResourcePack` | `{ "uuid": "<uuid>", "url": "<url>", "hash": "<sha1>", "prompt": <Message>, "force": <boolean> }` | `true` | 提示下载资源包。`hash` 为 SHA-1 十六进制字符串；`prompt` 为 [Message 对象](#message-对象可翻译组件) 或纯文本 |

### 手持物品

| 任务 | 请求 | 返回 | 说明 |
|------|------|------|------|
| `player.getItemInMainHand` | `{ "uuid": "<uuid>" }` | `ItemStack` \| `null` | 读取主手物品，空手返回 `null` |
| `player.getItemInOffHand` | `{ "uuid": "<uuid>" }` | `ItemStack` \| `null` | 读取副手物品，空手返回 `null` |
| `player.setItemInMainHand` | `{ "uuid": "<uuid>", "item": <ItemStack \| null> }` | `true` | 设置主手物品（完整 ItemStack 含 meta；null 清空） |
| `player.setItemInOffHand` | `{ "uuid": "<uuid>", "item": <ItemStack \| null> }` | `true` | 设置副手物品（同左） |

### Tab 列表 / 边界（2026-08-13）

| 任务 | 请求 | 返回 | 说明 |
|------|------|------|------|
| `player.sendTabHeader` | `{ "uuid": "<uuid>", "header": "<text>"?, "footer": "<text>"? }` | `true` | Tab 列表 header/footer（MiniMessage；null 清空对应栏） |
| `player.setPlayerListName` | `{ "uuid": "<uuid>", "name": "<text>"? }` | `true` | Tab 列表显示名（null 恢复默认） |

`ItemStack` 返回格式（**纯数据**，值为读取时刻的快照）：

```json
{
  "type": "minecraft:diamond_sword",
  "amount": 1,
  "meta": {
    "displayName": "Sharp Sword",
    "lore": ["A very sharp sword"],
    "customModelData": 100,
    "unbreakable": true,
    "enchantments": { "minecraft:sharpness": 5 }
  }
}
```

---

## 快照

快照把**多个单字段读取合并成一次往返**：实现方在游戏线程上一次性读取并返回只读副本。
副本反映**读取时刻**的状态——之后的变化不会反映在它上面。

### `player.snap`

- **请求**：`{ "uuid": "<uuid>" }`
- **返回**：对象（字段见下）；玩家不在线 → 错误对象

**实体公共字段**（与 `entity.snap` **逐字段一致**）：`uuid`、`type`、`name`、`customName`、
`world`、`location`、`isGlowing`、`isInvulnerable`、`isSilent`、`hasGravity`、`passengers`、
`vehicle`、`boundingBox`、`velocity`、`fireTicks`、`ticksLived`、`isOnGround`、`health`、
`maxHealth`、`isDead`。

**玩家专有字段**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `online` | boolean | 是否在线 |
| `ping` | number | 延迟（ms） |
| `gamemode` | string | `survival` / `creative` / `adventure` / `spectator` |
| `food` | number | 饱食度 0-20 |
| `saturation` | number | 饱和度 |
| `exp` | number | 等级进度 0.0-1.0 |
| `level` | number | 经验等级 |
| `totalExperience` | number | 总经验值 |
| `isOp` | boolean | 是否 OP |
| `allowFlight` | boolean | 允许飞行 |
| `isFlying` | boolean | 正在飞行 |
| `isSneaking` | boolean | 正在潜行 |
| `isSprinting` | boolean | 正在疾跑 |
| `walkSpeed` | number | 行走速度 |
| `flySpeed` | number | 飞行速度 |
| `displayName` | string | 显示名（传统文本） |
| `bedLocation` | object \| null | 床重生点（位置对象） |
| `mainHand` / `offHand` | object \| null | 手持物品（与 inventory 物品同形；空手为 `null`） |

**值对象形状**：

- **位置对象**（`location` / `bedLocation` / `spawnLocation`）：`{ "x", "y", "z", "yaw", "pitch", "world" }`
- **包围盒**（`boundingBox`）：`{ "minX", "minY", "minZ", "maxX", "maxY", "maxZ" }`
- **速度**（`velocity`）：`{ "x", "y", "z" }`

## 文本格式约定

所有可接收文本的 `message`、`title`、`subtitle`、`displayName`、`prompt`、`reason` 字段支持：

- [MiniMessage](https://docs.advntr.dev/minimessage/format) 格式（以 `<` 开头）
- 传统 `§` 段分符格式（向后兼容）

> 涉及值域（游戏模式、音效、药水效果、附魔、ItemFlag、伤害类型等）的格式规则与清单见 [值域附录](../values.md)。
