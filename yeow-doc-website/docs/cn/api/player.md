# Player API

> **API 全异步**：没有 `*Sync` 方法，也没有同步属性读写。读取多个字段请用
> `await player.snap()`（一次往返拿全）；单个字段用 `await player.getXxx()`。

```js
import { Player } from 'yeow-api';
```

**类型关系：`Player extends LivingEntity extends Entity`**——实体通用能力（`getVelocity()`、`getFireTicks()`、`getBoundingBox()`、`getPassengers()`、`teleport()` 等）与活体能力（`getHealth()`/`setHealth()`、`getMaxHealth()`、`damage()`、`setTarget()` 等）在 Player 上直接可用，详见 [Entity API](entity.md)。

## 静态方法

| 方法 | 返回 | 说明 |
|------|------|------|
| `Player.get(identifier)` | `Promise<Player \| null>` | UUID 或名字，离线返回 null |
| `Player.getAll()` | `Promise<Player[]>` | 所有在线玩家 |

## 字段

`uuid` 是构造时即有的只读字段；`name` 需要 `await player.getName()`（构造自 `Player.get`/事件载荷时
已缓存，调用不产生往返）。**其余状态一律通过方法读取**：

| 方法 | 返回 | 说明 |
|------|------|------|
| `getName()` | `Promise<string>` | 玩家名 |
| `getPing()` | `Promise<number>` | 延迟（ms） |
| `getGamemode()` / `setGamemode(v)` | `Promise<string>` / `Promise<void>` | `survival` / `creative` / `adventure` / `spectator` |
| `getHealth()` / `setHealth(v)` | `Promise<number>` / `Promise<void>` | 生命值（半心） |
| `getFood()` / `setFood(v)` | `Promise<number>` / `Promise<void>` | 饱食度 0-20 |
| `getExp()` / `setExp(v)` | `Promise<number>` / `Promise<void>` | 等级进度 0.0-1.0 |
| `getLevel()` / `setLevel(v)` | `Promise<number>` / `Promise<void>` | 经验等级 |
| `getSaturation()` / `getTotalExperience()` | `Promise<number>` | 饱和度 / 总经验 |
| `getWorld()` | `Promise<string>` | 所在世界名 |
| `getLocation()` | `Promise<Location>` | 当前位置 |
| `getDisplayName()` / `setDisplayName(v)` | `Promise<string>` / `Promise<void>` | 显示名 |
| `getAllowFlight()` / `setAllowFlight(v)` | `Promise<boolean>` / `Promise<void>` | 允许飞行 |
| `isFlying()` / `setFlying(v)` | `Promise<boolean>` / `Promise<void>` | 正在飞行 |
| `isSneaking()` / `isSprinting()` | `Promise<boolean>` | 潜行 / 疾跑 |
| `isOp()` / `isOnline()` | `Promise<boolean>` | 是否 OP / 是否在线 |
| `getBedLocation()` | `Promise<Location \| null>` | 床的重生点 |
| `getWalkSpeed()` / `setWalkSpeed(v)` | `Promise<number>` / `Promise<void>` | 行走速度 0-1 |
| `getFlySpeed()` / `setFlySpeed(v)` | `Promise<number>` / `Promise<void>` | 飞行速度 0-1 |
| `inventory` | `Inventory` | 物品栏句柄（**纯本地**，无往返） |

> 游戏模式取值（`gamemode`）见 [值域附录 · 直接维护的枚举清单](../specifications/values.md#二直接维护的枚举清单)。
> 读多个字段时优先 `await player.snap()`——见下文[只读快照](#只读快照snap)。

## 方法

全部返回 `Promise`（`await` 使用）。

### 消息

```js
player.sendMessage(msg)             // Promise —— msg 为纯文本或 Message 对象（可翻译组件）
player.kick(reason?)                 // Promise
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
player.playSound(sound, volume?, pitch?)                        // Promise
```

```js
// 世界级音效 参见 World API
import { playSound } from 'yeow-api';
await playSound('world', 'entity.creeper.primed', 0, 65, 0, 1.0, 1.0);
```

```js
// 停止音效（Player 实例方法，与 playSound 对称）
await p.stopSound('block.note_block.pling');
await p.stopAllSounds();
```

### 进度（成就）

```js
player.grantAdvancement(key)                  // Promise<boolean> — 授予进度全部条件
player.revokeAdvancement(key)                 // Promise<boolean> — 撤销进度
player.awardCriteria(key, criteria)           // Promise<boolean> — 授予单个条件
player.revokeCriteria(key, criteria)          // Promise<boolean> — 撤销单个条件
player.getAdvancementProgress(key)            // Promise<AdvancementProgress | null>
```

`key` 为进度命名空间 key（如 `minecraft:story/mine_stone`）。详见 [Advancement](advancement.md)。

### 经验

```js
player.giveExp(amount)              // Promise
```

### 权限、命令与传送

```js
player.hasPermission(node)          // Promise<boolean> —— 经 Yeow 权限检查（权限检查（`onPermissionCheck`）优先，无处理时回退 Paper 系）
player.performCommand(cmd)          // Promise<boolean> —— 以玩家身份执行命令（不含 / 前缀，如 'say hi'）
player.teleport(loc)                // Promise
```

### 假方块（客户端视觉）

```js
player.sendBlockChange(loc, block)      // Promise — 仅客户端视觉，不改变真实世界
```

`block` 为 [Block](block.md) 对象或字符串（同 `world.setBlock`，字符串无状态）：

```js
await p.sendBlockChange(new Location(0, 80, 0), 'minecraft:stone');
await p.sendBlockChange(new Location(0, 80, 1), Block.of('minecraft:chest', { facing: 'north' }));
```

### 手持物品

```js
player.getItemInMainHand()          // Promise<ItemStack | null>
player.getItemInOffHand()           // Promise<ItemStack | null>

player.setItemInMainHand(item)      // Promise — 设置主手（完整 ItemStack 含 meta；null 清空）
player.setItemInOffHand(item)       // Promise — 设置副手（同左）
```

返回完整 `ItemStack`（含 meta），手心为空时返回 `null`。`ItemStack` 为纯数据（快照），详见 [ItemStack](item.md)。

### Tab 列表

```js
player.sendTabHeader(header, footer)    // Promise — Tab 列表 header/footer（MiniMessage；null 清空对应栏）
player.setPlayerListName(name)          // Promise — Tab 列表显示名（null 恢复默认）
```

### ActionBar 与资源包

```js
player.sendActionBar(message)       // Promise —— message 为纯文本或 Message 对象
player.sendResourcePack(url, hash?, prompt?, force?)  // Promise —— prompt 为纯文本或 Message 对象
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
    await p.setGamemode('CREATIVE');
    await p.setHealth(20);
    await p.setFood(20);
    await p.setExp(0.5);
    await p.setLevel(30);
    await p.setAllowFlight(true);
    await p.setFlying(true);
    await p.sendMessage('<green>Welcome!</green>');
    await p.sendTitle('Hello', 'Welcome to the server');
    await p.playSound('entity.experience_orb.pickup');
    await p.teleport(new Location(0, 80, 0));
}
```
