# tests — 测试套件

Yeow 的自动化测试分为两层，统一入口为 `node tests/run.mjs <tier>`：

| 层 | 是否启动服务器 | 内容 | 典型耗时 |
|---|---|---|---|
| `quickjs` | 否 | QuickJS 桥测试组件 + runtime 单元测试（Maven） | 秒级 |
| `full` | 是（真实 Paper） | 加载测试插件、假客户端协同、断言与基准 | 十几秒～一分钟 |
| `full-folia` | 是（真实 Folia） | 同上，切换 Folia 适配器 | 同上（首跑需下载/补丁 Folia） |

> `simple` 是 `quickjs` 的旧名（2026-09-25 更名）；传入旧名会提示改名。

## 前置

- **JDK 17+（必需）**：`JAVA_HOME` 或 PATH 中的 `javac`/`java`。
  运行时与桥均以 **Java 17** 目标编译（class file 61），因此旧版 Paper（1.18–1.20）的插件重映射器也能加载；
  服务端自身版本要求不变（例如 1.21+ 通常需要 Java 21 运行服务端本体）。矩阵按版本声明 `java`，可用 `--java-home=<dir>` 指定具体 JDK。

测试开始时统一打印测试平台（CPU 型号/物理核、内存总量与规格、OS、Node、**Java** —— 版本/厂商/安装目录；Java 缺失时提示该层不可用）。

> **矩阵报告的前缀约定（重要）**：汇总脚本按**前缀**聚合目录下所有匹配文件，反复用同一前缀会把旧运行混进结论。
> 请**每次运行使用唯一前缀**（如 `--report=tests/e2e/.work/2026-09-26-matrix.md`），或先清理旧报告。
> `node tests/e2e/matrix-report.mjs --prefix=<前缀>` 会打印每份报告的 **mtime**、对"最新与最旧相差 > 2 小时"给出告警，
> 并支持 `--max-age-min=<分钟>` 过滤过期报告。

### 串行运行与构建产物保护（避免"幽灵失败"）

同一棵树**同一时间只允许一个 e2e run**：同版本并发会共用 `server-<mc>` 目录与端口，互相干扰并产生**幽灵失败**
（本会话多次把并发干扰误判为运行时回归）。harness 启动时会创建 `tests/e2e/.work/.run.lock`（写入 pid 与起始时间）：

- 锁存在且 **pid 仍存活** → 直接拒绝（退出码 2）并提示 `another e2e run is active (pid=…)`；
- 锁存在但 **pid 已不存在**（上次被强杀）→ 视为陈旧锁，清理后继续；
- 正常/异常退出都会删除锁；确需忽略存活锁时用 `--force-run`。

**运行时 jar 稳定性保护**：harness 解析运行时 jar 的顺序是 `--runtime` → `$YEOW_RUNTIME_JAR` →
**本地 `yeow-runtime/jvm/{paper,folia}/target/*.jar`** → 模板 assets。若正在 `mvn` 重建，读到的是**半成品** →
会出现难以解释的断言失败。因此对本地构建产物会先等待其稳定（两次 stat 一致且 mtime 距今 ≥ 60s，最多等 30s），
仍不稳定则**回退使用模板 assets 并显式告警**。**结论：重建 jar 期间不要跑测试**（或等它稳定后再跑）。

### 服务端支持范围（2026-09-26 矩阵实测）

矩阵命令（**串行**、唯一前缀）：
`node tests/run.mjs full --mc-versions=matrix --no-block-bench --report=tests/e2e/.work/<日期>-matrix.md`
汇总：`node tests/e2e/matrix-report.mjs --prefix=<日期>-matrix --out=<path>`

| Minecraft | Paper | Folia |
| --- | --- | --- |
| 1.18.2 | ✅ **119 / 0**（命令建议树修复后全绿） | — |
| 1.19.4 | ❌ 3 / 116（`client-block-break`、`client-drop`、`client-player-command`〔该版本不可测〕） | ❌（旧数据，含已修的实体族） |
| 1.20.4 | ❌ 3 / 116（`client-block-break`、`client-drop`、`client-player-command`〔该版本不可测〕） | ❌（旧数据，含已修的实体族） |
| **1.21.1** | ✅ **119 / 0** | n/a（上游无构建） |
| 1.21.4 | ✅ **119 / 0**（连续两次实测） | ❌ 2 / 117（仅平台差异） |
| 1.21.8 | ❌ **1 / 118**（仅 `client-sneak-event`；协议级物品栈修复后由 9/110 提升） | ❌（旧数据，含已修的实体族） |
| 26.1.2 | ❌ **1 / 118**（仅 `client-sneak-event`；需 JDK 25；协议级物品栈修复后由 11/108 提升） | —（上游无 Folia 构建） |

> 26.1.2 的假客户端使用 **`clientVersion: 26.1`**（minecraft-protocol 不支持补丁号）；服务端需 **JDK 25**。

> **26.1.2**：服务端**要求 JDK 25+**（实测 JDK 21 直接拒绝启动：`Minecraft 26.1 and newer requires running the server with Java 25 or above`）；客户端库 `minecraft-protocol` 的 supportedVersions 只认 `26.1`，故矩阵用"服务端 26.1.2 / 假客户端 26.1"（协议同为 775）。**26.2+ 暂不纳入**。
> **26.1.2 的 `world-query` 探针仍待定案**：失败信息里已加入"按 uuid 的全局实体查询"对照（`lookupByUuid=…`），但最近一次 26.1.2 运行**假客户端未建立会话**（`player.join` 失败、`interactive-ready` 超时），探针未取到证据，需在客户端能连上的运行中复测；若届时 `players=[]` 而 `lookupByUuid=found(...)`，即可定案为新版 `World#getPlayers` 的区域化语义。

失败项归类：

1. **平台差异（已知，如实红、不做特判）**：`scoreboard`（Folia 不支持创建目标）、`player-teleport-event`（Folia 的 `teleportAsync` 不派发该事件）。
2. **客户端驱动族（另一条线，待修）**：`client-block-break/drop/player-command/item-consume/food-level/interact/sneak-event`、`inventory-click-event`、`player-move-event`——覆盖 1.19.4–1.21.8。包名与字段已证实与 1.21.4 一致，属"**服务端未应用假客户端动作**"的流程差异。（`command-completer` / `client:tab-complete` 曾在此族，**已修复**，见下。）
3. **命令建议树同步：已修复（Paper ≤1.20.4）**。1.19.4 上命令能注册、能执行，但客户端的 `declare_commands` 里**没有** `e2ecmd`（1.21.4 有）→ 服务端对未知命令**不回** `tab_complete` → 客户端侧"no tab_complete response"、插件侧"completer never invoked"。根因：命令注册后**从未调用 `syncCommands()`**（只有热重载路径调用）；1.21.x 的命令表会隐式更新派发树，旧版不会。修法：`CommandBridge` / `FoliaCommandBridge` 在 **register 与 unregisterAll 之后**显式 `syncCommands()`（沿用"服务端实例 → 命令表对象"的版本容错反射，失败会告警）。实测：1.18.2 由 ❌2 → **✅119/0**；1.19.4 / 1.20.4 的这两个检查全部转绿（剩余失败只剩客户端驱动族）。
4. **实体族抖动：已根治（确定性原因，**不是**负载）**。早前"矩阵连跑的系统负载"这一判断**是错的**——失败信息里 `tps1m=20.02`，TPS 全程正常。真因有三条，都与地形/位置有关：
   - 测试世界每次运行都用**随机种子**重新生成（`level-type=normal`、`level-seed` 为空）且含水域/树冠；硬编码 `y=-59` 或"最高方块 +1"会把实体放进**虚空**（掉出世界被移除，**不触发死亡事件**）、**水**（溺水/被冲走）或**树叶**（窒息）→ 表现为"生成事件有、随后查不到、伤害/死亡事件收不到"。
   - 依赖 **tick 推进**的断言（TNT 引信、再生回血）被放在**不被服务端 tick 的区块**（远离玩家/出生点）→ "生成了但永不推进"；水里的 TNT 还会被熄灭。
   - 事件观测列表的 **10 条上限**会被环境生成（沙砾/苦力怕…）占满，把目标实体挤掉 → 断言看起来像"根本没生成"。
   
   修法（确定性，**不是**重试到通过）：`src/lib/terrain.ts` 的 `safeStand()` 在锚点附近**按地形择地**（本体与上方为空气/植被、脚下为干燥实心且非液体/非树叶；候选**扩到 ±16 格两圈**，随机海洋种子下也能找到干燥落脚点），所有生成点改为择地结果；tick 依赖的操作放在玩家/出生点所在区块；目标实体**不受事件列表上限约束**。等待改为按 TPS 自适应的 `waitAdaptive` / `waitAdaptiveAsync`（**只放大等待，绝不放宽断言**；超时仍按失败处理，并把 TPS、`groundY`、`blocks y-1/y/y+1`、择地说明写进失败信息）。**就绪等待的结果必须被使用**（超时即失败并带诊断，不允许"等不到就继续断言"）。
5. **`entity-target-event`：改为确定性两步触发**。只调一次 `Mob#setTarget` 会抖动——铁傀儡 AI 可能**已自行锁定**那只僵尸 → 目标值无变化 → 引擎不派发事件。现在先设一个**不同的**目标（第二只僵尸），再设预期目标：第二次必然发生状态变化，事件必到；断言优先要求"载荷里就是预期目标"（更强），Folia 上该事件 `target` 为 null 属平台差异（记录在 info，不作断言条件）。
6. **已归类**：`1.19.4 paper` 的 `entity-target-event` 属实体族（择地修复后消失）；`1.21.8 folia` 的 `world-query` 属实体族（修复后 2/2 通过：`entities=26/23 nearby=1 players=1`）。

**已修的根因**：① 运行时编译目标 Java 21 → **Java 17**（class 61），旧版重映射器因此可读；② 新增 `yeow.compat.RegistryCompat`：反射 + 缓存 + 旧名/别名回退，同时解决 `Registry` 常量跨版本存在性差异与"**命名空间键 → 旧版枚举名**"（`minecraft:flame`→`FLAME`、`HASTE`→`FAST_DIGGING`、`STRENGTH`→`INCREASE_DAMAGE` …）；③ 消除 `InventoryView`/`Biome` 的 class/interface 分派差异（旧版是类、新版是接口）。

### 输出约定

- **报告文件在测试结束后一次性写入**（缓冲 + 退出时落盘）：tier 段在前、e2e 段在后，
  不会与运行日志交错；终端仍是实时输出。旧选项名 `--markdown`（旧名，仍作别名） 仍作为别名可用。

- **格式化与输出去耦**：调用方只传**结构化数据**（`report.check(ok, name, info)`、`report.table(headers, rows)` …），
  由渲染器决定呈现方式。渲染器有两套且**同签名**：`terminal`（picocolors 上色）与 `markdown`
  （`tests/lib/theme.mjs` 的 `createTheme(format)`）；`tests/lib/report.mjs` 的 `createReport({ markdownPath })`
  把同一份数据同时写到终端与 Markdown 文件——新增格式（json/sarif…）不需要改动任何调用点。
- **用法**：`node tests/run.mjs full --report=report.md`（tier 层与 e2e 层各写自己那一段，
  同一文件顺序追加）。Markdown 报告为纯文本（自动剥离 ANSI），结构为
  `# 标题` → `## system` → `### ▸ 步骤` → `## <插件> (N checks)` → `- ✅ **断言** — info` → `**✅ 汇总**`；
  基准数据渲染为真正的 Markdown 表格；原始行（服务器/子进程输出）渲染为缩进代码块。
- **终端**：横幅/分隔线、小节标题（含计数徽标）、`✔/✘`、右对齐数字表格、结尾汇总行；
  非交互输出或 `NO_COLOR` 时自动关闭着色，`FORCE_COLOR=1` 强制着色。
- `--outfile=<path>` 仍是终端输出的纯文本转录（含服务器行、剥离 ANSI），与 `--markdown`（旧名，仍作别名） 可同时使用。

- **quickjs 层**同口径：桥测试组件按套件分组输出（`tests/quickjs/java/yeow/tests/quickjs/Ansi.java`，
  `NO_COLOR`/`FORCE_COLOR`/交互终端判定与 `theme.mjs` 一致），`javac -encoding UTF-8` +
  `-Dstdout.encoding=UTF-8` 保证符号与中文不乱码。


`quickjs` 的 QuickJS 组件使用 `quickjs-wrapper/zig-out/yeow-quickjs.jar`；该文件不存在时用 `--build` 生成。

## quickjs

```bash
node tests/run.mjs quickjs
node tests/run.mjs quickjs --build              # 先 zig build jar
node tests/run.mjs quickjs --filter=binary      # 只跑名称匹配的用例
node tests/run.mjs quickjs --json=report.json   # 输出机器可读报告
node tests/run.mjs quickjs --api                # 追加 yeow-api 类型检查（需要 tsc）
```

依次执行：

1. **QuickJS 桥测试组件**（`tests/quickjs/`）：零依赖 Runner，编译并驱动构建出的 wrapper。
   - Java 用例（`Cases.java`）：上下文生命周期、值映射、上行/下行、`bindGlobal`/`callHandle`/`callHandleArgs`、`drainJobs`/Promise、异常、线程亲和、不可中断、自引用/超深对象转换有界、二进制编解码原语。
   - JS 语料（`cases/*.js`）：通过注入的 `test()`/`testAsync()`/`assert` 编写。
   - 每个用例使用独立 `QuickJSContext`。退出码反映结果。
2. **runtime 单元测试**：`mvn -q test`（`yeow-runtime/jvm`，core/paper/folia）。需要本地 Maven 仓库已安装 `wiki.yexin:yeow-quickjs`（见 `CONTRIBUTING.md`）。
3. `--api`：`tsc -p yeow-api`（默认不执行，避免依赖网络）。

> 桥层用例**不得**依赖由运行时 `init.js` 注入的全局（`console`、`$dev`、`$binary`、`__plugin` 等），这些属于 `full` 层。

## full

```bash
node tests/run.mjs full                         # Paper（适配器 paper）
node tests/run.mjs full-folia                   # Folia（适配器 folia，复用同一套件）
node tests/run.mjs full --only=e2e-tests        # 只构建/加载指定插件
node tests/run.mjs full --only=minimal          # 轻量冒烟（无玩家协同）
node tests/run.mjs full --suite=worker,service  # 只跑指定能力套件（定位单个能力）
node tests/run.mjs full --no-block-bench        # 跳过方块基准
node tests/run.mjs full --keep-world            # 保留上次的世界数据（加速本地反复调试）
node tests/run.mjs full --server-log --timeout=300
```

### 上报通道（HTTP，不走日志）

套件在**本进程**监听一个本地 HTTP 端口，并把端口写进各插件数据目录 `plugins/<插件名>/e2e.json`；
插件据此与套件通信：

| 端点 | 方向 | 用途 |
|---|---|---|
| `GET /config` | 插件 → 套件 | 取测试配置：`{ blockBench, clients, mcVersion }`（是否跑方块基准、期望几个假玩家） |
| `POST /ready` | 插件 → 套件 | 声明已就绪（可带 `httpServerPort`）→ 套件据此启动假客户端协同脚本 |
| `POST /report` | 插件 → 套件 | 回传断言结果 JSON（`{plugin, ok, fail, results[], joined?, bench?, blocks?, tps?, logMarkers?}`） |

- **服务器日志不再承载测试结果**（旧的 `[YEOW-E2E]` 哨兵已移除），只用于诊断与 **log 通道标记校验**：
  插件经 log 通道输出 `[e2e-log] <LEVEL> <pluginName>`，并在报告的 `logMarkers` 中声明，
  套件在服务器输出里核验其确实到达控制台（观测用途，非上报通道）。
- 插件自建 HTTP server（`listen`）时把端口随 `/ready` 上报，套件从**进程外**请求它，
  与插件侧的 handler 断言形成双侧验证。

### 假客户端协同（client-script.mjs）

`POST /ready` 后套件驱动一个离线假玩家（minecraft-protocol / 1.21.4）执行固定脚本，
并在**进程内**断言协议侧可观测的结果；同一行为在插件侧另有断言：

| 步骤 | 客户端侧断言 | 插件侧断言 |
|---|---|---|
| 插件发出定向消息 | `client:systemChat`（收到 `E2E-MSG:`） | `player.message` |
| 客户端发聊天 | `client:chat-broadcast`（服务端广播可达） | `chat-event`（事件载荷正确） |
| 插件修改生命值 | `client:health-packet`（`update_health=5`） | `health.api`（set/get 回读） |
| 请求 Tab 补全 | `client:tab-complete`（matches 含 `alpha`） | `command-completer`（completer 被调用） |
| 插件打开自定义 Inventory | `client:inventory-open`（`open_window`） | `inventory-open` |
| 客户端点击槽位 0 | `client:inventory-click-sent` | `inventory-click-event`（slot/itemType） |
| 客户端小步移动 | `client:move-sent` | `player-move-event`（相对加入点有水平位移） |
| 客户端断开 | —（触发 `playerQuit`） | `player.quit-event`（插件据此上报） |

> **诊断陷阱（已修）**：`E2E_CLIENT_TRACE=1` 早期会把 `declare_commands`（10 KB+）整包 JSON 转储，
> 经管道/重定向时产生**反压**，把客户端脚本拖死（实测导致 240s 超时、`plugins 0/2`，看着像运行时崩了）。
> 现在 `declare_commands` 只输出摘要（`nodes=N hasE2ecmd=<bool>`）；排查命令/补全问题时先看这一行：
> 它直接告诉你"服务端发来的建议树里到底有没有我们的命令"。

**平台差异（断言口径，无"降级=通过"豁免）**：

- **Paper**：legacy `AsyncPlayerChatEvent` 为**只读观测**——事件会触发且载荷正确，但 `setMessage` / `cancelled`
  不影响广播（聊天由 Adventure 管线驱动）。聊天协同只断言"事件到达"与"广播可达"。
- **Folia**：与 Paper 使用**同一批事件类**（`playerChat` → `AsyncPlayerChatEvent`）；无全局 TPS，
  `server` 断言的 TPS 记为 `n/a`、方块基准的 TPS 段落记为 `unavailable`（能力缺失写在断言 info 里，
  不改变通过/失败判定）。未知任务类型的错误文案在 Folia 为 `Not implemented on folia: …`
  （Paper 为 `Unknown: …`），断言两者都接受。
- **Folia 上方块基准默认关闭**（`--block-bench` 可强制）：长同步写方块循环期间，世界为**同一插件**
  派发事件（如爆炸残留的下落方块触发 `entitySpawn`）会造成**双向互等**——JS 线程阻塞在 `setBlockSync`
  等区域线程执行，而区域线程正在 `SpinPump` 里等 JS 线程处理该事件，直到 5s 事件超时并触发 Folia
  watchdog。功能覆盖不受影响，仅该性能基准在 Folia 上不跑（Paper 默认跑）。
- **原则**：任何平台差异都必须先判定"是本项目缺陷还是平台能力缺失"——缺陷一律修复（下例），
  能力缺失才写进断言口径并在本文档说明。**不得**用"通过但标注异常"的方式掩盖实现缺陷。

  已被该原则修正的**真实缺陷**（全部由本套件发现、已修复并有断言守护）：

  1. **Folia `playerChat` 永不触发**：Folia 桥注册的是早已废弃的**同步** `PlayerChatEvent`
     （Paper 侧注册 `AsyncPlayerChatEvent`），现代服务端不会派发前者。
  2. **方块 PDC 目标解析错误**：`BlockState` 本身**不是** `PersistentDataHolder`（只有 `TileState` 是），
     而 `World` **是**。Paper 侧实现从方块分支落空后落到 world 分支 → 方块 PDC 被静默写进**世界 PDC**
     （跨坐标共享、读回假值）；Folia 侧则返回 `null`（静默失败）。现在两平台一致：tile entity
     （箱子/熔炉/告示牌/木桶…）正常读写，非 tile entity **显式报错**
     （`… is STONE, which is not a tile entity — block PDC requires a tile entity`）。
  3. **Folia 同步传送不可用**：`player.teleport` / `entity.teleport` 任务用的是同步 `teleport(...)`，
     在区域线程上抛 `Must use teleportAsync while in region threading`。现改用 `teleportAsync`
     且**不阻塞等待**（任务本身运行在属主 region 线程，等待会自锁）。
  4. **uuid → 实体解析顺序错误**：原实现先 `Bukkit.getEntity(uuid)`（访问区块实体表，Folia 的
     AsyncCatcher 要求属主 region 线程）再回退玩家表。同步事件 handler 里的同步游戏调用因此在
     非 tick 线程上被拦截——异常还会中止调度泵，最终表现为
     `task dispatch timed out: player.setHealth`。现在一律**先查玩家表**（`Bukkit.getPlayer` 走并发
     玩家表，任意线程安全），并把 AsyncCatcher 异常按"无法在该上下文解析"降级处理。
  5. **异步事件在 Folia 上没有"主线程"可跳**：Paper 会把 `AsyncPlayerChatEvent` 跳到主线程再派发；
     Folia 改为跳到**目标所在 region/实体调度器**再派发——否则自旋泵运行在聊天线程上，同步 handler
     里的同步游戏调用只能投递，而事件回调又在等 handler 完成，互等至超时。
  6. **套件侧教训**：测试插件的事件观测器一律用 **async handler**（本框架推荐写法）——高频事件
     （`playerMove`）配同步 handler 会让事件桥在区域线程上长时间自旋，饿死其他派发（表现为
     移动/点击断言偶发失败）。移动断言改为**插件侧 teleport 到确定坐标 + 轮询确认落地**，
     不再依赖假客户端的位置包（会被服务端回拉）。
  7. **兄弟事件串扰（共享 HandlerList）**：`ProjectileLaunchEvent` / `CreatureSpawnEvent` / `ItemSpawnEvent`
     都没有自己的 `getHandlerList()`（javap 可证），整个 `EntitySpawnEvent` 家族共用一个 HandlerList——
     为其中一个注册监听器会收到兄弟事件。此前表现为每个刷怪/掉落物都触发一次
     `[EventValidity] Dropped projectileLaunch dispatch …` 告警与一次无效派发。现两个桥都在**监听器入口**
     按注册类型静默丢弃不匹配的事件（`c.isInstance(ev)` / 家族守卫）。

### 1.19–1.20.4：客户端命令需要已签名聊天会话（假客户端无法执行）

这三个版本的 serverbound `chat_command` 带 `timestamp / salt / argumentSignatures / messageCount / acknowledged`，服务端在 `performChatCommand` 里用 `CommandSigningContext` **校验签名**；假客户端没有真实 profile key ⇒ 只会以 `multiplayer.disconnect.chat_validation_failed` 被断开。
（1.21.4+/26.1.2 的 `chat_command` 只有 `{command}`、没有签名字段，所以那边正常；1.18.x 走 `chat` 包并带 `/` 前缀。）

实测证据（Paper 1.19.4）：
- 服务端日志：`E2EPlayer lost connection: Chat message validation failure`；
- 字节码（`javap -c -p net.minecraft.server.network.PlayerConnection`）：`a(ServerboundChatCommandPacket)` 里 `c(String)` 为真的分支是 **`multiplayer.disconnect.illegal_characters`（踢人）**，并不是"免签名执行"；真正的执行路径必经 `performChatCommand` + `CommandSigningContext`；`Optional<LastSeenMessages> a(String, Instant, LastSeenMessages$b)` 返回空时**静默 return**（无日志、无回包）；
- 试过并排除：`acknowledged: true`、`timestamp/salt/messageCount = 0`（结果与 base **完全相同**）；把 `acknowledged` 改成协议里的真实形态（3 字节 `LastSeenMessages.b` buffer）会让服务端**从"静默丢弃"变为"校验后踢人"**，套件因此提前中止（1.19.4 的检查数 114 → 100），故**已回退**；`enforce-secure-profile=false` 亦无效（已回退）。

影响与后续（不要放宽断言去掩盖）：
- `client-player-command` 在 1.19–1.20.4 上**不可用假客户端测试**，应如实记为已知限制；该检查现在会在失败信息里直接写出这一依据（`not testable on <版本>: client chat_command requires a signed chat session …`），在 1.18.x（legacy `chat` 带 `/`）与 1.21.4+/26.1.2（`chat_command` 无签名字段）上**继续正常断言**；
- **前置已改为服务端侧准备**（不再依赖客户端执行插件命令）：
  - 进食：插件在 `playerInteract`（客户端右键空挥那一步）后把手持物换成 `cooked_beef`，客户端只等 `set_slot` 里出现该物品的数字 id（`client.itemId(...)`）再发 `use_item`；因此 `client-item-consume-event` / `client-food-level-event` 在 **1.19.4 与 1.20.4 已转绿**；
  - 丢弃：插件在 `inventoryClose` 后重新装备一堆可丢物品（`diamond×64`），客户端等该 `set_slot` 到达再发 `window_click` DROP ⇒ **1.20.4 已转绿**；
  - 挖掘：插件在 `onJoin` 把玩家脚下那一格设为 `minecraft:stone`（创造模式即时破坏），使目标方块不受世界随机种子/水域影响；
- **仍未转绿（如实红，带证据与候选原因）**：
  - `client-block-break-event`（1.19.4 / 1.20.4）：方块已由服务端换成石头、客户端发出 `block_dig` status 0+2 且 `sequence` 单调，服务端仍未派发 `BlockBreakEvent` ⇒ 待查 Paper 1.19/1.20 的挖掘校验（`receivedSequence`、`face`、创造模式即时破坏路径）；
  - `client-drop-event`（仅 1.19.4）：`window_click` DROP（mode 4, button 1, slot 36+）在 1.20.4 生效、在 1.19.4 不生效，`inventory-click`（mode 0）两版都通过 ⇒ 待逐字段比对 1.19.4 的 `window_click`（`changedSlots`/`cursorItem`/`stateId`）。

### Folia 差异：不做特判，直接以失败呈现

套件核心与测试插件**不引入平台分支**：Folia 上任何不符合统一断言的差异都保持**失败**，不写成平台契约、
也不降级放行——这些正是插件在 Folia 上真实会遇到的问题，显示出来比掩盖更有价值。因此 full-folia 可能
长期带红（Paper 保持全绿），这是**预期状态**，直到运行时修好或确认需要改变产品语义。

当前在 Folia 上**如实失败**的项（未修）：scoreboard 目标创建（Folia 不支持）、player-teleport-event
（Folia 的 teleportAsync 不派发 PlayerTeleportEvent，字节码可证 Folia 侧不构造该事件）、
World#getPlayers 的区域范围语义（若该 region 无玩家则返回空数组）。

调试可用 --suite=<a,b> 只跑指定能力、--no-block-bench 跳过方块基准。
### 测试插件（多模块）

`tests/e2e/plugins/e2e-tests/` 是标准 Yeow 项目，源码按能力拆分为模块：

```
src/
  index.ts                # 编排：配置 → 静态套件 → /ready → 协同 → finalize → 重套件 → /report
  lib/{recorder,report,state,suite,wait}.ts   # 断言记录、端点/配置、共享状态、套件契约、等待
  suites/index.ts         # 注册表：新增能力只需加一个模块并登记
  suites/{env,server,task,timer,util,fs,assets,log,net,world,command,pdc,worker,service,events,interact,bench,blockbench}.ts
  worker/ping.ts          # Worker 入口（构建期 dev.worker 打成 IIFE 注入 assets）
assets/e2e-asset.txt      # assets 通道读取用例（经 getAssetsPath 定位）
```

套件契约（`lib/suite.ts`）有三个阶段钩子：

- `run` —— 静态阶段（`POST /ready` 之前），不依赖假玩家；
- `onJoin` —— 假玩家加入时注册事件处理器 / 发起协同交互；
- `finalize` —— 协同结束（客户端断开后）断言事件驱动的观测值（`requireRecorded` 把"从未到达"补成失败）。

另有两个标记：`needsPlayer`（无假玩家时跳过 onJoin/finalize）、`heavy`（基准类套件延后到协同之后执行，
避免长时间占用 JS 线程影响客户端交互）。

`tests/e2e/plugins/minimal/` 是轻量冒烟插件（env/version/maxPlayers + `fetch` 帧回归），**不发起协同时序**。

### 套件 / 适配器

`tests/e2e/suite.mjs` 是**平台无关的套件核心**：不假设服务器跑在 JVM 上，只做「构建插件包 → 起上报端点 →
交给适配器启动 → 驱动假客户端协同 → 收集报告 → 聚合」与默认假客户端（minecraft-protocol，Java 1.21.4）。

适配器只需实现一个方法（`tests/e2e/adapters/`）：

```js
adapter = {
  name,
  async start({ pluginPackages, onLine, onReady, onExit, options }) -> { stop(), [kill()] },
  // 可选 connectClients(ctx) 覆盖默认假玩家；平台完全不兼容时用
}
```

`pluginPackages` 为 `[{ name, path }]`（套件构建好的 `.yeow.zip`），适配器负责加载并**写入端点文件**；
`onLine(line)` 逐行回传日志，`onReady()` 通知就绪（此后套件连接默认假玩家）。
服务器初始化 / 运行时构件 / 插件包加载 / 停止全部由适配器实现。

- `adapters/minecraft.mjs`：Minecraft JVM 系（Paper/Folia）的共享实现（准备目录、部署 runtime + `.yeow.zip`、
  写 `e2e.json`、**每次运行重建世界数据**、spawn `java`、日志、停止）。
- `adapters/paper.mjs` / `adapters/folia.mjs`：仅提供服务器 jar / 运行时 jar 的解析（PaperMC Fill API v3，build 取最大 id）。

流程：

1. 定位 Paper jar。顺序：`--server-jar=<jar>`（别名 `--paper`）→ `$YEOW_PAPER_JAR` → 自动探测
   `test/test/.yeow/dev/cache/paper-*.jar` → 从 PaperMC Fill API v3 下载到 `tests/e2e/.paper/`。
2. 准备服务器目录（默认 `tests/e2e/.work/server`）：清空世界数据、`eula.txt`、`server.properties`。
3. 用 `create-yeow` 的 `build.js` 构建每个测试插件项目为 `.yeow.zip`；部署运行时 jar 到 `plugins/`，
   插件 zip 放入 `plugins/Yeow/`，并把上报端口写入 `plugins/<插件名>/e2e.json`。
   运行时 jar 解析顺序：`--runtime=<jar>` → `$YEOW_RUNTIME_JAR` → 本地最新构建
   `yeow-runtime/jvm/paper/target/yeow-runtime-*.jar` → 模板资产。
4. 启动 Paper、连接假玩家；插件在就绪后 `POST /ready`，套件驱动协同脚本，插件最终 `POST /report`。
5. 汇总插件侧 + 套件侧（客户端协同 / log 标记 / httpServer 可达性）断言；有失败则以非零码退出。

### 当前覆盖（`e2e-tests`）

- 通道：`env`、`server`（版本/MOTD/最大玩家/TPS/广播/材料表）、`task`（同步/异步/批量/错误形状）、`timer`
  （timeout/clear/interval/与微任务顺序）、`debug.payload`、`util`（UTF-8/gzip 同步+异步+流式）、
  `fs`（读写/追加/目录/列举/stat/删除 + 缺失文件错误）、`assets`（读取/解压/缺失错误）、
  `log`（三级别 + 套件侧标记核验）、`http`（`fetch` + 插件自建 server 双侧）、
  `pdc`（玩家 + 方块 tile entity 往返 + 非 tile entity 显式报错 + 命名空间语义）、
  `command`（注册/控制台派发/Tab 补全/客户端命令派发）、
  `worker`（create/load/reload/unload/destroy、双向消息、独立上下文身份、错误路径）、
  `service`（注册/请求响应/ServiceReply 头/订阅发布/hasService/未知服务/注销）。
- **游戏对象面**（常用任务类型，插件侧 + 客户端包观测）：`world`（信息/方块往返/实体与玩家查询/游戏规则
  往返/时间-天气-难度/边界/区块快照/光照/生物群系/最高方块/掉落物/音效/粒子）、
  `player-extra`（经验/等级/游戏模式/饥饿/列表名/标题/动作栏/选项卡/手持物/步速与飞行）、
  `entity-extra`（自定义名/可见性/发光/静默/重力/无敌/包围盒/乘客/载具/类型/所在世界/药水效果增删查）、
  `bossbar`（创建/显示给玩家/更新标题进度颜色/移除/销毁）、`scoreboard`（板/目标/队伍/计分/附加/删除）。
- **客户端驱动的游戏操作**（`client-extra` + `client-script.mjs` 两侧断言）：潜行切换（`entity_action`）、
  丢弃物品（`window_click` DROP 模式）、挖掘方块（`block_dig`，断言 `location.world`）、
  空挥交互（`use_item`）、进食（`playerItemConsume` + `foodLevelChange` 12→20）、关闭窗口
  （`close_window`）、客户端命令（`chat_command` → `PlayerCommandPreprocessEvent` + 执行体 sender/args）、
  物品拾取（插件在脚下掉落）。
- 玩家协同：加入/查询/坐标、定向消息、生命值（客户端观测 `update_health`）、自定义 Inventory（打开 + 点击 +
  关闭事件）、聊天事件（只读观测）、移动事件（插件侧精确 teleport 驱动）、传送事件、`playerQuit`。
- 事件：`entitySpawn` / `entityDamage` / `entityDeath`（被动生物击杀）、`entityExplode` / `blockExplode`、
  `entityRegainHealth`（再生药水）、`entityTarget`（铁傀儡锁定）、`projectileLaunch` / `projectileHit`
  （下落的箭）、`playerCommand`、`playerToggleSneak`、`playerDropItem`、`blockBreak`、
  `inventoryOpen` / `inventoryClose`、`foodLevelChange`、`playerItemConsume`、`playerExpChange`（见下）、
  `playerLevelChange`、`playerGameModeChange`、`playerTeleport` —— 均校验载荷含 `location.world`（有坐标者）。
- 基准：通信层（`debug.payload` 同步 6 种载荷 + 异步下行 3 种）、方块基准（配置驱动，默认开启）。
- **未覆盖/已知差距**（不隐藏）：`serverPing`（需 harness 侧 ping）、`serverCommand`（需 harness 写 stdin）、
  `playerAdvancementDone`、`playerBucketFill/Empty`、`blockFade/Grow/Spread`、`playerExpChange`
  （`player.giveExp` 在 Paper 1.21.4 不触发）、`projectileHit`（命中结算依赖物理时序，无确定性触发手段——
  已从套件移除，仅保留 `projectileLaunch`）、`playerInteract` 仅覆盖事件到达（未区分 action 语义）。

`--suite=<a,b>` 只跑指定能力的插件套件（`env`/`server`/`task`/`timer`/`util`/`fs`/`assets`/`log`/`net`/`world`/
`command`/`pdc`/`worker`/`service`/`events`/`interact`/`bench`/`block-bench`）；客户端协同脚本会**自动跳过**
其对应套件未选中的步骤（`command` 选中时仍会跑 Tab 补全协同）。

每项断言在成功时附带 `info`（版本/数量/尺寸等），失败时打印错误与栈。

选项：`--platform=paper|folia`、`--server=<dir>`、`--server-jar=<jar>`（别名 `--paper`）、`--runtime=<jar>`、
`--only=<a,b>`（插件）、`--suite=<a,b>`（能力套件）、`--clients=<n>`、`--client-prefix=<name>`、
`--mc-version=<ver>`、`--no-block-bench`、`--keep-world`、`--build-only`、`--keep`、`--outfile=<path>`、
`--timeout=<sec>`、`--server-log`。

服务器 stdout 默认**不打印**（保持输出整洁）；失败/超时时打印最后 100 行。`--server-log` 实时打印全部服务器输出，
`--outfile=<path>` 落盘。`--clients=0` 时跳过全部玩家相关套件（`needsPlayer`）。

产物与缓存（`tests/quickjs/out/`、`tests/e2e/.work/`、`tests/e2e/.paper/`、测试插件的 `.yeow/` 与 `dist/`）不纳入版本控制。

## 目录

```
tests/
  run.mjs                      # 统一入口（先打印测试平台信息）
  package.json                 # 测试依赖（minecraft-protocol / systeminformation / esbuild / adm-zip）
  lib/{mc.mjs,proc.mjs,serverjar.mjs,systeminfo.mjs}
  quickjs/
    build.mjs
    java/yeow/tests/quickjs/{Runner,Assert,Cases}.java
    cases/*.js
  e2e/
    harness.mjs                # CLI：选适配器（--platform）→ runSuite
    suite.mjs                  # 平台无关套件核心 + 上报端点（适配器契约见文件头）
    client-script.mjs          # 假客户端协同脚本与客户端侧断言
    adapters/{minecraft,paper,folia}.mjs
    build-plugin.mjs           # 复制模板 .yeow 工具链 + 链接 yeow-api + 运行 build.js
    plugins/e2e-tests/{package.json,yeow.config.json,tsconfig.json,assets/,src/**}
    plugins/minimal/{package.json,yeow.config.json,tsconfig.json,src/index.ts}
```

## 约定

- 新增 full 场景：在 `tests/e2e/plugins/` 下新增标准 Yeow 项目目录（`package.json` + `yeow.config.json` + `src/index.ts`），
  套件自动构建并加载；插件需实现端点发现（`e2e.json`）+ `POST /report`（参考 `minimal`）。
- 新增能力断言：在 `e2e-tests` 的 `src/suites/` 加一个模块并登记到 `suites/index.ts`；
  需要客户端配合时同步扩展 `client-script.mjs`（两侧各断言一次）。
- 测试插件不得修改服务器持久状态；如需写入，只使用插件自身数据目录（`fs` 的 `plugin.*` 节点），
  并在断言结束前清理（世界数据每次运行会重建）。
- 断言失败必须包含足以定位问题的信息（期望值/实际值/名称）。

## 维护要求

实现与测试同步更新：任何改动必须在**同一次改动中**更新对应的测试组件，不得留待后续。组件与测试层的对应关系见仓库根
`AGENTS.md` 的「迭代同步要求」表格；只改实现不改测试视为未完成。

`e2e-tests` 的 `yeow.config.json` 保持 `typecheck: false`（避免 e2e 构建走 `npx typescript` 依赖网络），
但源码保持类型干净——修改 `src/**` 后请手动检查：

```bash
npx -p typescript tsc --noEmit -p tests/e2e/plugins/e2e-tests
```

提交前至少运行 `node tests/run.mjs quickjs`；涉及协议、运行时行为或 API 语义时再运行 `full`。

**服务器目录按版本隔离**：测试服务器的工作目录是 `tests/e2e/.work/server-<mc-version>`（Folia 为
`server-folia-<mc-version>`，可用 `--server <dir>` 覆盖）。这是必需的：不同版本的服务端会各自写入
`config/`、`versions/`、`libraries/`，复用同一目录会把新版本的配置（如 `paper-world-defaults.yml` 里的
`default` 占位值）带进旧版服务端，实测 Paper 1.19.4 会因此在启动阶段抛 `NumberFormatException` 直接退出；
隔离后同时消除了并发运行争抢同一目录（`yeow-runtime.jar` EPERM）的问题。
注意：**某个版本首次运行时**该目录为空，世界会重新生成，整体耗时更长（世界每次运行都会重建）。实体/事件断言已改为**按地形择地 + 自适应等待**（见「服务端支持范围」第 3 条），不再依赖硬编码高度或固定的"复跑即稳定"。
