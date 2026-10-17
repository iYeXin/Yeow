# Player API

> ⚠️ **不要使用 `*Sync` 方法**：同步调用会阻塞插件唯一的 JS 线程，而它**自己触发的事件**必须由这条线程处理 ⇒ 自锁到 5s 超时（Paper/Folia 皆然，与调用位置无关）。见 [事件重入死锁](../advanced/events.md#事件重入死锁)。

```js
import { Player } from 'yeow-api';
```

**类型关系：`Player extends LivingEntity extends Entity`**——实体通用能力（`velocity`（`setVelocity`）、`fireTicks`、`getBoundingBox`、`getPassengers`、`teleport` 等）与活体能力（`health`、`maxHealth`、`damage`、`setTarget` 等）在 Player 上直接可用，详见 [Entity API](entity.md)。玩家特有的 `health`/`world`/`location`/`teleport` 等覆盖基类同名成员（走玩家侧任务）。

## 静态方法

默认为异步（`Promise`），同步版本加 `Sync` 后缀。

| 方法 | 返回 | 说明 |
|------|------|------|
| `Player.get(identifier)` | `Promise<Player \| null>` | UUID 或名字，离线返回 null |
| `Player.getSync(identifier)` | `Player \| null` | 同步版 |
| `Player.getAll()` | `Promise<Player[]>` | 所有在线玩家 |
| `Player.getAllSync()` | `Player[]` | 同步版 |

## 属性

| 属性 | 类型 | 读写 | 说明 |
|------|------|:----:|------|
| `uuid` | `string` | 只读 | UUID |
| `name` | `string` | 只读 | 玩家名 |
| `ping` | `number` | 只读 | 延迟（ms） |
| `world` | `string` | 只读 | 所在世界名 |
| `location` | `Location \| null` | 只读 | 当前位置 |
| `displayName` | `string` | 读写 | 显示名 |
| `saturation` | `number` | 只读 | 饱和度 0.0-? |
| `totalExperience` | `number` | 只读 | 总经验值 |
| `gamemode` | `string` | 读写 | SURVIVAL / CREATIVE / ADVENTURE / SPECTATOR |
| `health` | `number` | 读写 | 生命值（半心） |
| `foodLevel` | `number` | 读写 | 饱食度 0-20 |
| `exp` | `number` | 读写 | 等级进度 0.0-1.0 |
| `level` | `number` | 读写 | 经验等级 |

> 游戏模式取值（`gamemode`）见 [值域附录 · 直接维护的枚举清单](../specifications/values.md#二直接维护的枚举清单)。
| `allowFlight` | `boolean` | 读写 | 允许飞行 |
| `isFlying` | `boolean` | 读写 | 正在飞行 |
| `isSneaking` | `boolean` | 只读 | 正在潜行 |
| `isSprinting` | `boolean` | 只读 | 正在疾跑 |
| `bedLocation` | `Location \| null` | 只读 | 床的重生点 |
| `walkSpeed` | `number` | 读写 | 行走速度 0-1 |
| `flySpeed` | `number` | 读写 | 飞行速度 0-1 |
| `isOp` | `boolean` | 只读 | 是否 OP |
| `online` | `boolean` | 只读 | 是否在线 |

## 方法

默认为异步（`Promise`），同步版本加 `Sync` 后缀。

### 消息

```js
player.sendMessage(msg)             // Promise —— msg 为纯文本或 Message 对象（可翻译组件）
player.sendMessageSync(msg)
player.kick(reason?)                 // Promise
player.kickSync(reason?)
```

`msg` 接受 [Message 对象](text.md#message-对象可翻译组件) 或纯字符串：

```js
await p.sendMessage('欢迎回来！');                                   // 纯文本（MiniMessage）
await p.sendMessage({ text: '<red>你死了！</red>' });                // 纯文本（等价）
await p.sendMessage({ key: 'death.attack.player', args: ['Steve'] }); // 可翻译组件（客户端本地化）
```

### 标题与音效

```js
player.sendTitle(title?, subtitle?, fadeIn?, stay?, fadeOut?)   // Promise
player.sendTitleSync(...)
player.playSound(sound, volume?, pitch?)                        // Promise
player.playSoundSync(...)
```

```js
// 世界级音效 参见 World API
import { playSound } from 'yeow-api';
await playSound('world', 'entity.creeper.primed', 0, 65, 0, 1.0, 1.0);
```

```js
// 停止音效（Player 实例方法，与 playSound 对称）
await p.stopSound('block.note_block.pling');
await p.stopSoundSync('block.note_block.pling');
await p.stopAllSounds();
await p.stopAllSoundsSync();
```

### 进度（成就）

```js
player.grantAdvancement(key)                  // Promise<boolean> — 授予进度全部条件
player.grantAdvancementSync(key)
player.revokeAdvancement(key)                 // Promise<boolean> — 撤销进度
player.awardCriteria(key, criteria)           // Promise<boolean> — 授予单个条件
player.awardCriteriaSync(key, criteria)
player.revokeCriteria(key, criteria)          // Promise<boolean> — 撤销单个条件
player.getAdvancementProgress(key)            // Promise<AdvancementProgress | null>
player.getAdvancementProgressSync(key)
```

`key` 为进度命名空间 key（如 `minecraft:story/mine_stone`）。详见 [Advancement](advancement.md)。

### 经验

```js
player.giveExp(amount)              // Promise
player.giveExpSync(amount)
```

### 权限、命令与传送

```js
player.hasPermission(node)          // Promise<boolean> —— 经 Yeow 权限检查（permissionCheck 事件优先，无处理时回退 Paper 系）
player.hasPermissionSync(node)      // boolean
player.performCommand(cmd)          // Promise<boolean> —— 以玩家身份执行命令（不含 / 前缀，如 'say hi'）
player.performCommandSync(cmd)      // boolean
player.teleport(loc)                // Promise
player.teleportSync(loc)
```

### 假方块（客户端视觉）

```js
player.sendBlockChange(loc, block)      // Promise — 仅客户端视觉，不改变真实世界
player.sendBlockChangeSync(loc, block)
```

`block` 为 [Block](block.md) 对象或字符串（同 `world.setBlock`，字符串无状态）：

```js
await p.sendBlockChange(new Location(0, 80, 0), 'minecraft:stone');
await p.sendBlockChange(new Location(0, 80, 1), Block.of('minecraft:chest', { facing: 'north' }));
```

### 手持物品

```js
player.getItemInMainHand()          // Promise<ItemStack | null>
player.getItemInMainHandSync()      // ItemStack | null
player.getItemInOffHand()           // Promise<ItemStack | null>
player.getItemInOffHandSync()       // ItemStack | null

player.setItemInMainHand(item)      // Promise — 设置主手（完整 ItemStack 含 meta；null 清空）
player.setItemInMainHandSync(item)
player.setItemInOffHand(item)       // Promise — 设置副手（同左）
player.setItemInOffHandSync(item)
```

返回完整 `ItemStack`（含 meta），手心为空时返回 `null`。`ItemStack` 为纯数据（快照），详见 [ItemStack](item.md)。

### Tab 列表

```js
player.sendTabHeader(header, footer)    // Promise — Tab 列表 header/footer（MiniMessage；null 清空对应栏）
player.sendTabHeaderSync(header, footer)
player.setPlayerListName(name)          // Promise — Tab 列表显示名（null 恢复默认）
player.setPlayerListNameSync(name)
```

### ActionBar 与资源包

```js
player.sendActionBar(message)       // Promise —— message 为纯文本或 Message 对象
player.sendActionBarSync(message)
player.sendResourcePack(url, hash?, prompt?, force?)  // Promise —— prompt 为纯文本或 Message 对象
```

### 异步属性访问

以下属性同时提供同步 getter（属性访问）和异步方法：

| 同步 getter | 异步方法 | 返回 |
|------------|---------|------|
| `player.ping` | `player.getPing()` | `Promise<number>` |
| `player.gamemode` | `player.getGamemode()` | `Promise<string>` |
| `player.health` | `player.getHealth()` | `Promise<number>` |
| `player.food` | `player.getFood()` | `Promise<number>` |
| `player.exp` | `player.getExp()` | `Promise<number>` |
| `player.level` | `player.getLevel()` | `Promise<number>` |
| `player.world` | `player.getWorld()` | `Promise<string>` |
| `player.location` | `player.getLocation()` | `Promise<Location \| null>` |
| `player.displayName` | `player.getDisplayName()` | `Promise<string>` |
| `player.saturation` | `player.getSaturation()` | `Promise<number>` |
| `player.totalExperience` | `player.getTotalExperience()` | `Promise<number>` |
| `player.isOp` | `player.isOpAsync()` | `Promise<boolean>` |
| `player.online` | `player.isOnlineAsync()` | `Promise<boolean>` |
| `player.isFlying` | `player.isFlyingAsync()` | `Promise<boolean>` |
| `player.allowFlight` | `player.getAllowFlight()` | `Promise<boolean>` |
| `player.isSneaking` | `player.isSneakingAsync()` | `Promise<boolean>` |
| `player.isSprinting` | `player.isSprintingAsync()` | `Promise<boolean>` |
| `player.bedLocation` | `player.getBedLocation()` | `Promise<Location \| null>` |
| `player.walkSpeed` | `player.getWalkSpeed()` | `Promise<number>` |
| `player.flySpeed` | `player.getFlySpeed()` | `Promise<number>` |

异步 setter：

```js
player.setGamemode(mode)            // Promise
player.setHealth(value)             // Promise
player.setFood(value)               // Promise
player.setExp(value)                // Promise
player.setLevel(value)              // Promise
player.setDisplayName(name)         // Promise
player.setFlying(flag)              // Promise
player.setAllowFlight(flag)         // Promise
player.setWalkSpeed(speed)          // Promise
player.setFlySpeed(speed)           // Promise
```

## 只读快照（`snap()`）

一次往返取回该玩家的**常用状态**，返回冻结的 `PlayerSnapshot`。读取多个字段时用它替代
N 次 `await getXxx()`（每次都是一次跨线程往返）。

```ts
const s = await player.snap();
log.info(`${s.name} hp=${s.health}/${s.maxHealth} @${s.location.world} `
    + `${s.location.x},${s.location.y},${s.location.z}`);
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `uuid` / `name` | `string` | UUID / 玩家名 |
| `online` / `ping` | `boolean` / `number` | 在线状态 / 延迟（ms） |
| `gamemode` | `string` | `survival` \| `creative` \| `adventure` \| `spectator` |
| `health` / `maxHealth` | `number` | 当前/最大生命值 |
| `food` / `saturation` | `number` | 饱食度 / 饱和度 |
| `exp` / `level` / `totalExperience` | `number` | 等级进度 / 等级 / 总经验 |
| `isOp` | `boolean` | 是否 OP |
| `allowFlight` / `isFlying` | `boolean` | 允许飞行 / 正在飞行 |
| `isSneaking` / `isSprinting` | `boolean` | 潜行 / 疾跑 |
| `walkSpeed` / `flySpeed` | `number` | 行走 / 飞行速度 |
| `displayName` | `string` | 显示名（legacy 文本） |
| `location` / `bedLocation` | `Location` / `Location \| null` | 位置（本地构造、冻结） |
| `mainHand` / `offHand` | `ItemStack \| null` | 主/副手物品 |

**实体字段**（玩家也是实体，因此快照可直接当 `EntitySnapshot` 用）：`type`、`customName`、
`world`、`isGlowing`、`isInvulnerable`、`isSilent`、`hasGravity`、`passengers`、`vehicle`、
`boundingBox`、`velocity`、`fireTicks`、`ticksLived`、`isOnGround`。

辅助方法（全部本地计算，零往返）：

- `isAlive()` —— `health > 0`
- `distanceTo({x,y,z})` / `isWithin({x,y,z}, radius)`
- `toObject()` / `toJSON()` —— 纯数据副本（`JSON.stringify` 直接可用）

> **快照是某一时刻的副本**：之后的状态变化不会反映在对象上；写操作仍走对应的 setter。
> 需要最新值时重新 `snap()`。

## 示例

```js
const p = await Player.get('Notch');
if (p) {
    p.gamemode = 'CREATIVE';
    p.health = 20;
    p.foodLevel = 20;
    p.exp = 0.5;
    p.level = 30;
    p.allowFlight = true;
    p.isFlying = true;
    await p.sendMessage('<green>Welcome!</green>');
    await p.sendTitle('Hello', 'Welcome to the server');
    await p.playSound('entity.experience_orb.pickup');
    await p.teleport(new Location(0, 80, 0));
}
```
