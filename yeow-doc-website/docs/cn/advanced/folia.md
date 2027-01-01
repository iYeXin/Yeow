# Folia 支持（实验性）

> **状态：实验性。** 核心链路（调度器 / 任务 / 事件 / 命令 / 定时器 / PDC / 文本 / 权限）已在 Folia 实机验证。
> 任务与事件与 Paper 全对齐，但 Folia 的**区域化多线程**决定了少数行为无法对齐：**上游确实不具备的能力**
> （如创建全局记分板目标）在 e2e 里记为 skipped，**行为层面**的差异仍然如实失败——不做特判、不做降级放行，
> 见[已知差异](#已知差异)。

## 环境要求与服务端支持范围

运行时与服务器环境有硬性要求，且实测支持范围是分级的（下表）。低于要求的环境**不会被静默降级**——插件会明确报错。

**支持范围（多版本矩阵实测，2026-09-26）：**

| Minecraft               | 结论                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| **1.21.1 / 1.21.4**     | ✅ 全绿（Paper 与 Folia 均验证）                                                                            |
| 1.18.2 / 1.19.4 / 1.20.4 | ⚠️ 部分可用：服务器与运行时均可加载（降级到 Java 17 目标后重映射器已能读取）；1.20.4 实测 111 passed / 8 failed（失败项均为假客户端动作未被服务端应用），1.18.2/1.19.4 另有运行时 `Registry.*` 常量兼容问题待修 |
| 1.21.8                  | ⚠️ 服务端加载正常，但假客户端动作未被接受（疑似 1.21.6+ 的输入/加载时序差异），如实报红                       |
| 26.1 / 26.2             | n/a（上游未发布 / 客户端协议数据缺失）                                                                      |

> **Java 17+ 是硬要求**：运行时、模板与 JNI 桥均以 Java 17 目标编译（class file 61），因此旧版 Paper（1.18–1.20）
> 的插件重映射器也能读取。服务器自身的版本要求不变（例如 1.18 需要 Java 17+）；低于 Java 17 会以
> `UnsupportedClassVersionError` 拒绝加载。

## 实验性说明

Folia 是 Paper 的分支，核心差异是**区域化多线程**（regionized multithreading）：没有全局主线程，世界按区块划分区域（region），每个 region 由独立线程并行 tick。这直接冲击了 Yeow 原本建立在"单主线程"上的同步桥模型，因此 Folia 支持是一个**独立的运行时实现**，而非对 Paper 运行的适配。
> **⚠️ 不要使用同步 API（任何位置）。** 同步调用会阻塞插件唯一的 JS 线程，而它**自己触发的事件**必须由这条线程处理 ⇒
> **自锁到 5s 超时**。详见下文 [同步调用警告](#sync-api-warning)。

覆盖范围：

| 类别            | 覆盖                                                                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 世界            | 方块读写（含 BlockData 状态）、时间/天气/难度/规则（全局状态写入自动路由全局线程）、生成点、生物群系、光照、实体查询/生成、掉落/闪电/爆炸/音效/粒子/区块快照 |
| 玩家            | 属性/位置/传送/消息（MiniMessage）/Title/ActionBar/音效/物品/资源包/权限（含 onPermissionCheck 检查器）等 40+ 操作                                 |
| 实体            | 属性/自定义名/生命值/发光/无敌/静默/重力/边界盒/乘客/载具/药水效果                                                                                |
| 数据            | PDC（实体/方块/世界）、Material 注册表查询与静态判断                                                                                             |
| 事件            | Bukkit 事件全对齐（玩家/实体/方块/库存/服务器类）+ 权限检查（`onPermissionCheck`） 生态钩子                                                                     |
| 命令            | 注册/注销/执行/Tab 补全（权限节点注册 PermissionDefault）                                                                                          |
| Inventory/杂项  | 统一 Inventory（玩家物品栏 / 容器方块 / 自定义箱子界面）、BossBar、Scoreboard（创建受限，见下）、Recipe、Advancement                                 |
| 运行时          | 热重载（dev WS）、定时器、fs/http/assets/service 通道（core 自带）                                                                                |

## Folia 下 Yeow 的架构

### 分层

```
yeow-runtime/jvm/
├── core/    平台无关引擎（QuickJS、消息桥、插件生命周期、TaskScheduler 契约）——Paper/Folia 共用
├── paper/   Paper 平台实现（PaperScheduler：主线程每 tick 直接消费三级池，无独立调度线程）
└── folia/   Folia 平台实现（FoliaScheduler + FoliaTasks + 事件/命令桥，独立编写，不与 Paper 共享）
```

引擎（插件加载、JS 线程、消息通道、Service、Profile、权限模型）在 core，两平台零差异；平台差异全部收敛在**调度器**与**任务执行器**。

### Folia 环境的约束（为什么架构长这样）

Folia 的区域化多线程是一个巨大的成就，但正由于其内部实现的复杂程度，Folia 能够稳定对上层暴露的并发原语相当匮乏——理解下面四条约束，才能理解 Yeow 调度器为什么是"自己的队列 + 自己的预算 + 自己的超时，Folia 只当传输层"：

1. **区域线程是不稳定的**：region 与线程的绑定不是契约——区域可动态加载/卸载，线程池可重排。**不能假设"区域 X = 线程 Y"持续成立**。因此驻留标记每次 cycle 启动都要重新解析（`runCycleOn`），不能缓存线程引用
2. **线程是无法标识的**：API 不提供"拿到某任务将运行的线程"。**身份判断只能靠归属查询**（`isOwnedByCurrentRegion`），不能靠线程名/id 比较
3. **调度队列是无法侵入的**：每个 region 调度器内部的待执行队列是黑盒——不能窥探、计数，也无法判断"任务是否已入队/何时执行"。**Yeow 必须自持全部任务池**（高/普通/低三级）
4. **`Scheduler.run` 投递后的控制是有限的**：无法拦截入队、无法观察完成（region 调度器**没有** retired/完成回调）、无法设置优先级；投递后仅剩句柄级控制（`cancel()` / `getExecutionState()`），且任务可能**静默永不执行**（世界卸载/区域停摆）

**Yeow 的弥补方式**（这是 Folia 实现的复杂度所在）：

- **自持队列 + 三级优先级 + 预算 + 迁移**：Folia 只当传输层；
- **任务 id + in-flight 表**：每次投递登记条目（任务本体、目标 marker、插件、共享完成开关、投递守卫），使"已投出去的任务"重新变得**可观察、可裁决、可回收**；
- **5s 超时兜底**：所有等待都以超时封顶，构造上无死锁；
- **in-flight 回收**：事件触发时把本插件"已投递、尚未开始执行"的任务抢回来自己执行——见[事件模式](#事件补全模式临时调度器--in-flight-回收)。

### 可用的原语

| 原语                                                                                  | 用途                                                                                     |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `Bukkit.isOwnedByCurrentRegion(目标)`                                                  | 归属查询（核心）——`ownedHere` 的基础                                                     |
| 目标区域的 Scheduler（`entity.getScheduler()` / `getRegionScheduler()` / `getGlobalRegionScheduler()`） | 投递通道（核心）——`getScheduler` 闭包的基础                                              |
| `Bukkit.isGlobalTickThread()`                                                          | 归属查询扩展——GLOBAL 任务在全局瞬态下就地执行                                             |
| `ScheduledTask.cancel()`                                                               | 句柄控制扩展——**仅**用于超时兜底/卸载时的"尽力而为"幽灵执行防护；**回收机制不依赖它**      |
| `getGlobalRegionScheduler().runAtFixedRate`                                            | 周期任务扩展——每 tick 定时任务三合一：预算尽重启 / 看门狗（1s 活性）/ 在途投递超时粗粒度扫描 |

Yeow 调度器仅依赖这些原语，自己补齐队列、优先级、预算、迁移、**任务 id 与 in-flight 表**、超时与回收。

### 调度模型：非阻塞调度器 + 区域驻留

Folia 没有"主线程"可供自旋，Yeow 的同步桥（JS 同步调用要等游戏线程结果）必须重新设计。Folia 调度器遵循以下原则：

- **调度器不是独立线程**：它"驻留"（借宿）在某个 region 的线程上，以**调度循环**（dispatch cycle）的形式运行——循环本身作为任务投递到驻留区域的线程，在区域线程的间隙里消费任务队列
- **非阻塞投递**：调度循环取到任务后**立即投递**（目标在驻留区域 → 就地执行；在其他 region → 经 Folia 调度器异步投递），**绝不等待任务结果**——任务完成时由目标线程回调通知（完成 future、唤醒调度器）。因此多个任务可同时在多个 region **并行执行**（并发上限受 in-flight 限制）
- **JS 同步语义保持**：插件 JS 线程仍在 `future.get` 上等待结果——等待发生在 **JS 线程**，不占用调度器

#### 任务类型三函数契约

调度器**对任务类型零认知**——每个任务类型（按家族共享实现）只提供三件事（内聚在 `FoliaTasks`）：

| 函数                   | 作用             | 说明                                                                                                                                                               |
| ---------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ownedHere(params)`    | 当前线程归属判断 | **直接基于原始参数判定**（不经 key 反推）；调度器据此决定就地执行还是投递                                                                                          |
| `getScheduler(params)` | 目标调度句柄     | `DispatchTarget{ marker, run }`：marker 为纯字符串驻留标记（任意线程可计算）；run 为**惰性调度闭包**（构造零 Bukkit 调用，投递时才在全局线程解析实体并调度到目标） |
| `execute(params)`      | 任务本体         | 与 Paper 侧任务实现对应                                                                                                                                            |

> 投递闭包被执行前会先过**投递守卫**（见下）：被回收的任务醒来即返回，不会执行第二次。

#### 调度循环（dispatch cycle）

```
驻留区域 X 的线程上运行调度循环:
  队列非空 → 持续处理:
    ├─ 事件/补全模式激活 → 退出（事件线程接管，并先做 in-flight 回收）
    ├─ in-flight 任务数 ≥ 上限(默认 100) → 退出（任务完成回调唤醒）
    ├─ 预算尽（物理时间）→ 退出（保持占位，每 tick 定时任务在下一个 tick 边界重启）
    ├─ 取任务 → ownedHere(params) 为真（或 GLOBAL 任务且已在全局线程）→ 就地执行（微秒级，不占 in-flight）
    │          否则 → B 路径：getScheduler().run 投递（登记 in-flight 条目；GLOBAL 投全局，不参与迁移统计）
    └─ 连续 `migration-threshold` 个非本区域任务 → 让出驻留标记（等待被抢占）
  队列空 → 阻塞等待 `folia.scheduler-idle-wait-us`（默认 2000us）新任务进入，仍空才退出（submit 提前唤醒）
```

> **空闲等待是 park 而非忙等**：队列空时调度循环在 `cycleLock` 上**阻塞**（`Object.wait`），
> 新任务/任务完成/事件模式结束经 `wake()` `notifyAll` 提前唤醒。此等待覆盖的是**净开销**——JS 线程
> 的往返间隙（complete → JS 唤醒 → 循环体 → submit），常规实测**通常 < 50µs**；region 线程满核饱和时
> OS 唤醒延迟可能升至 100µs~ms 级，属偶发峰值。不采用忙等：忙等的微秒级优势只在低负载存在，饱和时
> 与 park 差距消失，却持续占用一整个核心。实际阻塞时长受 OS 定时器粒度影响（Windows ~1-15.6ms）可能
> 略超设定值——仍空即退出，仅周期尾一次。
> **注意：此等待只覆盖"cycle 存活期间的迭代间隙"；JS 线程自身的 OS 唤醒延迟不受此参数控制。**

- **for await 模式的优化**：插件循环里连续同步调用（`for (..) await e.player.xxx`）的目标都在玩家所在 region——调度器驻留该区域后，任务**就地执行**（跳过 region scheduler 排队），循环迭代从"每个任务等一个 tick（~50ms）"降为微秒级。实测（本机，**含 tick 的插件感知总延迟**）：30 次 setBlock 循环 2-6ms（0.1-0.2ms/次）；400 次无间隙持续循环 83-89ms（0.2ms/次）
- **预算（物理时间）**：每 50ms 窗口内，调度器活跃的物理时间超过预算（`folia.tick-budget-ms`，默认 20ms）即停止投递，任务暂存队列，窗口滚动后恢复。**预算计物理流逝而非各任务耗时累加**——多区域并行时累加会虚增预算。预算尽时 cycle 保持占位，由每 tick 定时任务在下一个 tick 边界重启——持续负载下同步调用可能有单次 ≤30ms 抖动，属预算模型固有。**单任务可超支预算**（预算只在任务间检查）
- **in-flight 上限**：同时投递未完成的任务数不超过配置上限（`folia.max-inflight`，默认 100），防止无界投递压垮区域
- **投递超时兜底**：B 路径投递记入在途注册表，由每 tick 周期任务**粗粒度扫描**（每 1s）——5s 未完成则**先 `cancel()` 取消目标任务**（防幽灵执行；已完成/已执行/已回收的 cancel 为 no-op），再补错误并回收 in-flight。**已被回收的条目不参与超时判定**（责任已转移）
- **看门狗**：cycle 应运行但超 1s 无活动（启动投递被静默丢弃等）→ 强制重启（长任务误触发无害——恢复投递与在跑 cycle 同一线程串行）
- **优先级**：取件唯一规则 = **始终优先更高优先级**（HIGH → NORMAL → LOW，各池 FIFO）；LOW 不被饿死由**提交时自动降级**保证（滑动窗口：某任务类型 NORMAL 调用频率超过 `demote-threshold`（默认 200 次/秒）即降为 LOW，回落后自然恢复）

> **配置归属**：`folia.scheduler-idle-wait-us`、`folia.tick-budget-ms`、`folia.max-inflight`、
> `folia.migration-threshold` 统一放在 `config.yml` 的 `folia:` section。

#### 迁移机制

调度器驻留区域由**热点**决定，迁移基于**让出 + 抢占**：

1. **让出**：调度循环在驻留区域连续遇到 `folia.migration-threshold` 个（默认 2）**非本区域任务**（GLOBAL 不参与）→ 把驻留标记置为"无主"，但**不主动让位**——当前循环继续留在原区域处理（本区域任务仍就地执行）
2. **抢占**：无主状态下，下一个任务（A/B 路径都尝试）执行前**抢占驻留标记**——热点跟随最近任务的目标；被抢占后，cycle 在预算尽/空闲退出重启时经 `runCycleOn` 锚定到新标记（解析失败会清掉过期标记：实体下线/世界卸载后自动释放）

> **迁移阈值调优**：**调高**在复杂环境（多人/多插件、热点在区域间频繁摆动）下更稳定，但**热点迁移延迟增大**；默认 2，不建议过高。

#### 事件/补全模式：临时调度器 + in-flight 回收

事件触发（或命令补全请求）时：

- **通用调度器暂停**：调度循环在事件活跃期间退出，计数归零后恢复
- **触发事件的 region 线程成为临时调度器**：自旋消费任务队列，**只取本事件派发插件的任务**（插件名过滤，不解析归属）。设计依据：事件与（区域, 插件集）一一对应，多事件并发时按插件**天然分流**、互不争抢；**不迁移**
- **★ in-flight 回收（治本手段）**：进入事件模式后**立即**把该插件"已投递、尚未开始执行"的任务**抢回来自己执行**
- **事件/补全之间不互斥**：多个事件可在不同 region 同时处理
- **每轮执行上限**（64 个）：事件线程不被事件自身积压拖慢响应
- 每个任务仍交由执行器：目标在当前线程 → 就地执行；否则投递到目标 region

##### 为什么需要回收（闭环成因）

Folia 的区域调度器**不可控**：任务一旦投递，执行取决于**目标 region 的 tick**。若事件恰在**同一 region** 触发
（Folia 会合并区域：单玩家场景下世界基本是一个 region），而该 region 的线程正忙于派发事件，则：

```
JS 线程阻塞等它的投递任务  ←→  事件线程自旋等 JS 归还事件  ←→  投递副本等该 region 的 tick（被事件占住）
```

三方互相等待，只能等双 5s 超时，并触发 Folia watchdog 报警。**投递出去的任务原先是"不可控"的**——回收机制把控制权抢回来。

##### 机制：任务 id + in-flight 表 + 原子投递守卫

- **任务 id**：全局单调递增 `int64`，由 **core** 在提交时分配（`TaskIds.next()`，随 `TaskScheduler` 提交签名下传；
  平台不得自行分配），贯穿"入队 → 投递 → 回收 → 完成"——Folia 调度器把它用作 **in-flight 表键**与回收次序基准，
  并与日志 / Profile 样本（`TaskMetric.id`）关联（`[sched] reclaim id=… task=… marker=…`）
- **in-flight 表**：投递时登记条目（任务本体、目标 marker、插件名、共享的完成开关 `done`、幂等的释放开关、投递守卫）
- **投递守卫**：投递的 Runnable 被包装，**真正 `execute` 之前**先过原子状态裁决：

  ```
  PENDING --(Folia 副本 tryStart)--> RUNNING     副本正常执行
  PENDING --(事件线程 tryReclaim)--> RECLAIMED   副本醒来直接返回；其结果也被丢弃
  ```

  只有 CAS 成功的一方能执行任务体 ⇒ **重复执行在构造上不可能**，因此**不需要 `ScheduledTask.cancel()`**
  （不假设其可靠性），也不需要论证线程归属
- **回收**：`reclaimForPlugins(plugins)` **只按插件过滤**（纯字符串比较，**不调用 `ownedHere`**），
  对仍处 `PENDING` 的条目 `tryReclaim()` 成功者：归还 in-flight 名额并移出表，然后**走正常执行路径**
  `processTask(...)`——本区域就地执行，非本区域则**再次投递**（由新条目继续跟踪）。自旋期间 in-flight 饱和时再回收一次
- **记账**：释放（移表 + `inflight--`）是幂等的原子开关，回收与完成路径并发也安全；结果交付由共享的 `done`
  保证**只发生一次**
- **次序**：按 id 升序回收，保持已投递子序列内部的先后关系
> **能力边界**：回收**只**能救"已投递、且当前线程可合法执行（目标就是本线程）"的任务。它**救不了**"同步等待一个必然由
> 别的 tick 完成的语义"（最典型的是传送）——那种写法在模型层面就是死锁，详见下节「同步调用警告」。

> **剩余取舍**：事件期间其他插件的任务不被取用（cycle 暂停）——它们的同步调用等待事件结束（延迟有界 ≤ 事件超时 5s）。
> 唯一需要回避的反模式是"事件监听器用手动模式（`event.manual`）把事件攥在手里、又去等其他插件/Worker 提供的、涉及游戏操作的服务"，
> 由 5s 超时封顶。

### 插件 JS 单线程是支点

每个插件只对应一个 JS 线程（串行处理消息）。事件处理期间，该插件的 JS 线程被事件占住。因此事件线程按**插件**从队列取任务天然正确：事件 handler 的同步调用（`e.player.location`、`event.complete` 等）总是能被事件线程就地消化，不需要暂存、不需要跨插件协调。同时，同一插件的事件天然串行，不同插件的事件可并发。

**回收机制把这条支点补齐**：handler 之前**已经投递出去**的那些同步调用（正在等目标 region 的 tick）同样属于本插件，
回收会把它们抢回事件线程执行——于是"JS 被事件占住"与"投递任务没人执行"不再相互卡住。

### 同步调用（历史）

<a id="sync-api-warning"></a>

> 本节说明"为什么不用阻塞式调用"，是 API 设计的历史背景；0.8.0 起 API 层已不提供同步入口，
> 手写 `$send` 仍可构造同样的场景。
>
> 一次阻塞式调用会让插件唯一的 JS 线程等待结果，而该操作可能**触发本插件订阅的事件**——事件同样要由
> 这条线程处理，于是双方互等直到事件超时（默认 5s，Folia 上伴随 watchdog 报告）。与调用位置、平台无关。
> 设计缘由见[为什么移除同步 API](sync-api-removal.md)。

#### 机制：一条 JS 线程 + 同步阻塞 + 自己触发的事件

1. 一个插件只有**一条 JS 线程**：所有 handler、命令回调、定时器、`await` 之后的续体、worker 消息回调，
   甚至 `onLoad`/`onEnable` 期间的初始化代码，都在这条线程上**排队**执行。
2. **同步调用会让这条线程阻塞**（旧 `xxxSync()`、同步 setter、同步属性读写；现在只剩手写 `$send` 能写出这种形态），
   等待游戏线程执行完成并回传结果。
3. **很多游戏操作在执行时会触发服务端事件**——例如旧的 `teleportSync(loc)` 触发 `PlayerTeleportEvent`，
   `performCommandSync(...)` 触发 `PlayerCommandPreprocessEvent`。**这是机制的关键一环。**
4. 如果**本插件订阅了该事件**，运行时必须把事件派发给**这条 JS 线程**，并等待它归还（`event.complete`）。
5. 但这条线程此刻**正阻塞在第 2 步的同步调用里**等它返回 ⇒ **事件永远排不上队** ⇒ 互等到 **5s 超时**。

```
JS 线程：阻塞在 teleportSync()，等这次操作完成
   ↑ 该操作完成时会触发的事件，必须由这条线程处理（本插件订阅了 playerTeleport）
   ↑ 而事件线程正等这条线程归还事件
⇒ 自锁（5s 超时；Folia 上 watchdog 报警）
```

**因此判断标准不是"你在哪个回调里调用"，而是"这次同步调用触发的事件，是否由本插件订阅"**。只要答案是"是"，
无论调用发生在 **事件 handler、命令回调、定时器、`await` 之后的续体、worker 消息回调，还是 `onLoad`/`onEnable` 初始化期间**，
都会自锁。

#### 平台无关

Paper 上同样成立。Paper 主线程的 pump 只能救"**就地可执行的任务**"（例如 handler 里读 `e.player.location`），
救不了"**事件必须由那条正被自己阻塞的 JS 线程处理**"这一结构——事件最终仍要回到那条线程上排队。

#### 投递守卫回收救不了这一例（能力边界）

回收机制（见[事件/补全模式](#事件补全模式临时调度器--in-flight-回收)）只能救一种任务：**已经投递、且当前线程可合法执行**
（目标就是本线程）的任务。自锁情形下**没有"可抢回的对象"**：事件要等的是**那条正在阻塞的 JS 线程**，而不是某个待执行任务。

- 回收是为"事件期间 JS 仍需执行的**普通游戏调用**"设计的；
- 它**不是**为同步调用兜底的——**不要指望回收让同步 API 变安全**。

#### 反面模式（全部会自锁或让插件停摆）

| 反模式 | 后果 |
| --- | --- |
| 任何位置同步执行命令（订阅了 `playerCommand` / `serverCommand` 时） | 同上 |
| 同步属性写入触发事件（`player.health = x`、`world.time = x` 等） | 同上 |
| 在回调里做**长同步批处理**（例如数千次同步方块写入） | 阻塞插件全部消息 → 事件与心跳超时 |
| `await` 一个由**另一个插件/服务**完成的操作 | 双向等待（对方也走自己的事件循环），超时封顶 |
| 用 `event.manual` 把事件攥在手里、再同步等待其它服务 | 复合反模式，由 5s 超时封顶 |

#### 正确做法

```ts
// ❌ 反模式：同步调用会触发本插件订阅的事件，而唯一能处理它的线程正阻塞在这行代码上

// ✅ 正确：用异步 API；await 会先让出 JS 线程，事件才有机会被处理
await player.teleport(loc);                  // 异步版：不阻塞线程

// ✅ 正确：事件 handler 里只做必要且快速的异步工作，并及时归还事件
eventSubscribe('playerTeleport', async (e) => {
  const to = e.to;                           // 需要的信息先取（目标就是本线程，可安全读取）
  await player.teleport(to);                 // 异步：让出线程，事件可被处理
});
```

- **一律使用异步 API**：`await xxx()`、回调、批量接口；
- **同步形态只在极窄的场合才可能安全**：不在**任何**回调/续体内、**且该操作不会触发本插件订阅的事件**、
  **且目标就是当前线程**——实践中几乎无法保证，因此**默认不要使用**；
- 一旦使用同步 API，就应当假定**它会阻塞整个插件**（包括阻塞你自己正在处理的那个事件）。

## 任务与事件通道

### 统一消息帧（0.7.0 起）

| 方向 | 形态 | 说明 |
| --- | --- | --- |
| 上行 | `$send(channel, t, p)` → `$_send(channel, t, json)` | `init.js` 内部把 `$send` 交给**闭包持有**的 `$_send`（不再从全局取用）；参数只序列化一次 |
| 下行 | `$hm(t, p, r)` | 由 `QuickJSContext.callHandleArgs` 多参投递，载体为 `yeow.channel.DownMessage` |

- **调度器不做序列化**：`submitGameSync` 返回 `CompletableFuture<Object>`，平台调度器的 `finish`/`fail`/`purge*` 只递交**原始对象**，JSON 编码统一收归通信层（避免双重编码与 gson 依赖）
- 帧契约变更必须同时改 `init.js`、`PluginThread`/`WorkerThread`/`RuntimeCore`、`yeow-api` 与消息规范文档

### 任务提交与任务 id

任务 id 由 **core** 在提交时分配（全局单调递增 `int64`，`TaskIds.next()`，随提交签名下传；平台不得自行分配），贯穿"入队 → 投递 → 回收 → 完成"。任务入三级池（HIGH/NORMAL/LOW）后由驻留 cycle 或事件线程消费；投递的任务登记 in-flight 表——详见 [in-flight 回收](#事件补全模式临时调度器--in-flight-回收)。

### 事件桥要点（Folia 实现）

| 事项 | 处理 |
| --- | --- |
| **`world` 字段缺失** | 方块/爆炸类事件（`blockBreak`/`blockPlace`/`blockFade`/`blockGrow`/`blockSpread`/`blockExplode`/`blockIgnite`/`entityExplode`）补齐 `world`，嵌套 `block`/`hitBlock` 同步 |
| **兄弟事件共享 HandlerList** | `ProjectileLaunchEvent`/`CreatureSpawnEvent`/`ItemSpawnEvent` 没有自有 `getHandlerList()`，整个 `EntitySpawnEvent` 家族共用一个（`PlayerTeleportEvent`/`PlayerMoveEvent` 同理）→ 监听器入口**按注册类型丢弃**并告警，消除串扰与无效派发 |
| **聊天事件** | 统一使用 `AsyncChatEvent`（legacy `AsyncPlayerChatEvent` 不影响现代聊天管线；`message`/取消回写均生效） |
| **异步事件派发** | 异步事件先跳到**目标 region / 实体调度器**再派发，语义与 Paper 的"跳主线程"对齐 |
| **实体解析** | **并发玩家表优先**（`Bukkit.getPlayer`），再查实体表；`AsyncCatcher` 异常**降级**而非中止调度泵 |
| **传送** | `player/entity.teleport` 统一走 `teleportAsync`（区域线程内同步传送会抛 `Must use teleportAsync`） |
| **方块 PDC** | 要求 tile entity（`BlockState` 不是 `PersistentDataHolder`，仅 `TileState` 是）——非 tile entity **显式报错**，不静默失败 |

## 架构推论

1. **事件处理只阻塞所属 region，且回收大幅缩短该阻塞**：事件线程自旋期间该 region 的 tick 停滞，残余上限为事件超时（默认 5s）；回收后 handler 的同步调用在事件窗口内即可完成，实测原先双超时的场景恢复到毫秒级
2. **跨插件事件并行**：不同插件的 JS 线程互不影响，事件可并发；同插件事件串行（JS 单线程）
3. **事件内同步调用应只访问事件目标**：`e.player.xxx` 由事件线程就地执行、即时返回；**跨 region 的同步调用**会被投递到目标 region——目标空闲则即时执行，恰好也忙于事件则有界等待。**推荐事件 handler 内的跨目标操作使用异步 API（`post`）**
4. **同步 API 跨区域调用有延迟**：跨区域资源访问会被投递至目标区域线程执行（下一个 tick，0~50ms）——建议事件处理期间优先异步 API
5. **非事件场景的同步调用受益于驻留**：调度器贴近热点区域时同步调用就地执行（微秒级）
6. **全局任务（`server.*` 等）事件期间不受影响**：经 Folia 投递到全局 region 执行（全局 region 不参与事件自旋与驻留）
7. **异步任务跨 region 顺序不保证**：Paper 上异步任务在主线程 FIFO 串行；Folia 上跨 region 异步任务并行执行、完成顺序不定——**有依赖关系的连续操作请用 `await` 串行化**
8. **预算尽重启有 ≤30ms 抖动**：持续负载下同步调用可能遇到单次 ≤30ms 停顿（等待下一个 tick 边界），属预算模型固有语义
9. **事件重入死锁**：事件线程排空队列执行同步任务时，若该任务触发新事件（如 `performCommandSync` → `playerCommand`），嵌套自旋等待 JS 而 JS 正被同步调用阻塞 → 死锁至事件超时（有界兜底，Paper/Folia 均存在）。**事件 handler 内除非逻辑非常简单，否则不要使用同步操作**——详见 [事件与回调 - 事件重入死锁](events.md#事件重入死锁)

## 已知差异

> 平台**能力**差异（上游确实不具备的能力）在 e2e 里记为 **skipped**：不计通过、也不计失败，原因随报告展示
> （多版本矩阵同样显示），因此不会掩盖新回归；**行为层面**的差异仍然如实失败。

- **Scoreboard 创建受限**：`board.createObjective(...)` / `board.createTeam(...)` 返回明确错误（Folia 仅支持读取/修改已存在的 objective/team；`registerNewObjective`/`registerNewTeam` 全部重载抛 `UnsupportedOperationException`）——详见 [Scoreboard API](../api/scoreboard.md)
- **`PlayerTeleportEvent` 不派发**：Folia 的 `CraftEntity#teleportAsync`（以及基于它的控制台 `tp`）**不构造**该事件（字节码可证：Folia 侧 `CraftPlayer` 除 `TeleportCause` 参数类型外全类无 `PlayerTeleportEvent` 引用，而 Paper 侧引用了 `isCancelled/getFrom/getTo`）；目的地仍可通过 `PlayerMoveEvent` 观察
- **`World#getPlayers` 是区域范围的**：任务所在 region 无玩家时返回空数组
- **`EntityTargetLivingEntityEvent` 载荷不稳定**：同一动作会派发多次事件（目标变更/清空），部分载荷 `target` 为 `null`——**不要对载荷取值做断言**
- **`server.getTps` 三个值返回 `null`**（Folia 无全局 TPS 概念，插件需自行判断不可用）
- **全局状态写入自动路由**：`world.setTime` / `setStorm` / `setThundering` / `setDifficulty` / `setSpawnLocation` / `setGameRule` 只能在**全局 region 线程**修改（AsyncCatcher 拦截）——Yeow 运行时已自动路由，插件无感知差异
- **同步传送不可用**：区域线程内 `Player#teleport` 抛 `Must use teleportAsync`——运行时统一走 `teleportAsync`
- **玩家方块 PDC 需 tile entity**：`BlockState` 不是 `PersistentDataHolder`（仅 `TileState` 是），非 tile entity 上写方块 PDC 会得到明确错误而不是静默失败

## 测试与验证

- **多版本矩阵**：`node tests/run.mjs full --mc-versions=matrix`（每版本独立子进程 + 各自完整报告 + 汇总表）；
  版本声明与所需 JDK 见 `tests/e2e/versions.mjs`；`--java-home=<dir>` 指定 JDK
- **Folia 全套**：`node tests/run.mjs full-folia`（默认不跑方块基准；`--block-bench` 强制）
- **原死锁场景的复现与回归**：`node tests/run.mjs full-folia --block-bench --only=e2e-tests`——
  长同步写块期间同区域事件触发。修复前表现为 `event timeout: entitySpawn … pending=1`、`task dispatch timed out`
  与 `Folia watchdog`；修复后正常完成（`block-bench 6 rows`，无 watchdog/超时）
- **watchdog 报错判读**：`Tick region … has not responded` 表示某 region 线程长时间未返回——在 Yeow 语境下通常意味着
  事件自旋或长任务占住了该 region，配合 `[sched] reclaim`（`-Dyeow.debug.sched=true`）可定位
- **并发注意**：服务器目录已**按版本隔离**（`tests/e2e/.work/server-<mc>` / `server-folia-<mc>`），因此跨版本运行互不干扰；但**同一版本的两个并发运行**仍会争抢该目录下的运行时 jar（EPERM），矩阵是串行执行的

### 报告与失败详情

- **`--report=<path>`**（旧名 `--markdown` 仍可用）：测试结束后**一次性**写出完整 Markdown 报告
  （结构化模型 + 渲染器分离；tier 段在前、e2e 段在后，不会与运行日志交错）
- **`--details`**：默认只输出失败断言的那一行；**服务器日志尾部与完整堆栈仅在显式加 `--details` 时输出**
- **`--outfile=<path>`**：终端输出的纯文本转录（与 `--report` 可同用）

### 假客户端（跨版本）

- 包名与字段收敛为**枚举**（`PACKETS`）与**载荷构造器**（`payloads`），按版本解析并用 minecraft-data 校验
- **1.18.x**：命令走 `chat`，且消息需带 `/` 前缀；**1.19+**：走 `chat_command`（不带前缀）
- **1.21.2+**：客户端需补发 serverbound `player_loaded`（minecraft-protocol 不会自动发送；缺失时新版本服务端会忽略该玩家的移动/交互）
- `E2E_CLIENT_TRACE=1`：打印假客户端的收发包序列与状态迁移，用于跨版本流程排查

### 实测结果（2026-10-24）

- Folia 原死锁场景（长同步写块 + 同区域事件）：修复前 `event timeout: entitySpawn … pending=1` + `task dispatch timed out` + watchdog；修复后 **`block-bench 6 rows`（≈5.5s）** 正常完成，无 watchdog/超时
- `full-folia`：**141 passed / 0 failed / 2 skipped**（两项 skipped = 上游能力缺失：scoreboard 全局目标创建、`PlayerTeleportEvent` 不派发；
  `/yeow reload|unload` 等探针、Folia 事件/补全告警数据与新增的 `profile:window-data`（34 个 1s 窗口）均已通过）
- **预警/自恢复链路已接通**：`FoliaScheduler` 每 tick 向 Profiler 上报"本 tick 任务执行时间 + 三级队列深度"
  （此前 Folia 从不产生 1s 窗口 ⇒ `heartbeat.timeout` / `plugin.hung` / 事件与补全告警 / 挂起自动重载 /
  `/yeow profile` 的窗口数据**全部静默失效**）；现与 Paper 同口径。
- **口径差异（如实标注）**：Folia 的"tick 耗时"是**跨区域任务执行时间合计**（并行重叠重复计入、含 LOW），
  不是 Paper 的 pump 墙钟——因此"占 tick 时长百分比"类的 `scheduler.saturated` **在 Folia 上停用**，
  饱和信号以队列积压 `budget.congested` 为准；该告警的"自动扩容 tick 预算"建议在 Folia 上也改为固定预算
  （Folia 没有 `BudgetScaler`）。详见[运行时警告](../runtime-warning.md#schedulersaturated调度饱和)。
- Paper `full`：**143 passed / 0 failed**（`profile:window-data` 观测到 26 个窗口）

## 常见问题

**Q：事件期间为什么其他插件的任务要等？**
A：事件模式暂停通用调度 cycle，只有事件线程在消费队列——它只取**本事件插件**的任务。依据是"事件与（区域, 插件集）一一对应"，多事件按插件天然分流；其他插件任务的延迟有界（≤ 事件超时 5s）。

**Q：JS 线程为什么不会死等已投递的任务？**
A：投递的任务在 in-flight 表里有条目与**投递守卫**；事件触发时 `SpinPump` 会把本插件"已投递、尚未开始执行"的任务**抢回来自己执行**（Folia 副本醒来看到 `RECLAIMED` 直接返回且结果作废）。因此"JS 等任务 / 事件等 JS"不再闭环。

**Q：`inflight` 满了会怎样？**
A：本轮**不取件**（自旋取件保持原语义，不存在"名额不拦就地任务"的豁免），交给完成回调唤醒；回收会释放名额，使进度不被卡死。

**Q：为什么 Folia 没有全局 TPS？**
A：Folia 是区域化 ticking，没有全局 tick 循环；`server.getTps` 返回 `null`，插件需自行判断不可用。

**Q：为什么必须 Java 17？**
A：运行时、模板与 JNI 桥均以 Java 17 目标编译（class file 61）。这样旧版 Paper 的插件重映射器（旧 ASM）也能读取；低于 Java 17 的服务端会以 `UnsupportedClassVersionError` 拒绝加载。1.18–1.20 目前"部分可用"的原因已不再是 class 版本，而是运行时的旧版 API 兼容与假客户端动作时序。

**Q：Folia 上哪些断言是 skipped、哪些仍然失败？**
A：区分两类。**上游能力缺失**——Folia 不允许创建全局记分板目标、`teleportAsync` 不派发 `PlayerTeleportEvent`——记为
skipped（不计通过/失败，原因随报告与多版本矩阵展示，掩盖不了新回归）；**行为层面不符统一断言**的仍然如实失败
（例如 `World#getPlayers` 的区域范围语义会记在 info 里）。`/yeow` 管理命令与预警链路在 Folia 上均可用。

**Q：如何定位 `Tick region … has not responded`？**
A：该报错表示某 region 线程长时间未返回——在 Yeow 语境下通常是事件自旋或长任务占住了该 region。配合 `--server-log` 看时序，并开 `-Dyeow.debug.sched=true` 观察 `[sched] reclaim id=…` 日志。

**Q：在 `playerTeleport` 的 handler 里调用 `teleportSync()`，为什么必然超时？**
A：同步调用**阻塞插件唯一的 JS 线程**，而事件线程正在自旋等这条线程归还事件；传送的完成又需要目标区域/全局 tick——那个线程正是被事件占住的线程。三方互等，只能等 5s 超时（回收也救不了这一例，见「能力边界」）。请改用异步 API。

**Q：回收机制能兜底同步调用吗？**
A：不能。回收只处理"已投递、且目标就是当前线程"的任务；"同步等待跨区域/必然异步完成的操作"不在其能力范围内——它没有可抢回的对象，因为完成它的 tick 就是被你占住的这个 tick。

## 平台透明

- **上层 API 完全一致**：`yeow-api` 的 Player/World/Event/Command/Worker/fs/http… 在 Paper 与 Folia 上用法零差异；事件字段、命令协议、MiniMessage 文本语义均相同
- **插件包平台无关**：`.yeow.zip` 不含任何平台绑定，同一份插件可直接在 Paper 与 Folia 间迁移
- **差异只在运行时实现**：调度模型、线程模型、任务执行器是平台内部细节；`getEnv()` 的 `platform` 字段可用于区分（`"paper"` / `"folia"`）

## 部署

**与 Paper 完全一致**：

1. 将 Folia 运行时 jar（`yeow-runtime-folia-0.9.1.jar`）放入服务器 `plugins/`
2. 插件包（`.yeow.zip` 或模板 JAR）放入 `plugins/Yeow/`（自动扫描）或 `/yeow load <path>` 动态加载
3. 插件数据、`/yeow` 管理命令、热重载等行为与 Paper 相同
4. **服务器必须运行 JDK 17+**（运行时、模板与桥均为 Java 17 目标编译）

开发模式：`npm run dev` 与 Paper 一致，只需把 `yeow.config.json` 的 `paperJar` 指向 Folia 构建，并用 Folia 运行时 jar 替换 `.yeow/assets/` 中的运行时。
