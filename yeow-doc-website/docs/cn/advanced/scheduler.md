# 调度器与任务

> 三级优先级调度器：时间片预算、自动降级、空闲自旋；异步 vs 同步、手动分片；开始执行游戏任务的时机（onLoad/onInit）。调度器内部机制（三级队列、自动降级算法、空队自旋）见下文「调度器设计」。

## 任务配置（TaskOptions）

所有走 task 通道的 API 方法（`player.sendMessage`、`world.setBlock` 等，含 Sync 变体）均可在**参数末尾**传入可选任务配置对象，透传给调度器：

```js
await player.sendMessage('Hello', { priority: 'high' });   // 高优先级
world.setBlockSync(0, 65, 0, 'stone', { priority: 'low' }); // 低优先级（Sync 同样支持）
registerCommand('back', {...}, { priority: 'low' });        // options 已被占用的方法用 taskOptions 第三参
```

`TaskOptions`：`{ priority?: 'high' | 'normal' | 'low' }`（未来可扩展）。属性访问器（`player.ping` 等）无法携带配置，请使用对应的方法形式。

## 异步 vs 同步

### 异步操作（默认 API）

```js
await player.sendMessage('Hello')
await world.setBlock(0, 65, 0, 'stone')
await entity.teleport(loc)
```

- 通过 `post()` → `$send` 的 async 路径提交
- 任务进入调度器队列，在未来的某个 tick 执行
- **不阻塞 JS 代码**，JS 线程可继续处理其他消息
- **受时间片预算约束**：如果当前 tick 的 HIGH/NORMAL 预算用尽，任务排队到下一 tick
- **跨插件统一调度**：所有插件的异步任务在同一调度器队列中按优先级执行
- 返回 `Promise`，通过回调机制在完成后 resolve

### 同步操作（Sync 后缀）

> [!IMPORTANT]
> **同步 API 将被移除**（API 层面；底层机制保留）。本节描述的是**现状**，用于理解调度器行为与为什么它会阻塞消息循环；
> 新代码请一律使用异步 API。缘由见[为什么移除同步 API](sync-api-removal.md)。

```js
player.sendMessageSync('Hello')
world.setBlockSync(0, 65, 0, 'stone')
entity.teleportSync(loc)
```

- 通过 `call()` → `$send` 的 sync 路径提交
- JS 线程阻塞在 `CompletableFuture.get(task-sync-timeout-ms)`（默认 10s，`plugins/Yeow/runtime/config.yml` 可配置）
- 优先级与异步一致：**默认 `normal`**（`priority: 'high'` / `'low'` 时按需覆盖；`call`/`post` 共用同一套解析——`RuntimeCore.parsePriority`）
- （`call`）会**阻塞 JS 线程**直到任务完成。阻塞期间，JS 线程无法处理其他消息，包括：

- **SYNC_CALLBACK**（事件）— 事件处理器无法执行
- **TAB_COMPLETE**（命令补全）— 补全请求无法响应
- **回调消息**（`post` 的结果）— 异步操作的 Promise 无法 resolve

如果事件或补全请求在同步操作执行期间发生，主线程（当前在 EventBridge 或 CommandTasks 中自旋等待）会持续自旋直到 JS 线程恢复。

少量调用同步 API 不会有问题，但是如果长时间同步操作（如大量循环 `setBlockSync`）会导致无法处理事件和补全请求。这在一般情况下没有问题，因为 JS 线程的阻塞不影响主线程。

但是一旦触发事件或补全请求，主线程长时间等待 JS 线程的返回结果，而这时 JS 线程正在长时间同步操作，事件循环无法被让出，补全请求和事件回调无法被处理，主线程等待直到超时，服务器报 "Can't keep up!"。

**推荐做法**：

> [!IMPORTANT]
> 下表中的"同步 API 无问题"**已不再成立**——同步 API 将被移除，且"少量是否安全"取决于调用点是否恰好构成等待环
> （环也可以由**第三方插件的订阅关系**构成，作者无法判断）。见[为什么移除同步 API](sync-api-removal.md)。

| 场景                                 | 方案                                                 |
| ------------------------------------ | ---------------------------------------------------- |
| 大量重复操作（如填充方块、批量操作） | 使用异步 API + `await`，让 JS 事件循环能处理其他消息 |
| 必须在单 tick 内完成的少量操作       | 同步 API 无问题（例如读取几个方块、获取玩家属性）    |
| 需要分批次执行的长任务               | 见下文"手动分片"                                     |

```js
// ✅ 推荐：异步循环，不阻塞事件循环
for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
            await world.setBlock(x, y, z, block);
        }
    }
}
```

### 手动分片

处理大量操作时，把它切成若干批、每批之间主动让出事件循环，避免长时间占用 JS 线程：

```js
const blocks = [...];  // 大量方块操作
const CHUNK = 100;
for (let i = 0; i < blocks.length; i += CHUNK) {
    // 每批内并发提交（可选）：Promise.all 让同一 tick 的任务一起进队列
    await Promise.all(
        blocks.slice(i, i + CHUNK).map(([x, y, z, block]) => world.setBlock(x, y, z, block)),
    );
    // 每批之间让出：事件、补全、其它回调都能在间隙被处理
    await new Promise((r) => setTimeout(r, 0));
}
console.log('Done!');
```

> **不要用同步 API 做分片**：`setBlockSync` 在批内仍然是阻塞调用，批次之间让出并不能消除"同步段内不处理任何消息"这一点。
> 需要批量的吞吐时用 [`postBatch`](#批量任务)（异步批量）。

每处理一批后主动让出事件循环，事件和补全请求可在间隙处理。

### 同步操作的约束

同步调用会阻塞 JS 线程，期间无法处理事件、补全请求和其他回调——**与调用位置无关，也不分"少量"与"大量"**：

- 事件处理器无法执行 → 主线程自旋等待直到超时（服务器报 "Can't keep up!"）
- 补全请求无法响应 → 玩家输入命令卡顿
- 异步操作的回调无法 resolve → Promise 挂起
- 若该操作触发了**本插件订阅的**事件（如 `teleportSync` → `playerTeleport`），事件必须由**这条正被阻塞的线程**处理 ⇒ 必然等到超时

需要大量操作时，优先异步 `await` 循环，或分批提交（见上文"手动分片"）。

### 批量任务（2026-08-13）

> [!IMPORTANT]
> `callBatch` 是**同步**批量，属于将被移除的同步入口；新代码请使用 `postBatch`（下面的 `callBatch` 示例仅作现状说明）。

需要**批量操作**（多个独立任务）时，可用批量 API 一次提交任务数组、一次取回结果——减少往返次数，适合依赖包封装自己的批量优化（如批量发物品、批量写方块、批量读取）：

```ts
import { callBatch, postBatch } from 'yeow-api';

// 同步批量：阻塞直到全部完成，返回结果数组（顺序对应；单个失败对应项为 {err}）
const [time, version, seed] = callBatch([
    { type: 'world.getTime', params: { world: 'world' } },
    { type: 'server.getVersion' },
    { type: 'world.getSeed', params: { world: 'world' } },
]);

// 异步批量：全部完成后 resolve 结果数组
await postBatch([
    { type: 'player.sendMessage', params: { uuid, message: 'A' } },
    { type: 'player.sendMessage', params: { uuid, message: 'B' } },
]);
```

- 任务逐个独立执行，**无原子性**（中间失败不中断后续）；单个任务失败对应项为 `{err}` 对象
- 每项可带 `priority`（`high`/`normal`/`low`）
- 批量提交**不改变任务语义**——仍是逐个经调度器执行，只是减少 JS↔运行时往返

### 选择建议

| 场景                                   | 推荐                                |
| -------------------------------------- | ----------------------------------- |
| 发送消息、广播、设置方块               | 异步（默认）                        |
| 读取数据（生命值、坐标、世界时间…）    | **异步**（`await p.getHealth()` / `await world.getTime()`）——`*Sync` 与同步属性访问器将被移除 |
| 事件处理器中取消/修改事件              | 直接赋值（`e.cancelled = true`、`e.deathMessage = …`）——在本地收集为回写载荷，**没有跨线程往返** |
| 命令执行器                             | 异步（`async executor`）            |
| 需要尽快完成的操作                     | 异步 + `priority: 'high'`（同步 API 将被移除） |
| 多个独立操作                           | 异步批量 `postBatch`（`callBatch` 将被移除） |
| 执行控制台命令                         | 异步优先（`await dispatchCommand`） |

> 同步 API 里唯一**没有**跨线程往返的是"事件字段赋值"——它不是游戏任务调用，只是把值收进回写载荷（`mods`），
> 在事件结束时由 `event.complete` 一次性交回。因此它在异步模型下**同样成立**，不需要替代方案。

## 调度器设计

Yeow 的调度器采用三级优先级队列 + 时间片预算 + 自动降级的架构，所有插件的游戏任务统一调度。

### 三级优先级队列

```
                ┌──────────────────┐
                │    HIGH Pool     │  ← 高优先级（`priority: 'high'`）
                ├──────────────────┤
                │   NORMAL Pool    │  ← 默认优先级（未指定 `priority` 时；`call`/`post` 都是这一档）
                ├──────────────────┤
                │     LOW Pool     │  ← 自动降级或手动指定 `low`
                └──────────────────┘
```

每个 tick 的执行流程：

```
tick() 每 50ms 被 Paper 系主线程调用:

  ① 第一轮（按预算比例分配）
     HIGH   50% 预算 → 用不完溢出给 NORMAL
     NORMAL 30% 预算 → 用不完溢出给 LOW
     LOW    20% 预算 → 不溢出，用完即止

  ② 贪婪阶段
     无视 tier 独立预算，按 HIGH → NORMAL → LOW 顺序
     尽可能多地执行，直到 deadline 耗尽或所有队列清空

  ③ 空闲自旋
     队列清空后，如果 deadline 还有剩余，进入自旋等待（默认 100μs）
     自旋期间不断检查三个队列，有新任务立即进入贪婪阶段执行
```

每个 tick 的总预算默认 20ms（`tick-budget-ms: 20`），由 `plugins/Yeow/runtime/config.yml` 配置。超过 deadline 的任务排队到下一 tick。

> **优先级参数**：API 层经 `TaskOptions` 传入（见上文「任务配置」）；底层 `call`/`post` 也接受旧式字符串优先级（`'high'` / `'normal'` / `'low'`）。

### 自动降级算法

自动降级防止高频 NORMAL 任务挤占其他任务的执行时间。

```
降级条件：
  NORMAL 任务提交时
  → 检查该 plugin:taskType 在最近 1 秒内的调用频率
  → 如果超过阈值（默认 200 次/秒），优先级降为 LOW

降级时机：
  任务在提交时（submitGameSync/submitGameAsync）检查频率，
  决定入队到 NORMAL 还是 LOW 池。
  一旦入队，执行时不再重新检查。

恢复：
  频率降低后，该 taskType 的 NORMAL 任务不再被降级，
  自然恢复到 NORMAL 池执行。
```

频率追踪器 `TaskFrequencyTracker` 采用滑动窗口算法：

```
1 秒 = 50 个时间槽，每槽 20ms

每次调用 NORMAL 任务时：
  ① 计算当前时间对应的时间槽索引
  ② 如果该槽已过期（>20ms 未更新），重置为 0
  ③ 递增该槽计数
  ④ 统计过去 1 秒内所有槽的总调用次数
  ⑤ 如果总次数 > 阈值（默认 200），返回 true（应降级）
```

滑动窗口的优点是：不保留历史数据，窗口大小固定为 1 秒，内存占用恒定（50 个 int + 50 个 long），计算快速且稳定。

### 空队额外等待机制

`idle-spin-us: 100`（最大等待时间，默认 100 微秒）解决以下场景：

```
JS 线程提交任务 → 主线程刚清完队列 ← 时间差 < 0.1ms
                          ↓
                  如果没有自旋，等待 50ms 到下一 tick
                  如果有自旋，100μs 内感知到新任务并立即执行
```

我们任务空队额外等待机制在绝大多数场景下，能够在保持服务器负载稳定的情况下，有效提升 Yeow 插件在某些常见情形下的资源利用效率（可达 500x）

例如：

```js
for(loc of locs){
  await world.setBlock(...loc, blockType);
}
```

如果没有空队额外等待机制，在 Yeow 调度器负载低时，上述代码的任务执行效率为（1 task/tick，20 task/s），引入空队额外等待机制后的任务执行效率可达（10000+ task/s）

### 同步调用

```
call('player.getPing', {uuid})
  → $send('task', 'player.getPing', {"uuid":"..."})
  → PluginThread: scheduler.submitGameSync(pld, future, priority, name)
  → future.get(10s) [JS 线程阻塞；超时可由 config 的 task-sync-timeout-ms 调整]
  → 主线程 tick(): 从对应优先级队列取出 → Tasks.execute()
  → future.complete(result) [JS 线程恢复]
```

### 异步调用

```
post('player.sendMessage', {...})
  → $send('task', '...', {..., cb:"cb_1"})
  → PluginThread: scheduler.submitGameAsync(pld, cbId, callback, priority, name)
  → 立即返回 [JS 线程不阻塞]
  → 主线程 tick(): 执行 → callback.accept(result)
    → queue.sendJs($hm(t="cb", p="cb_1", r=result))
  → 消息循环收到 → Promise resolve
```

### fs / http / assets

不走主线程，PluginThread 直接处理：

```
$send('fs', 'readFile', {"path":"config.json"})
  → PluginThread.handleFs() → java.nio.file
  → 同步返回

$send('assets', 'read', {"path":"assets/config.a1b2c3d4.yml"})
  → PluginThread.handleAssets() → ZipFile 读取 JAR 内对应 entry
  → 同步返回
```

路径安全：所有文件操作限制在 `plugins/<插件名>/` 下，`resolvePath()` 拦截 `../` 穿越。

**资源命名空间**：构建时每个依赖项（主项目与满足条件的 npm 包）的 `assets/` 分配唯一命名空间 id，内容原样复制到 JAR `assets/<id>/`（不哈希改名，相对引用永远有效）。JS 侧应始终通过 `getAssetsPath()`（来自 `yeow-dev`）获取路径，而非硬编码。详见 [Assets API](/api/assets)。
