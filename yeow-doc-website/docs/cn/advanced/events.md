# 事件与回调

> 事件桥（EventBridge）：并发/串行模式、事件数据、处理器操作与模式选择；统一回调系统。

## EventBridge

```
Paper 系事件触发
  → EventBridge: 检查 JS 订阅
  → eventData() 提取字段（基本类型，无平台对象引用）
  → SyncCallbackHelper.register(cbId)
  → queue.sendJs($hm(t="cb", p=cbId, r={事件数据})) → JS 线程
  → **观察者（eventOn）**：投递后立即返回，运行时不等它；不产生 _eventId、不应用回写
  → **拦截者（eventIntercept）**：主线程自旋等待（无预算排空调度器队列——event.complete 不被 tick 时间片预算饿死）:
      while (未完成 && 未超时) {
          runtime.getScheduler().drainAll();
          Thread.onSpinWait();
      }
  → JS $hm → _hm → _cbs[cbId].h(r)
  → yeow-api 回调内:
      自动模式:
        同步 handler: 执行完 → 收集修改（返回值 mods + 事件参数直接赋值）→ $send('task', 'event.complete', {params:{eventId, mods}})
        返回 Promise: → 立即 $send('task', 'event.complete', {params:{eventId, mods}})，只有同步段修改生效
      手动模式:
        handler(e, complete) → 用户调用 complete(mods)
  → Scheduler → Tasks.execute('event.complete')
  → SyncCallbackHelper.complete(cbId, mods)
  → applyMods(): 应用回写字段（cancelled / joinMessage / quitMessage / message / format / to / respawnLocation / deathMessage / newFoodLevel / damage / amount / target / clickedItem / cursorItem / serverPing 的 motd 等——完整清单见 api/event.md 事件回写）
```

## 观察 vs 拦截（两种注册）

**默认给初学者的是订阅**：`eventOn` 只读观察——运行时投递后立即继续，不注册 pend、不自旋。
只有确实要改事件时才用 `eventIntercept`。

| | 订阅 `eventOn` | 拦截 `eventIntercept` |
|---|---|---|
| 语义 | 只读观察 | 修改 / 取消 |
| 运行时 | 投递后**立即继续**（无 pend、无等待） | 注册 pend + 自旋等待 `event.complete` |
| 事件数据 | 不含 `_eventId` | 含 `_eventId` |
| 回写 | 无（类型上是 `Readonly`） | 应用 `applyMods` |
| 风险 | 不阻塞游戏线程 | 处理器慢/抛错会拖到事件超时（5s 兜底） |
| 典型场景 | 日志、统计、转发、状态同步 | 取消、改消息、MOTD、权限判定 |

> 同一事件可以同时有观察者与拦截者：**先投观察者（不等待），再处理拦截者（等待）**。
> `permissionCheck` 是请求/响应（handler 必须给出 `{ allowed }`），`eventOn('permissionCheck', …)` 仍走拦截路径。

## 并发事件处理

当多个插件订阅同一事件时，Yeow 支持串行（默认）和并发两种模式：

| 模式           | 行为                                           | runtime/config.yml 配置           |
| -------------- | ---------------------------------------------- | --------------------------------- |
| 串行           | 逐个发送事件给每个插件，等待一个完成再发下一个 | `concurrent-events: false`        |
| 并发（实验性） | 同时发送给所有订阅插件，等待最慢的完成         | `concurrent-events: true`（默认） |

并发模式下，每个插件使用独立的 callbackId，`CountDownLatch` 等待所有插件完成。事件数据对所有插件共享同一份快照。由于游戏操作通过调度器串行化，不会产生竞态。`cancelled` 合并策略：任一插件取消则取消。

## 事件数据

所有事件字段是基本类型（string/number/boolean/object），JS 端 yeow-api 的 `adaptEvent()` 自动包装：
- `player` UUID → `new Player(uuid)` 直接构造（**零往返**；`name` 首次访问时惰性同步获取并缓存）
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
// 自动模式（默认）
eventIntercept('blockBreak', (e) => {
    // ✅ e.player 已是 Player 对象（uuid 直接构造，零往返；name 首次访问惰性获取）
    const p = e.player;

    // ✅ 取消事件 — 即时生效
    e.cancelled = true;

    // ✅ 异步操作（事件已释放，但异步 API 调用不受影响）
    post('player.sendMessage', {...});
});

// async handler — 返回 Promise 即立即 complete
eventIntercept('blockBreak', async (e) => {
    e.cancelled = true;  // ✅ 同步段生效
    await someTask();    // 事件已结束，此后设值无效
    e.cancelled = false; // ❌ 不生效
});

// 手动模式 — 完全控制 complete 时机
eventIntercept('blockBreak', { manualRelease: true }, (e, complete) => {
    doAsyncCheck(result => {
        e.cancelled = result;
        complete({ cancelled: result });
    });
});
```

## 事件重入死锁（为什么同步 API 被移除）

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

> [!WARNING]
> 0.8.0 起 API 层**没有同步入口**（`*Sync`、同步属性读写、`call`/`callBatch` 均已移除），
> 因此这类自锁在正常插件代码里**写不出来**。唯一例外是**手写 `$send(...)` 的同步形态**（逃生门，
> 不受兼容承诺保护）——它与旧 `*Sync` 承担完全相同的风险。
>
> 事件内请使用异步 API（`await xxx()`）：异步操作不阻塞 JS 线程，事件可正常完成。
> 完整缘由与"试过哪些缓解手段仍不管用"见[为什么移除同步 API](sync-api-removal.md)。

## 事件处理模式选择

自动模式下，事件处理器返回 Promise 时立即释放事件。这意味着 async handler 中的 `await` 之后设置 `event.cancelled` 无效。

**但这不意味着 async handler 没有价值。** 绝大多数事件的用途是**触发逻辑**而非**修改结果**：

```
eventOn('playerJoin', async (e) => {
    // 查询数据库 → 发送欢迎消息 → 记录日志
    // 这些操作不需要阻塞主线程等待
    const msg = await db.getWelcome(e.player.uuid);
    e.player.sendMessage(msg);
    log.info(e.player.name + ' joined');
});
```

上面这个例子中，事件并不需要被取消，也不需要返回任何 mods。async handler 让插件自由使用异步 API，**不阻塞主线程自旋**。这正是推荐的做法：

| 场景                                     | 推荐模式                | 原因                                      |
| ---------------------------------------- | ----------------------- | ----------------------------------------- |
| 仅需触发逻辑（发消息、改数据、记录日志） | 自动模式 + async        | 不阻塞主线程，代码简洁                    |
| 需要同步决定结果（取消、修改死亡消息/MOTD 等）     | 自动模式 + 同步 handler | 直接赋值事件字段（或 return mods），`await` 前生效 |
| 需要异步获取数据后决定结果               | 手动模式 + `complete()` | 由用户控制 `$send('task', 'event.complete', {params:{eventId, mods}})` 时机 |

> **规则**：如果你的事件处理器逻辑不需要阻塞主线程等待结果，大胆使用 async。主线程自旋等待 JS 结果期间无法处理 tick、AI、物理等，长时间自旋会影响服务器性能。
