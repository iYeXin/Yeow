# 事件与回调

> 事件桥（EventBridge）：并发/串行模式、事件数据、处理器操作与模式选择；统一回调系统。

## EventBridge

```
Paper 系事件触发
  → EventBridge: 检查 JS 订阅
  → eventData() 提取字段（基本类型，无平台对象引用）
  → SyncCallbackHelper.register(cbId)
  → queue.sendJs($hm(t="cb", p=cbId, r={事件数据})) → JS 线程
  → **订阅（event.subscribe）**：投递后立即返回，运行时不等它；不产生 _eventId、不应用回写
  → **监听／手动（event.on / event.manual）**：主线程自旋等待（无预算排空调度器队列——event.complete 不被 tick 时间片预算饿死）:
      while (未完成 && 未超时) {
          runtime.getScheduler().drainAll();
          Thread.onSpinWait();
      }
  → JS $hm → _hm → _cbs[cbId].h(r)
  → yeow-api 回调内:
      event.on（默认）:
        同步 handler: 执行完 → 收集修改（返回值 mods + 事件参数直接赋值）→ $send('task', 'event.complete', {params:{eventId, mods}})
        返回 Promise: → 立即 $send('task', 'event.complete', {params:{eventId, mods}})，只有同步段修改生效
      event.manual（按需）:
        handler(e, complete) → 用户调用 complete(mods)
  → Scheduler → Tasks.execute('event.complete')
  → SyncCallbackHelper.complete(cbId, mods)
  → applyMods(): 应用回写字段（cancelled / joinMessage / quitMessage / message / format / to / respawnLocation / deathMessage / newFoodLevel / damage / amount / target / clickedItem / cursorItem / serverPing 的 motd 等——完整清单见 api/event.md 事件回写）
```

## 三种注册方式

**默认是监听**：`event.on` 让运行时**等待** handler 处理完——这是"能改事件"的那条路径（同步 handler 立即归还；
返回 Promise 也立即归还，只有同步段写入生效）。只读观察用 `event.subscribe`（完全不阻塞运行时），
需要"异步拿到结果再决定"用 `event.manual`。

| | `event.on`（默认） | `event.manual`（按需） | `event.subscribe`（进阶） |
|---|---|---|---|
| 语义 | 修改 / 取消 | 修改 / 取消（异步决定） | 只读观察 |
| 运行时 | 注册 pend + 自旋等待 `event.complete`（handler 返回即归还） | 注册 pend + 自旋等待**你调用** `complete()` | 投递后**立即继续**（无 pend、无等待） |
| 事件数据 | 含 `_eventId` | 含 `_eventId` | 不含 `_eventId` |
| 回写 | 应用 `applyMods` | 应用 `applyMods` | 无（类型上是 `Readonly`） |
| 风险 | 处理器慢/抛错会拖到事件超时（5s 兜底） | 同左，且**事件攥在你手里的时长由你负责** | 不阻塞游戏线程 |
| 典型场景 | 取消、改消息、MOTD | 异步判定后才决定 | 日志、统计、转发、状态同步 |

> 同一事件可以同时有订阅者与监听者：**先投订阅者（不等待），再处理监听者（等待）**。
> 权限检查已抽离为独立的请求/响应 API（`onPermissionCheck`，handler 必须同步给出 `{ allowed }`），不再属于事件体系。

## 并发事件处理

当多个插件订阅同一事件时，Yeow 支持串行（默认）和并发两种模式：

| 模式           | 行为                                           | runtime/config.yml 配置           |
| -------------- | ---------------------------------------------- | --------------------------------- |
| 串行           | 逐个发送事件给每个插件，等待一个完成再发下一个 | `concurrent-events: false`        |
| 并发（实验性） | 同时发送给所有订阅插件，等待最慢的完成         | `concurrent-events: true`（默认） |

并发模式下，每个插件使用独立的 callbackId，`CountDownLatch` 等待所有插件完成。事件数据对所有插件共享同一份快照。由于游戏操作通过调度器串行化，不会产生竞态。`cancelled` 合并策略：任一插件取消则取消。

## 事件数据

所有事件字段是基本类型（string/number/boolean/object），JS 端 yeow-api 的 `adaptEvent()` 自动包装：
- `player` UUID → `new Player(uuid)` 直接构造（**零往返**；**载荷不含玩家名**，取名需 `await e.player.getName()`）
- `from`/`to`/`respawnLocation` → `Location` 对象
- 全部字段经 getter/setter 包装——handler **直接赋值**（`e.deathMessage = ...` 等）即记录为回写 mods（与返回值合并，直接赋值优先）；`cancelled` 仅可取消事件暴露

> [!WARNING]
> **`playerChat` 的回写在 Paper 1.21.4 上无效**：该事件桥接到 Bukkit 的 legacy `AsyncPlayerChatEvent`，
> 而聊天广播由 Adventure（`AsyncChatEvent`）管线驱动——事件会正常触发且载荷正确，但
> **`e.message = …` / `return { message }` / `e.cancelled = true` 都不影响实际广播**。
> 需要在聊天链路上生效的改写请使用命令/`player.sendMessage` 等替代手段（该限制已固化在 e2e 断言口径中，
> 见 [tests/README.md](https://github.com/iYeXin/Yeow/blob/main/tests/README.md)）。

## 事件处理器中的操作

```js
// 默认（event.on）
eventOn('blockBreak', (e) => {
    // ✅ e.player 已是 Player 对象（uuid 直接构造，零往返；取名要 await e.player.getName()）
    const p = e.player;

    // ✅ 取消事件 — 即时生效
    e.cancelled = true;

    // ✅ 异步操作（事件已释放，但异步 API 调用不受影响）
    post('player.sendMessage', {...});
});

// async handler — 返回 Promise 即立即归还事件
eventOn('blockBreak', async (e) => {
    e.cancelled = true;  // ✅ 同步段生效
    await someTask();    // 事件已结束，此后设值无效
    e.cancelled = false; // ❌ 不生效
});

// 手动结束 — 完全控制 complete 时机
eventManual('blockBreak', (e, complete) => {
    doAsyncCheck(result => {
        e.cancelled = result;   // 与 complete() 的参数合并后回写
        complete();
    });
});
```

## 事件重入死锁

这是 0.8.0 移除同步 API 的直接原因。插件只有**一条 JS 线程**，而同步调用会让它**阻塞等待操作完成**；
同时很多游戏操作在执行时会**触发服务端事件**（`playerTeleport`、`playerCommand`、`serverCommand`）。
如果**本插件订阅了那个事件**，运行时必须把事件派发给**这条正在阻塞的线程**并等待它归还 ⇒
**事件永远无法被处理** ⇒ 互等到**事件超时（默认 5s）**。

**与调用位置无关**：事件 handler、命令回调、定时器、`await` 之后的续体、worker 消息回调，
甚至 `onLoad` 初始化代码——只要同步调用触发了本插件已订阅的事件，就会自锁。**平台无关**（Paper/Folia 都成立）。

**典型形态（事件重入）**：事件线程自旋等待 JS handler 时排空调度器队列；被执行的同步任务又触发了一个本插件订阅的事件，
而那个事件同样只能等这条已被阻塞的 JS 线程：

```
blockBreak 事件 → 事件线程自旋
  → 排空队列取到同步任务 → 就地执行
  → 玩家执行命令 → 触发 playerCommand 事件
  → 等待 JS 处理 playerCommand 回调
  → 但 JS 线程正阻塞在那次同步调用（future.get）
  → 自锁直到事件超时（默认 5s）
```

> 事件处理器里请使用异步 API（`await xxx()`）。阻塞式调用会让事件无法完成，直到超时。
> 背景见[为什么移除同步 API](sync-api-removal.md)。
## 事件 handler 怎么写

**只观察、不改结果 → `event.subscribe`**：运行时不等待，async 随便用：

```
eventSubscribe('playerJoin', async (e) => {
    // 查询数据库 → 发送欢迎消息 → 记录日志
    // 这些操作不需要阻塞主线程等待
    const msg = await db.getWelcome(e.player.uuid);
    e.player.sendMessage(msg);
    log.info((await e.player.getName()) + ' joined');
});
```

**要改结果 → `event.on`**：handler 在自旋窗口里执行，**只做同步段能做完的事**（取消、改字段、return mods）。
返回 Promise 会在同步段结束时立即归还事件，`await` 之后的赋值不再生效；确需"异步查完再决定"用 `event.manual`：

```
eventOn('blockBreak', (e) => { e.cancelled = true; });      // ✅ 同步决定

eventManual('blockBreak', (e, complete) => {                // ✅ 异步决定
    checkAsync((ok) => { e.cancelled = !ok; complete(); });
});

eventOn('blockBreak', async (e) => {
    e.cancelled = true;      // ✅ 同步段生效
    await something();       // 事件此刻已归还
    e.cancelled = false;     // ❌ 无效
});
```

| 场景                                       | 推荐              | 原因                                                     |
| ------------------------------------------ | ----------------- | -------------------------------------------------------- |
| 仅触发逻辑／观察（发消息、记录日志、统计） | `event.subscribe` | 完全不阻塞运行时，async 自由使用                         |
| 需要同步决定结果（取消、改消息、MOTD）     | `event.on`        | 直接赋值事件字段（或 return mods），同步段内生效         |
| 需要异步获取数据后决定结果                 | `event.manual`    | 由你控制 `event.complete` 的时机（攥久了会拖慢事件桥） |

> **规则**：事件桥自旋等待 JS 结果期间无法处理 tick、AI、物理等，长时间自旋会影响服务器性能——
> 能用 `event.subscribe` 观察的，就不要放进会被等待的那两条路径里。
>
> **写晚了会被指出**：`event.subscribe` 里写字段、或事件归还之后才写（`await` 之后、`complete()` 之后）都不会生效，
> yeow-api 会上报 `event.write-readonly` / `event.write-after-release`（dev-server 可定位到注册点）。
