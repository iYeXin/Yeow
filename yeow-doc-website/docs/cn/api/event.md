# Event API

```js
import { eventOn, eventManual, eventSubscribe, eventOff } from 'yeow-api';

// 也可以走 event 命名空间（与顶层导出是同一个函数）
import { event } from 'yeow-api';
event.on('playerJoin', handler);
```

> **权限检查不是事件**：`permissionCheck` 已抽离为独立 API [`onPermissionCheck`](permission.md)。

## 默认：`event.on(eventType, handler)`

**监听并处理事件**：运行时**等待** handler 处理完（`event.complete`）再继续派发，handler 写入的字段在事件完成时被应用。

| 参数      | 类型                         | 说明                     |
| --------- | ---------------------------- | ------------------------ |
| `eventType` | `string`                   | 事件类型名               |
| `handler`   | `(e: EventType) => void`   | 事件处理器（事件对象**可写**） |

```js
eventOn('blockBreak', (e) => {
    if (e.block === 'minecraft:bedrock') e.cancelled = true;
});
```

- handler 在**游戏线程的事件派发窗口**内执行——保持同步，只做轻量工作；
- **handler 返回 Promise 时事件立即结束**：同步段写入的字段照样生效，`await` 之后的工作在后台继续（此后对事件对象的赋值不再生效）。需要"异步查完再决定"请用 [`event.manual`](#按需eventmanualeventtype-handler)；
- 返回订阅句柄：调用它退订；`await sub.ready` 可等待注册在运行时落地。

## 按需：`event.manual(eventType, handler)`

**异步决定，手动结束**：handler 收到 `(event, complete)`，由你调用 `complete(result?)` 决定何时归还事件。

```js
eventManual('blockBreak', (e, complete) => {
    checkAsync((allowed) => {
        e.cancelled = !allowed;   // 字段赋值与 complete() 的参数合并后一起回写
        complete();               // 结束时机由你决定
    });
});
```

`complete(result)` 的参数与 handler 内的字段直接赋值（`e.cancelled = true` 等）**合并后一起回写**；同名字段以**直接赋值**为准（与 `event.on` 一致）。因此 `complete()` / `complete({})` 也会把已写入的字段提交上去，只有在不方便写成字段赋值时才需要经 `complete({...})` 传。`complete` 只会生效一次，后续调用被忽略。

> **别把事件攥在手里**：事件桥会一直等你的 `complete()`（超过等待窗口按超时兜底）。只有"必须异步拿到结果才能决定"时才用它；能同步决定的就用 `event.on`。

## 进阶：`event.subscribe(eventType, handler)`

**只读观察，完全不阻塞**：运行时不等待它，也不应用任何回写——日志、统计、转发等"看过就算"的场景用它最省。

```js
const sub = eventSubscribe('playerJoin', async (e) => {
    log.info(`${await e.player.getName()} joined`);   // 事件对象只读
});
sub();            // 退订
await sub.ready;  // 需要"订阅已生效"时（同一段代码里紧接着触发该事件）
```

事件对象在类型上是 `Readonly`：写 `e.cancelled = true` 会被类型检查拦下，运行时也不会生效。

## 三种方式对比

|                              | `event.on`（默认）              | `event.manual`（按需）    | `event.subscribe`（进阶）  |
| ---------------------------- | ------------------------------- | ------------------------- | -------------------------- |
| 能否修改事件                 | ✅                              | ✅                        | ❌（只读）                 |
| 运行时是否等待               | ✅ 等 handler 返回              | ✅ 等 `complete()`        | ❌ 投递即继续              |
| handler 返回 Promise         | ⏹ 事件立即结束（同步段仍生效）  | —（用 `complete()`）      | 后台继续，不影响事件桥     |
| 典型用途                     | 取消、改消息、改 MOTD、改掉落   | 异步判定后才决定结果      | 日志、统计、转发、同步状态 |

> Folia 上订阅与游戏操作不在同一调度队列：同一段代码里"先注册、紧接着触发"没有先后保证，需要时 `await sub.ready`。

## `eventOff(eventType, handler)`

退订/移除监听（三种方式通用）。需要传入与注册时**相同的 handler 引用**。

```js
const handler = (e) => { ... };
eventOn('playerJoin', handler);
eventOff('playerJoin', handler);
```

## 事件参数

TS 模式下有完整类型定义：

```ts
import type { PlayerJoinEvent, BlockBreakEvent } from 'yeow-api';

eventSubscribe('playerJoin', async (e: PlayerJoinEvent) => {
    console.log(await e.player.getName());   // 载荷只有 uuid，取名是一次往返
    console.log(e.joinMessage);
});
```

JS 模式下事件对象的字段名与类型表一致，`player` 字段自动转为 `Player` 对象。

## 事件列表

> 事件字段取值域（交互/点击动作 `action`、伤害/传送原因 `cause`、容器类型 `inventoryType` 等）见 [值域附录](../specifications/values.md)（动作/容器类型见「直接维护的枚举清单」，伤害/回血原因见「参考实现」）。

### 玩家事件

| 类型                    | 字段                                                        | 可取消 |
| ----------------------- | ----------------------------------------------------------- | :----: |
| `playerJoin`            | player, joinMessage                                         |        |
| `playerQuit`            | player, quitMessage                                         |        |
| `playerChat`            | player, message, format                                     |   ✔    |
| `playerMove`            | player, from, to                                            |   ✔    |
| `playerInteract`        | player, action, material, block                             |   ✔    |
| `playerCommand`         | player, message                                             |   ✔    |
| `playerDeath`           | player, deathMessage(Message), deathType                    |   ✔    |
| `playerRespawn`         | player, respawnLocation                                     |        |
| `playerTeleport`        | player, from, to, cause                                     |   ✔    |
| `playerItemConsume`     | player, item(ItemStack)                                    |        |
| `playerDropItem`        | player, item(ItemStack)                                    |   ✔    |
| `playerPickupItem`      | player, item(ItemStack)                                    |   ✔    |
| `playerBucketFill`      | player, bucket                                              |   ✔    |
| `playerBucketEmpty`     | player, bucket                                              |   ✔    |
| `playerExpChange`       | player, amount                                              |        |
| `playerLevelChange`     | player, oldLevel, newLevel                                  |        |
| `playerGameModeChange`  | player, newGameMode                                         |   ✔    |
| `playerAdvancementDone` | player, advancement, title(Message)?, description(Message)? |        |
| `playerToggleSneak`     | player, sneaking                                            |        |
| `playerToggleFlight`    | player, flying                                              |        |
| `foodLevelChange`       | player, oldFoodLevel, newFoodLevel                          |   ✔    |

### 实体事件

| 类型                 | 字段                                          | 可取消 |
| -------------------- | --------------------------------------------- | :----: |
| `entityDamage`       | entity, damage, cause, entityType             |   ✔    |
| `entityDeath`        | entity, entityType, entityName                |        |
| `entitySpawn`        | entity, entityType, location(Location)        |   ✔    |
| `entityExplode`      | entity, entityType, location(Location), blockCount |   ✔    |
| `entityRegainHealth` | entity, amount, reason                        |        |
| `entityTarget`       | entity, target                                |   ✔    |
| `projectileLaunch`   | entity, projectileType, shooter?              |   ✔    |
| `projectileHit`      | entity, projectileType, hitEntity?, hitBlock? |        |

### 世界事件

| 类型           | 字段                                 | 可取消 |
| -------------- | ------------------------------------ | :----: |
| `blockBreak`   | player, block, location(Location)    |   ✔    |
| `blockPlace`   | player, block, blockAgainst, location(Location) |   ✔    |
| `blockFade`    | block, location(Location)            |        |
| `blockGrow`    | block, location(Location)            |        |
| `blockSpread`  | block, location(Location)            |        |
| `blockExplode` | block, location(Location)            |   ✔    |

### 背包事件

| 类型             | 字段                                                                                                                               | 可取消 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- | :----: |
| `inventoryOpen`  | player, inventoryType, title                                                                                                       |        |
| `inventoryClose` | player, inventoryType, **inventoryId?**                                                                                            |        |
| `inventoryClick` | player, slot, hotbarKey, action, inventoryType, isLeftClick, isRightClick, isShiftClick, clickedItem, cursorItem, **inventoryId?** |   ✔    |

> **inventoryId**：当事件发生在 Yeow 自定义 Inventory（`Inventory.create` 创建）上时携带该 Inventory 的句柄 id（`inventory.toString()`）——多自定义 Inventory 场景用 `e.inventoryId === inventory.toString()` 识别点击/关闭归属。非自定义 Inventory（背包、箱子等）时缺省。

### 服务器事件

| 类型                       | 字段                                  | 可取消 |
| -------------------------- | ------------------------------------- | :----: |
| `serverPing`               | address, numPlayers, maxPlayers, motd |   ✔    |
| `serverCommand`            | command, sender                       |   ✔    |
| `playerResourcePackStatus` | player, status, hash                  |        |

> `player` 字段在 JS 侧自动转为 `new Player(uuid)`（本地构造，零往返）。**载荷不含玩家名**：需要时用 `await e.player.getName()`（handler 若必须在同步段拿到名字，请用 [`event.manual`](#按需eventmanualeventtype-handler) 或在别处缓存）。`block` 为命名空间 ID（如 `minecraft:stone`）。

## 事件回写

> **回写只对 `event.on` / `event.manual` 生效**：`event.subscribe` 是只读观察，写字段与返回值都不会被应用。
>
> **写错了会自动告诉你**：在 `event.subscribe` 里写字段、或在事件已经归还之后才写（`await` 之后再赋值、
> async handler `return { ... }`、`complete()` 之后再改）都不会生效——yeow-api 会检测到并经 `debug` 通道上报一条
> `JS Warning`：`event.write-readonly` / `event.write-after-release`（含事件类型与被丢弃的字段名）。
> 开发模式下 dev-server 会按 source-map 定位到 **handler 的注册点**；每个 handler 每种告警只报一次。

事件结果通过**三种方式**回写。回写只在 handler 的**同步段**生效——`event.on` 的 handler 返回 Promise 时事件立即释放，`await` 之后的修改一律无效（见下文各方式的约束）。

### 方式 1：返回值（mods）— `event.on`

handler 的**返回值**合并到事件回写（mods）：

```js
eventOn('serverPing', (e) => {
    return { motd: 'Hello!' };   // 合并回写，修改服务器列表 MOTD
});
```

返回 **Promise 时视为无修改，立即释放，不等待其完成**（async handler 的异步结果不会回写）：

```js
eventOn('blockBreak', async (e) => {
    e.cancelled = true;           // ✅ 同步段生效
    await fetchData();            // 事件已释放
    return { cancelled: false };  // ❌ 无效
});
```

### 方式 2：修改事件参数（event）— `event.on`

**直接赋值事件字段**同样回写（与返回值合并，直接赋值优先于返回值；`cancelled` 之外的所有字段都收集）：

```js
eventOn('playerDeath', (e) => {
    e.deathMessage = { text: '§cA hero has fallen.' };  // 回写死亡消息（Message 对象或字符串）
});

eventOn('serverPing', (e) => {
    e.motd = 'Hello!';            // 与 return { motd } 等价
});

eventOn('blockBreak', (e) => {
    e.cancelled = true;           // 取消（可取消事件）
});
```

> [!TIP]
> **`serverPing` 的 `motd` 回写不持久化**：只影响该次 ping 响应。而 [`setMotd`](server.md) 会写入 `server.properties`（重启后仍生效）——需要动态 MOTD 且不覆盖服主配置时，用 `serverPing` 回写代替 `setMotd`。

> **支持回写的字段**（运行时实际应用；其余字段赋值会被发送但运行时忽略——只读字段）：
>
> | 事件 | 可回写字段 | 说明 |
> |------|-----------|------|
> | `playerJoin` | `joinMessage` | 加入消息 |
> | `playerQuit` | `quitMessage` | 退出消息 |
> | `playerChat` | `message` / `format` | 聊天内容 / 格式 |
> | `playerCommand` | `message` | 命令字符串（含 `/`） |
> | `playerMove` / `playerTeleport` | `to` | 目标位置：`{x, y, z, yaw?, pitch?, world?}`（world 缺省用当前世界；`from` / `cause` 只读） |
> | `playerRespawn` | `respawnLocation` | 重生位置（同上形状） |
> | `playerDeath` | `deathMessage` | Message 对象 `{key, args}` / `{text}` 或字符串 |
> | `foodLevelChange` | `newFoodLevel` | 新饥饿值 |
> | `entityDamage` | `damage` | 伤害值 |
> | `entityRegainHealth` | `amount` | 回复量 |
> | `entityTarget` | `target` | 目标实体 UUID 或 `null`（清除目标） |
> | `inventoryClick` | `clickedItem` / `cursorItem` | 点击物品 / 光标物品：`{type, amount?}`（`cursorItem` 的 `amount: 0` 表示清空光标） |
> | `serverPing` | `motd` / `maxPlayers` / `numPlayers` / `icon` | 见事件表（`numPlayers` 要求派发的事件实例是 Paper 的 `PaperServerListPingEvent`——两平台通常都成立（Folia 派生自 Paper），仅当上游派发基类 `ServerListPingEvent` 时该项不可写） |
> | 全部可取消事件 | `cancelled` | 取消 |

### 方式 3：手动结束 `complete(mods)` — `event.manual`

handler 接收 `(event, complete)`，通过调用 `complete(result)` 控制何时结束事件。适合需要异步获取数据后再决定结果的场景：

```js
eventManual('blockBreak', (e, complete) => {
    doAsyncCheck((result) => {
        e.cancelled = result;   // 字段赋值与 complete() 的参数合并后一起回写
        complete();             // 结束时机由你决定
    });
});
```

规则与 `event.on` 完全一致：`complete(result)` 的参数与字段直接赋值合并回写，同名字段以**直接赋值**为准。

## 选择指南

| 场景                                          | 推荐                    | 说明                                   |
| --------------------------------------------- | ----------------------- | -------------------------------------- |
| 只观察（日志、统计、转发、同步状态）          | `event.subscribe`       | 只读、完全不阻塞运行时                 |
| 需要同步决定结果（取消、改死亡消息、MOTD 等） | `event.on`              | 直接赋值事件字段（或 return mods）即可 |
| 需要异步获取数据后决定结果                    | `event.manual`          | 自己控制 `complete()` 的时机           |
