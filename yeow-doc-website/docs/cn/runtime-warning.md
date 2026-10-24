# 运行时警告指南

Yeow 内建**预警引擎**（默认启用，`profile.warnings-enabled: true`），以每秒一次的窗口聚合检测异常行为，在控制台输出**双语警告**（中英文），帮助开发者和服主快速定位性能问题。同类告警**最多提醒 3 次并附带计数**（见[提醒与计数机制](#提醒与计数机制三次提醒)）。

> **所有警告都不是致命错误**，不会导致服务器崩溃。如果你不是对应插件的开发者，可以忽略它们。

> **输出样式**：告警为**上下两条彩色分隔线**（严重=红 / 警告=黄 / 提示=蓝）包裹的紧凑段落，以适配不同宽度的终端。

![告警输出示例](assets/warning-log.png)

---

## 调度语义（理解告警的前提）

三级调度队列的语义不同，检测与告警**只针对实时队列**：

| 队列              | 承载                                     |         允许积压？         |
| ----------------- | ---------------------------------------- | :------------------------: |
| **HIGH / NORMAL** | 实时性与交互响应（命令、事件、异步 API） | ❌ **不应积压**——积压即问题 |
| **LOW**           | 大批量重复任务（自动降级/手动指定 low）  |  ✅ **允许积压与延迟完成**  |

因此：所有"积压/饱和"类告警只统计 HIGH/NORMAL；LOW 队列的积压与延迟是设计语义，不告警、不计入健康评分。

---

## 告警类型

| code                  | 严重程度 | 触发条件                                     | 数据来源  |
| --------------------- | -------- | -------------------------------------------- | --------- |
| `heartbeat.timeout`   | 警告 🟡   | JS 线程单次心跳往返 >200ms                   | 心跳 ping |
| `plugin.hung`         | 严重 🔴   | JS 线程 >30s 持续无响应                      | 心跳 ping |
| `event.slow`          | 警告 🟡   | 事件响应 >**2s**（未超时）                   | 事件桥    |
| `event.timeout`       | 警告 🟡   | 事件等待超时（**5s**，已强制释放）           | 事件桥    |
| `tab.slow`            | 警告 🟡   | 补全响应 >**500ms**（未超时）                | 命令桥    |
| `tab.timeout`         | 警告 🟡   | 补全等待超时（1s，已返回空列表）             | 命令桥    |
| `budget.congested`    | 警告 🟡   | 最近 40 tick 中 HIGH/NORMAL 积压 ≥ **35** 次 | 调度器    |
| `budget.restored`     | 提示 🔵   | 连续 40 tick 无积压，预算恢复                | 调度器    |
| `scheduler.saturated` | 警告 🟡   | HIGH/NORMAL 执行占 tick 时长 >**80%**        | 调度器    |

> 插件侧的**用法告警**（如 `event.write-after-release`）由 yeow-api 自动检测、经 `debug` 通道上报，
> 打印为 `[插件名] JS Warning: … [code]` 行（不走上面这套窗口/计数机制），详见 [Debug 通道](specifications/message/debug.md)。

### 事件 2s 警告 vs 5s 超时（设计语义）

- **2s（`event.slow`）**：阻塞主线程 2 秒已不可容忍——即使事件最终完成，玩家交互与 TPS 已经受损，**开发者必须重视**
- **5s（`event.timeout`）**：运行时的等待上限，达到后事件被强制释放（此前的取消/修改不生效）

两者独立告警：慢但完成 → `event.slow`；超时 → `event.timeout`。

---

## 各类告警详解

### heartbeat timeout（心跳超时）

**检测机制：** Yeow 每秒向每个插件 JS 线程发送一次心跳 ping。以下任一情况触发：
- **无任何响应**——ping 发出后窗口内没有收到 pong（死循环、长阻塞）
- **响应缓慢**——单次往返超过 200ms

> **虚拟插件（Worker）默认不触发本告警**：Worker 通常承载计算密集型任务，长时间占用 JS 线程不响应心跳属预期行为（`plugin.hung` 仍按原逻辑检测）。

**含义：** 插件 JS 线程暂时性阻塞（无响应场景下最快 1-2 秒即可检出；持续 30s 将升级为 `plugin.hung`）。可能原因：
- 较长的同步循环（如遍历大量区块设置方块）
- 同步 IO 操作阻塞了事件循环
- 大量消息积压

**解决方案：**
1. 检查长时间同步循环 → 改用异步操作
2. 检查同步网络/文件 IO → 使用异步 API

### event slow / event timeout（事件响应慢 / 超时）

**检测机制：** 事件处理器单次响应 >2s → `event.slow`；等待 >5s 被强制释放 → `event.timeout`。

**含义：** 事件处理逻辑阻塞了主线程。主线程自旋等待 JS 结果期间无法执行其他任务。

**解决方案：**
1. 只观察、不改事件 → 用 `event.subscribe`（运行时**完全不等待**，怎么做重活都不会拖住事件桥）
2. 必须改事件 → `event.on` 的 handler **只做同步段的工作**；耗时逻辑放到返回的 Promise 里
   （返回 Promise 即立即归还事件），确需"异步查完再决定"用 `event.manual`

```js
// ❌ event.on 的同步段里做重活：事件桥要等它跑完 → event.slow
eventOn('playerJoin', (e) => {
    const data = heavySyncCalculation(); // 耗时 3s → event.slow
    e.player.sendMessage(data);
});

// ✅ 只读观察：用 event.subscribe，运行时不等待
eventSubscribe('playerJoin', async (e) => {
    const data = await heavyCalculation();   // 不阻塞事件桥
    await e.player.sendMessage(data);
});

// ✅ 必须改事件：同步段立即归还，重活放到 await 之后
eventOn('playerJoin', (e) => {
    e.joinMessage = '<green>欢迎！</green>';
    return (async () => { await heavyWork(); })();   // 事件已归还
});
```

### tab slow / tab timeout（补全响应慢 / 超时）

**检测机制：** 补全回调 >500ms → `tab.slow`；等待 >1s → `tab.timeout`（返回空列表）。

**含义：** 补全器耗时过长，玩家输入命令时卡顿。

**解决方案：** 优化 completer；对结果做缓存。

### plugin thread hung（插件线程挂起）

**检测机制：** 连续 >30s 无任何心跳响应。

**含义：** JS 线程陷入**死循环 / 死锁 / 完全阻塞**，插件功能完全停止。

发生挂起时，运行时按[卸载与强制终止](specifications/runtime/index.md#卸载与强制终止)处理（优先优雅卸载，失败则受控强制终止）：**优雅退出**（等待 `unloadDone`）→ 超时 → **强制终止**（不可捕获中断 + 宽恕期）→ **遗弃并隔离**（需要重载则新建执行单元）。

> 清理逻辑请放在 `onUnload`——强制终止不可捕获，JS 的 `catch` / `finally` 不保证执行。

**解决方案：** 排查 `onLoad` / `onInit` 中无出口的 `while(true)`；避免灾难性回溯正则与超大 JSON；繁重计算转移到原生服务；`/yeow reload` 或重启服务器。

### budget.congested / budget.restored（实时队列积压）

**检测机制：** 最近 40 tick 中 HIGH/NORMAL 队列出现积压的次数 ≥35（滑动窗口，`backlog-threshold`）。

**含义：** 任务提交速度超过处理能力，实时交互受损。Paper 上运行时将自动扩容 tick 预算（见[动态扩容](#动态扩容)）；积压清除后恢复并提示。

> **Folia：没有动态扩容。** `BudgetScaler` 是 Paper 独有实现；Folia 的 `folia.tick-budget-ms` 是每 50ms 窗口内调度器活跃物理时间的**固定**上限，积压只说明提交速度超过了区域并行处理能力。告警判据（HIGH/NORMAL 积压 tick 数）与 Paper 同口径。

> **LOW 批量队列不计入**——大批量重复任务允许积压与延迟。

> **建议**：如果操作很重（例如触发区块生成），建议手动声明**低优先级**——所有走 task 通道的 API 方法均支持末尾任务配置 `{ priority: 'low' }`（如 `await world.getChunkAt(x, z, { priority: 'low' })`），把重任务放进 LOW 队列，避免挤占实时交互、触发本告警。详见 [进阶知识 - 优先级参数](advanced.md#优先级参数)。

### scheduler.saturated（调度饱和）

**检测机制：** 窗口内 HIGH/NORMAL 执行时间占 tick 总时长 >80%。

**含义：** 实时调度接近吃满，LOW 批量任务将被无限期推迟，交互响应下降。

> **仅 Paper。** 该比值的分母是 tick 预算的**墙钟占用**（HIGH+NORMAL 耗时为子集，比值 ≤100% 有明确含义）。
> Folia 没有全局 tick 循环，同一字段是**跨区域任务执行时间合计**（并行重叠重复计入、含 LOW，可远超 20ms），
> 比值退化为「实时任务占总任务时间比」——纯实时负载即使每秒只跑几毫秒也会接近 100%。因此 **Folia 上不启用
> 本告警**，饱和信号以 `budget.congested`（队列积压）为准。

---

## 配置

所有阈值与策略在 `plugins/Yeow/runtime/config.yml` 中配置：

```yaml
profile:
  warnings-enabled: true            # 预警引擎（默认开启；与全量分析独立）
  warn-cooldown-seconds: 1800       # 提醒窗口（30min）；窗口内最多提醒 warn-max-prints 次
  warn-max-prints: 3                # 同一 (code, 插件) 每个窗口的输出上限；超出后只计数（0 = 从不输出）
  latency-warn-threshold-ms: 200    # 心跳超时阈值（ms）
  event-slow-threshold-ms: 2000     # 事件响应警告阈值（ms；超时仍为 5000）
  tab-slow-threshold-ms: 500        # 补全响应警告阈值（ms；超时仍为 1000）
  callback-timeout-event-ms: 5000   # 事件回调等待上限（ms，运行时生效）
  callback-timeout-tabcomplete-ms: 1000 # 补全等待上限（ms，运行时生效）
  suspend-warn-seconds: 30          # 插件挂起检测阈值（s）
  backlog-threshold: 35             # 扩容信号：40 tick 中积压次数阈值
  backlog-window-ticks: 40          # 积压统计窗口
  scheduler-saturation-pct: 80      # 调度饱和告警百分比（仅 Paper；Folia 无全局 tick，见上文）
```

> `callback-timeout-*` 是**运行时行为**（事件桥/命令桥实际等待的上限）；`*-slow-threshold-*` 是**告警阈值**（更早预警，但不影响行为）。

---

## 提醒与计数机制（三次提醒）

统计与节流按 **(告警 code, 插件)** 粒度；`warn-cooldown-seconds` 是**提醒窗口**（默认 1800s = 30 分钟）：

- **窗口内最多提醒 `warn-max-prints` 次（默认 3）**，每次输出都附带累计触发次数：
  `提醒 2/3：30 分钟窗口内已触发 5 次`；
- **超出上限后只计数、不再输出**（避免刷屏）；第 3 次输出会注明"已达上限，此后只计数不再输出"；
- **下一个窗口的首次输出附带上一窗口的合计**：
  `上轮：30 分钟内触发 90 次（其中 87 次未输出）`——这是"被静默掉的次数"唯一的出口，
  因此持续高频触发时窗口也会**按自身时长**每 30 分钟滚动一次；
- **连续一个窗口（默认 30 分钟）没有再次触发 → 计数归零**（"安静即恢复"，不留历史）；
- 不同插件、不同 code 互不影响（同一插件的 `event.slow` 与 `event.timeout` 各自计数）；
- 同一窗口内同一 key 的多条告警（如同一插件的多个事件类型）**合并为一次触发**，
  只在统计里体现条数（`本窗口同类告警 N 条`），不会一次烧光提醒额度。

> 把 `warn-max-prints` 设为 `0` 可完全静默告警输出（仍然计数，可在下一个窗口的合计里看到真实频率）。

告警框示例（第 2 次提醒、本窗口合并了 2 条同类告警）：

```text
  [Yeow] event.slow · event response slow  - my-plugin
  提醒 2/3：30 分钟窗口内已触发 5 次；本窗口同类告警 2 条。
  事件 blockBreak 单次响应最长 2500ms（警告阈值 2000ms，超时 5000ms）。
  ...
```

---

## 动态扩容

**运行时组件**（独立于预警引擎）自动调节 tick 预算，默认启用：

- **扩容信号**：最近 40 tick 中 HIGH/NORMAL 积压 ≥35 次（`backlog-threshold`）→ 预算 ×1.3（指数叠加，上限 3.0x）
- **降级**：连续 40 tick 无积压 → 逐级 ÷1.3 回落至基准
- **达限**：达到上限仍在积压 → 输出严重警告

```yaml
profile:
  scaler:
    enabled: true              # 是否启用动态扩容
    expansion-factor: 1.3      # 每次扩容倍数
    max-multiplier: 3.0        # 最大扩容上限（3x = 60ms/tick）
```

---

## 全量分析（profile.enabled）

`/yeow profile` 与 `/yeow track` 需要 `profile.enabled: true`（默认关闭，避免逐任务采集开销）。开启后：
- 逐任务/逐插件时间分解、任务热力图
- `/yeow profile` 输出健康评分 + 实时/批量队列指标 + 各插件分解，并保存详细报告文件
- `/yeow track <plugin> <秒>` 单插件深度追踪

预警引擎不依赖此开关。

---

## 常见问答

### Q: 心跳超时 200ms 很严格，应该放宽吗？

200ms 是合理的：异步 IO 与异步 API 不影响心跳响应。若确定无问题，可以忽略这类提醒（每个窗口最多 3 条，附带的计数会告诉你真实频率），或调大 `latency-warn-threshold-ms`。

### Q: 事件 2s 警告是不是太严格？

这是有意设计：阻塞主线程 2s 已足以造成可感知卡顿。`event.slow` 只是提醒，不会强制释放事件；只有 5s 超时才会。若插件确有合理的长任务，应改用 async handler 释放主线程，而不是放宽阈值。

### Q: LOW 队列积压会告警吗？

不会。LOW 队列承载大批量重复任务，允许积压与延迟完成——这是设计语义。若 LOW 任务长期不执行，请检查实时队列是否饱和（`scheduler.saturated`）。

### Q: 插件线程挂起后会自动恢复吗？

通常不会——死循环不会自行退出。运行时按[卸载与强制终止](specifications/runtime/index.md#卸载与强制终止)处理：优雅退出 → 超时 → 不可捕获中断 + 宽恕期 → 遗弃并隔离（需要重载则新建执行单元）。纯 JS 死循环会被中断中止；卡在**不可中断的原生运算**（灾难性回溯正则、超大 JSON 等）则可能只能等待其返回（遗弃为临时，返回后自毁回收）。开发环境可热更新；生产环境 `/yeow reload` 或重启服务器。

### Q: 如何完全关闭某类告警？

设置 `profile.warnings-enabled: false` 关闭整个预警引擎（全量分析不受影响）；或调大对应阈值间接禁用。

---

## 更多信息

- [入门指南](getting-started.md) — 基本用法
- [进阶知识](advanced.md) — 架构和线程模型
- [CLI 参考](cli.md) — 命令用法
