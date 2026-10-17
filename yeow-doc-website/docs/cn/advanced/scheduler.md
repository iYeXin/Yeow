# 调度器与任务

> 三级优先级调度器：时间片预算、自动降级、空闲自旋；全异步 API、手动分片；开始执行游戏任务的时机（onLoad/onInit）。调度器内部机制（三级队列、自动降级算法、空队自旋）见下文「调度器设计」。

## 任务配置（TaskOptions）

所有走 task 通道的 API 方法（`player.sendMessage`、`world.setBlock` 等）均可在**参数末尾**传入可选任务配置对象，透传给调度器：

```js
await player.sendMessage('Hello', { priority: 'high' });   // 高优先级
registerCommand('back', {...}, { priority: 'low' });        // options 已被占用的方法用 taskOptions 第三参
```

`TaskOptions`：`{ priority?: 'high' | 'normal' | 'low' }`（未来可扩展）。属性访问器（`player.ping` 等）无法携带配置，请使用对应的方法形式。

## 异步任务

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

### 同步机制（仅内部实现，不是 API）

0.8.0 起 **API 层不再有任何同步入口**——没有 `*Sync` 方法、没有同步属性读写。
底层"同步请求/响应"机制仍保留在运行时内部（框架自身的控制帧使用），但**不暴露**给插件：
插件能写出的唯一同步形态是手写 `$send(channel, t, p)`（逃生门，不受兼容承诺保护）。

为什么删掉它（哪些等待环无法修复、试过哪些缓解手段）见[为什么移除同步 API](sync-api-removal.md)。

**实践口径**：

| 场景 | 方案 |
| --- | --- |
| 大量重复操作（填充方块、批量操作） | `await` 循环或 `postBatch` |
| 需要一次读多个字段 | `await x.snap()`（只读快照） |
| 需要在单 tick 内完成 | 用**单个**任务表达（一块一块 `await`），不要指望"同步块" |
| 事件处理器里取消/修改事件 | 直接赋值（`e.cancelled = true`）——本地收集，无跨线程往返 |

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

### 批量任务（2026-08-13）

需要**批量操作**（多个独立任务）时，用 `postBatch` 一次提交任务数组、一次拿到结果——
减少往返次数，适合封装自己的批量优化（如批量发物品、批量写方块、批量读取）：

```ts
import { postBatch } from 'yeow-api';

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
| 读取数据（生命值、坐标、世界时间…）    | `await p.getHealth()` / `await world.getTime()`；多字段用 `await p.snap()` |
| 事件处理器中取消/修改事件              | 直接赋值（`e.cancelled = true`、`e.deathMessage = …`）——在本地收集为回写载荷，**没有跨线程往返** |
| 命令执行器                             | 异步（`async executor`）            |
| 需要尽快完成的操作                     | 异步 + `priority: 'high'`          |
| 多个独立操作                           | 异步批量 `postBatch`                |
| 执行控制台命令                         | `await dispatchCommand(...)`        |

> 事件字段赋值不是游戏任务调用——它只是把值收进回写载荷（`mods`），由 `event.complete` 在事件结束时
> 一次性交回。因此它天然属于"本地操作"，不需要替代方案。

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

### 同步机制（内部）

```
$send('task', 'player.getPing', { params, /* 无 cb */ })
  → PluginThread: scheduler.submitGameSync(taskId, …, future)
  → future.get(task-sync-timeout-ms) [JS 线程阻塞]
  → 游戏线程 tick(): 从对应优先级队列取出 → Tasks.execute()
  → future.complete(result) [JS 线程恢复]
```

> **不是插件 API**：`*Sync` 方法与同步访问器已移除（见[为什么移除同步 API](sync-api-removal.md)）。
> 该路径仅由框架自身的控制帧与手写 `$send` 的逃生门使用。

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
