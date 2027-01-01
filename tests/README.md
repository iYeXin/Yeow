# tests — 测试套件

Yeow 的自动化测试分为两层，统一入口为 `node tests/run.mjs <tier>`：

| 层 | 是否启动服务器 | 内容 | 典型耗时 |
|---|---|---|---|
| `quickjs` | 否 | QuickJS 桥测试组件 + runtime 单元测试（Maven） | 秒级 |
| `full` | 是（真实 Paper） | 加载测试插件、假客户端协同、断言与基准 | 十几秒～一分钟 |
| `full-folia` | 是（真实 Folia） | 同上，切换 Folia 适配器 | 同上（首跑需下载/补丁 Folia） |
| `core` | 是（默认 Paper） | **核心规范一致性套件**：只跑 Core 档（`--suite=env,core`），新平台接入的最小验收面；`--platform=folia|neoforge` 可切换平台 | 十几秒～一分钟 |

> `simple` 是 `quickjs` 的旧名（2026-09-25 更名）；传入旧名会提示改名。
>
> **`core` 档**：只使用核心规范（Core）任务/事件/文本子集，不依赖标准/扩展条目（不计入基准与重载探针）。新平台通过 `node tests/run.mjs core` 即可宣告核心一致性；核心档定义见 `yeow-doc-website/docs/cn/specifications/tiers.md`，全量核心清单见 `yeow-doc-website/docs/cn/specifications/core.md`。

## 前置

- **JDK 17+（必需）**：`JAVA_HOME` 或 PATH 中的 `javac`/`java`。
  运行时与桥均以 **Java 17** 目标编译（class file 61），因此旧版 Paper（1.18–1.20）的插件重映射器也能加载；
  服务端自身版本要求不变（例如 1.21+ 通常需要 Java 21 运行服务端本体）。矩阵按版本声明 `java`，可用 `--java-home=<dir>` 指定具体 JDK。

测试开始时统一打印测试平台（CPU 型号/物理核、内存总量与规格、OS、Node、**Java** —— 版本/厂商/安装目录；Java 缺失时提示该层不可用）。

> **矩阵报告的前缀约定（重要）**：汇总脚本按**前缀**聚合目录下所有匹配文件，反复用同一前缀会把旧运行混进结论。
> 请**每次运行使用唯一前缀**（如 `--report=tests/e2e/.work/2026-09-26-matrix.md`），或先清理旧报告。
> `node tests/e2e/matrix-report.mjs --prefix=<前缀>` 会打印每份报告的 **mtime**、对"最新与最旧相差 > 2 小时"给出告警，
> 并支持 `--max-age-min=<分钟>` 过滤过期报告。

### 运行隔离与构建产物保护

**并发粒度是 (平台, 版本)**：同名行共用 `server-<mc>` 目录与端口，因此 harness 会创建
`tests/e2e/.work/.run-<platform>-<mc>.lock`（写入 pid 与起始时间）：

- 锁存在且 **pid 仍存活** → 直接拒绝（退出码 2）并提示 `another e2e run is active (pid=…)`；
- 锁存在但 **pid 已不存在**（上次被强杀）→ 视为陈旧锁，清理后继续；
- 正常/异常退出都会删除锁；确需忽略存活锁时用 `--force-run`。

不同版本（以及不同平台）之间互不阻塞——矩阵并行依赖这一点：每行占用**独立端口**（父进程预留）与**按版本隔离的服务器目录**
（`server-<mc>` / `server-folia-<mc>`）。

**运行时 jar 稳定性保护**：harness 解析运行时 jar 的顺序是 `--runtime` → `$YEOW_RUNTIME_JAR` →
**本地 `yeow-runtime/jvm/{paper,folia}/target/*.jar`** → 模板 assets。若正在 `mvn` 重建，读到的是**半成品** →
会出现难以解释的断言失败。因此对本地构建产物会先等待其稳定（两次 stat 一致且 mtime 距今 ≥ 60s，最多等 30s），
仍不稳定则**回退使用模板 assets 并显式告警**。**结论：重建 jar 期间不要跑测试**（或等它稳定后再跑）。

### 服务端支持范围（2026-10-24 并行矩阵复测；26.3 为 2027-01-01 追加复测）

矩阵命令（**并行**、唯一前缀）：
`node tests/run.mjs full --mc-versions=matrix --matrix-jobs=<N> --no-block-bench --report=tests/e2e/.work/<日期>-matrix.md`
汇总：`node tests/e2e/matrix-report.mjs --prefix=<日期>-matrix --out=<path>`

| Minecraft | Paper | Folia |
| --- | --- | --- |
| 1.18.2 | 通过 143 / 未通过 0 | — |
| 1.19.4 | 通过 140 / 未通过 1（`client-player-command`〔该版本**不可测**，见下〕） | 通过 138 / 未通过 1（同上）+ 2 skipped |
| 1.20.4 | 通过 139 / 未通过 2（`entity-target-event` 偶发 + `client-player-command` 不可测） | 通过 138 / 未通过 1（`client-player-command`）+ 2 skipped |
| **1.21.1** | 通过 143 / 未通过 0 | n/a（上游无构建） |
| 1.21.4 | 通过 143 / 未通过 0 | 通过 141 / 未通过 0（+ 2 skipped） |
| 1.21.8 | 通过 142 / 未通过 1（仅 `client-sneak-event`） | 通过 140 / 未通过 1（仅 `client-sneak-event`）+ 2 skipped |
| 26.1.2 | 通过 142 / 未通过 1（仅 `client-sneak-event`；需 JDK 25；假客户端用 26.1） | —（上游无 Folia 构建） |
| 26.3 | 通过 162 / 未通过 1（仅 `client-sneak-event`；需 JDK 25；客户端版本 26.3，协议数据经 `@wp2508` fork） | — |

> 本表为 **0.9.0 + tick 插桩** 后的实测（每行都含新增的 `profile:window-data` 探针：Paper 26–32 窗口、Folia 34–40 窗口）。
> Folia 1.19.4 / 1.20.4 此前的 6–7 项未通过现已收敛到 1 项（`/yeow` 相关探针与 `reload`/`http` 清扫全部转绿）。

> **矩阵并行**：`--matrix-jobs=<N>`（默认 `min(CPU-1, 空闲GB/5, 8)`，本机 20 核 / 47 GB ⇒ 6）。构建集中在一次串行
> `--build-only` 中完成，随后各行以 `--no-build` + 预留端口启动：端口独占、服务器目录按版本隔离、运行锁按 (平台, 版本) 粒度。
> 输出带 `[<mc> <platform>]` 前缀，行序按矩阵表；退出码语义不变（0 全绿 / 1 有未通过 / ≥2 基础设施错误）。整张矩阵 12 个可运行行、并行度 5 时约 **4 分钟**（26.x 行使用 JDK 25）。

> **Folia 结果构成**：平台**能力缺失 2 项**（`scoreboard`、`player-teleport-event`）记为 **skipped**
> （不计通过、不计失败，原因随报告展示、多版本矩阵同样可见）+ 版本项（1.19.4 的 `entity-target-event`、
> 1.21.8 的 `client-sneak-event`、1.19.4 / 1.20.4 **不可测**的 `client-player-command`）。
> 0.9.0 起 `/yeow` 管理命令由 Folia 运行时提供（分派逻辑在 core 的 `AdminCommand`），原先依赖它的 4 个探针
> （`reload:re-ready` ×2、`cmd:shared-survives-unload`、`http:sweep-after-reload`）已转绿。
> Folia 的**真实能力断言**（`snap`、事件、任务、命令、GUI、HTTP）全部通过。

> **可复现性**：适配器**默认固定世界种子**（并关闭结构生成），同一版本的结果稳定可复现；
> 需要随机地形模糊时设 `E2E_RANDOM_SEED=1`（此时实体族可能偶发抖动，见第 5 类）。

> 26.1.2 的假客户端使用 **`clientVersion: 26.1`**（minecraft-protocol 不支持补丁号）；服务端需 **JDK 25**。
> **26.3 已纳入矩阵**：服务端为 Paper 26.3（protocol 777，需 JDK 25）；上游 `minecraft-protocol@1.68.0` / `minecraft-data` 尚无 26.2+ 协议数据，客户端版本 26.3 由测试依赖 **`@wp2508/minecraft-protocol@1.69.10` + `@wp2508/minecraft-data@3.111.9`** 提供（精确固定，仅当上游无该版本协议数据时选用；旧版本仍走上游）。Paper 26.3 新服默认 `white-list=true`，适配器强制 `white-list=false`。**26.2 暂未列入**（可用同一 fork 后续加入）。

### NeoForge 适配器（开发预览）

NeoForge 没有独立的 server jar：`tests/e2e/adapters/neoforge.mjs` 用 **Gradle 开发服务器**启动
（`gradle :versions:<mc>:runServer -PyeowRunDir=<隔离目录>`），运行时模组由本仓库源码构建后加载。

```bash
node tests/run.mjs full-neoforge --mc-version=26.1.2 --no-block-bench --timeout=300 \
  --java-home="C:\Program Files\Eclipse Adoptium\jdk-21.0.12.101-hotspot"
```

- **前置**：`cd yeow-runtime/jvm && mvn -DskipTests install`；首次运行会下载对应 MC/NeoForge 产物并编译
  （之后复用缓存，启动约 10s）；环境需 JDK 25（版本层 toolchain）+ 代理（同 `gradle.properties`）。
- **布局**：gameDir = `tests/e2e/.work/server-neoforge-<mc>/`；插件包放 `<gameDir>/yeow/*.yeow.zip`；
  运行时配置在 `<gameDir>/yeow/runtime/config.yml`；**插件数据目录 = `<gameDir>/plugins/<插件名>/`**
  （core 的 `plugins/<name>` 约定相对服务端工作目录，与运行时数据根 `yeow/` 分开）。
- **没有控制台通道**：Gradle 的 run task 不把父进程 stdin 转给服务器（实测），适配器**不提供 `command()`**，
  套件因此**跳过** `/yeow profile`、`reload`、命令归属、http 清扫等探针（报告里显式标 skipped）。
  需要补齐时用 NeoForge 原生 RCON 实现 `command()` 即可，套件核心不用改。
- **版本映射**：`--mc-version=26.1.2` → MC 行 `26.1`（适配器取 `主.次`）；已配置 `26.1 / 26.2 / 26.3`。
- **预期结果（开发预览）**：插件只有一小部分任务/事件，未实现的返回 `Not implemented on neoforge`，
  因此大量断言如实失败；实测首跑 **69 passed / 67 failed**，补兼容（`world.get`、Bukkit 世界名别名、
  权限默认值透传）后 **72 passed / 64 failed**；再补 `world.*`/`player.*` 任务面后
  **85 passed / 49 failed**（162s，两个插件均上报）。剩余失败集中在未实现的 `entity.*`/`inventory.*`/
  `pdc`/`scoreboard`/`bossbar` 与事件覆盖。**不以通过率为目标**，
  这条适配器的价值是"同一套 e2e 能在 NeoForge 上跑完并如实报告"。

> 26.1.2 的假客户端使用 **`clientVersion: 26.1`**（minecraft-protocol 不支持补丁号）；服务端需 **JDK 25**。NeoForge e2e 目前仍以 26.1.2 为验证版本；26.2/26.3 版本层已能构建，但尚未纳入 NeoForge 实机矩阵。

失败项归类：

1. **平台能力缺失（记为 skipped，不计通过/失败）**：`scoreboard`（Folia 不允许创建全局目标）、`player-teleport-event`（Folia 的 `teleportAsync` 不派发该事件）——上游确实不具备的能力，原因随报告展示。
2. **不可测（协议限制，如实标注）**：`client-player-command`（1.19–1.20.4 需已签名聊天会话；测试为离线、无 profile key ⇒ 未签名、被服务端拒绝），由 `caps.chatSignature === 'required'` 判定，不写版本正则。
3. **协议性失败（待查）**：`client-sneak-event`（1.21.8 / 26.1.2 / 26.3；潜行判据在 `player_input`，客户端已发 `entity_action` + `player_input`）。
4. **版本性失败（偶发）**：`entity-target-event`（1.19.4 / 1.20.4 偶发红，取决于僵尸自主锁定的时序；固定种子下多数运行通过）。
5. **地形相关抖动（已由「确定性世界」消除）**：实体族曾因随机种子 + 复杂地形（海洋/冰面/树冠）偶发"生成后查不到"。现在适配器**默认固定种子 + 关闭结构生成**，且所有实体生成点统一走 `safeStand`（含 `entityTarget` 的铁傀儡/僵尸）；仅 `E2E_RANDOM_SEED=1` 时可能复现。
6. **已根治（确定性）**：`command-completer`/`client:tab-complete`（命令建议树同步，Paper ≤1.20.4）、实体生成择地、事件列表上限挤占（目标实体不受上限约束）。
7. **已根治（0.9.0）**：Folia 缺 `/yeow` 管理命令——命令分派提炼到 core 的 `AdminCommand`，两平台共用；四个依赖它的探针已转绿。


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

1. **协议能力层自检**（`tests/e2e/protocol-selftest.mjs`，纯 Node）：把从 minecraft-data 推导的
   `caps`（chatKind/chatSignature/positionField/hasPlayerInput/emptyItem…）与已知语义事实对照——
   协议数据漂移时在此先失败，而不是在多版本 e2e 里表现为"服务端不理会我们的动作"。
2. **跨语言一致性校验**（`tests/consistency.mjs`，纯 Node、零依赖）：把 AGENTS.md 里那些
   "必须手工保持一致"的约定固化为断言——
   - **事件键**：Paper `EventBridge.EVENTS` ↔ Folia 注册 switch ↔ `yeow-api` 的 `EventMap`
   - **任务类型**：Paper `Tasks.execute` ↔ Folia 任务 switch ↔ `yeow-api` 调用的任务类型
   - **可回写字段（mods）**：Paper `applyMods` ↔ Folia `applyMods` ↔ `api/event.md` 的字段表（cn + en）
   - **版本同构**：pom / 两个 `package.json` / 模板依赖范围 / 桥 `CHANGELOG` / 三个资产 jar 名 /
     `build.js` 与 `dev-server.js` 的引用（全部相关声明必须同版本）
   - **模板镜像**：`create-yeow/templates/default/sitemap.md` 必须与 `yeow-doc-website/docs/cn/sitemap.md`
     一致（后者由 `npm run build` 复制过去；它是提交物，滞后会让新项目拿到过期站点地图）

   单侧例外（如 `permissionCheck` 仅存在于 API、Folia 嵌套 switch 的配方形状）显式声明且**必须精确**：
   例外一旦不再需要也会失败，避免白名单掩盖后续真实漂移。改这三处中的任何一处时，本步会直接指出
   缺了哪个键、哪一处的版本对不上。
3. **QuickJS 桥测试组件**（`tests/quickjs/`）：零依赖 Runner，编译并驱动构建出的 wrapper。
   - Java 用例（`Cases.java`）：上下文生命周期、值映射、上行/下行、`bindGlobal`/`callHandle`/`callHandleArgs`、`drainJobs`/Promise、异常、线程亲和、不可中断、自引用/超深对象转换有界、二进制编解码原语。
   - JS 语料（`cases/*.js`）：通过注入的 `test()`/`testAsync()`/`assert` 编写。
   - 每个用例使用独立 `QuickJSContext`。退出码反映结果。
4. **runtime 单元测试**：`mvn -q test`（`yeow-runtime/jvm`，core/paper/folia）。需要本地 Maven 仓库已安装 `wiki.yexin:yeow-quickjs`（见 `CONTRIBUTING.md`）。
5. `--api`：`tsc -p yeow-api`（默认不执行，避免依赖网络）。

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
| `GET /config` | 插件 → 套件 | 取测试配置：`{ blockBench, clients, mcVersion, protocol, caps }`（是否跑方块基准、期望几个假玩家、协议能力） |
| `POST /ready` | 插件 → 套件 | 声明已就绪（可带自建 http server 端口），套件据此做外部可达性校验（仅首次） |
| `POST /event` | 插件 → 套件 | 协同事件 ack（事件到达时上报，供客户端脚本闭合回路） |
| `POST /client-next` | 插件 → 套件 | **逐用例请求**：套件（主进程）运行下一个客户端用例并回传结果（用例顺序由主进程持有） |
| `POST /console` | 插件 → 套件 | 让套件把一条**服务器控制台指令**写进服务器 stdin（覆盖 `/yeow` 管理命令的唯一途径） |
| `POST /report` | 插件 → 套件 | 回传断言结果 JSON（`{plugin, ok, fail, results[], joined?, bench?, blocks?, tps?, logMarkers?}`） |

- **服务器日志不再承载测试结果**（旧的 `[YEOW-E2E]` 哨兵已移除），只用于诊断与 **log 通道标记校验**：
  插件经 log 通道输出 `[e2e-log] <LEVEL> <pluginName>`，并在报告的 `logMarkers` 中声明，
  套件在服务器输出里核验其确实到达控制台（观测用途，非上报通道）。
- 插件自建 HTTP server（`listen`）时把端口随 `/ready` 上报，套件从**进程外**请求它，
  与插件侧的 handler 断言形成双侧验证。

### 假客户端协同（`client-script.mjs` + `interactions.mjs`）

`POST /ready` 后套件驱动一个离线假玩家（minecraft-protocol）执行 `interactions.mjs` 声明的步骤，
并在**进程内**断言协议侧可观测的结果；同一行为在插件侧另有断言。

**协同模型：版本能力 + 事件驱动闭环**（2026-09-27 重写）：

- **版本差异 = 协议能力**（`tests/lib/protocol.mjs`，现为 `@yeow/test-client/protocol` 的转出口，单一事实来源）。一次 `resolveProtocol({serverVersion, clientVersion})`
  给出包名表与语义 `caps`（`chatKind` / `chatSignature` / `positionField` / `hasPlayerInput` / `hasPlayerLoaded` /
  `emptyItem` …），由**协议数据推导**（不写版本号）。三处消费同一份结果：客户端编码、客户端脚本的 `skip`、
  插件（经 `/config` 下发 caps）——不再各自维护版本正则/字段探测。
- **每步闭合回路**：`send` 前在套件端点登记"等待服务端事件 X"的等待器（无竞态），发送后等待插件经
  `POST /event` 上报该事件；`strict` 步骤超时即失败（把"服务端没应用"就地定位），`advisory` 步骤仅作
  **时序栅栏**（等它到再走下一步，避免旧"固定 sleep"造成的级联抖动）。需要服务端→客户端可观测前置的
  步骤（进食/丢弃）仍先等 `set_slot`（如已装备食物/可丢物品）。
- **不可测如实跳过**：`skip(caps)` 由协议能力判定（如 1.19–1.20.4 的命令需已签名会话），
  记为 skipped 而非失败或静默通过；插件侧继续以显式"not testable"呈现。
- **用例隔离 + 主进程驱动**：客户端执行以**测试主进程为核心**——主进程持有用例顺序（`interactions.mjs`
  的 `CLIENT_CASE_ORDER`）与假客户端，插件经 `POST /client-next` **逐用例请求**。每个用例（= 一个能力
  套件）在客户端侧独立运行，单步失败就地记录、**不中断后续步骤**，单例失败也**不影响其它用例**
  （`quit` 断开永远最后）。库存生命周期自包含在 `interact`（开→点→关），`client-extra` 的丢弃前置
  只依赖自身 `eat` 步骤——**用例之间不共享状态依赖**。插件侧静态套件同样逐个 `try/catch` 隔离，
  保证"所有用例都跑到"（完整性）。

| 步骤 | 客户端侧断言 | 插件侧断言 |
|---|---|---|
| 插件发出定向消息 | `client:systemChat`（收到 `E2E-MSG:`） | `player.message` |
| 客户端发聊天 | `client:chat-broadcast`（服务端广播可达） | `chat-event`（事件载荷正确） |
| 插件修改生命值 | `client:health-packet`（`update_health=5`） | `health.api`（set/get 回读） |
| 请求 Tab 补全 | `client:tab-complete`（matches 含 `alpha`） | `command-completer`（completer 被调用） |
| 插件打开自定义 Inventory | `client:inventory-open`（`open_window`） | `inventory-open` |
| 客户端点击槽位 0 | `client:inventory-click-sent`（等 `inventoryClick` ack） | `inventory-click-event`（slot/itemType） |
| 客户端小步移动 | `client:move-sent` | `player-move-event`（插件侧 teleport 精确驱动） |
| 客户端潜行/丢弃/挖掘/关窗/命令/进食 | `client:*-sent`（按需等 ack） | `client-*-event` |
| 客户端断开 | —（触发 `playerQuit`） | `player.quit-event`（插件据此上报） |

新增客户端协同步骤：在 `interactions.mjs` 加一项（`{id, suite, run, skip?, strict?}`），
插件侧只需在对应事件处理器里 `emit(state.ep, '<name>', …)` 上报 ack；不再改脚本时序。


> **诊断陷阱（已修）**：`E2E_CLIENT_TRACE=1` 早期会把 `declare_commands`（10 KB+）整包 JSON 转储，
> 经管道/重定向时产生**反压**，把客户端脚本拖死（实测导致 240s 超时、`plugins 0/2`，看着像运行时崩了）。
> 现在 `declare_commands` 只输出摘要（`nodes=N hasE2ecmd=<bool>`）；排查命令/补全问题时先看这一行：
> 它直接告诉你"服务端发来的建议树里到底有没有我们的命令"。

**平台差异（断言口径，无"降级=通过"豁免）**：

- **Paper**：`playerChat` 桥接 Adventure 的 `AsyncChatEvent`（核心合同）：事件在触发线程上**同步派发**，
  `message` 改写与 `cancelled` 取消均生效；专用 `core` 套件（`--suite=core`）断言「改写后广播」与「取消后不广播」，
  `interact` 套件只保留「事件到达 + 广播可达」的回归。
- **Folia**：与 Paper 使用**同一批事件类**（`playerChat` → `AsyncChatEvent`，除 `playerChat` 外在目标 region 派发）；
  无全局 TPS，`server` 断言的 TPS 记为 `n/a`、方块基准的 TPS 段落记为 `unavailable`（能力缺失写在断言 info 里，
  不改变通过/失败判定）。未实现任务统一为 `Not implemented: <type>`（错误对象 `code: not-implemented`）。
- **Folia 上方块基准默认关闭**（`--block-bench` 可强制）：长同步写方块循环期间，世界为**同一插件**
  派发事件（如爆炸残留的下落方块触发 `entitySpawn`）会造成**双向互等**——JS 线程阻塞在 `setBlockSync`
  等区域线程执行，而区域线程正在 `SpinPump` 里等 JS 线程处理该事件，直到 5s 事件超时并触发 Folia
  watchdog。功能覆盖不受影响，仅该性能基准在 Folia 上不跑（Paper 默认跑）。
- **原则**：任何平台差异都必须先判定"是本项目缺陷还是平台能力缺失"——缺陷一律修复（下例），
  能力缺失才写进断言口径并在本文档说明。**不得**用"通过但标注异常"的方式掩盖实现缺陷。

  已被该原则修正的**真实缺陷**（全部由本套件发现、已修复并有断言守护）：

  1. **Folia `playerChat` 永不触发**：Folia 桥曾注册早已废弃的**同步** `PlayerChatEvent`，现代服务端不会派发它；
     现在统一桥接 `AsyncChatEvent`（与 Paper 一致，可改写、可取消）。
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
  5. **异步事件的同步派发**：除 `playerChat` 外的异步事件在 Folia 上跳到**目标所在 region/实体调度器**再派发；
     `playerChat` 必须在触发线程上同步完成派发（Paper 与 Folia 相同）——否则 `callEvent` 先返回、广播先于
     插件回写，`message` 改写与 `cancelled` 都不生效（事件观测器的同步游戏调用在非 tick 线程上仍不能内联执行，
     但引擎侧 `SpinPump` 会在派发线程上排空本轮插件任务）。
  6. **套件侧教训**：测试插件的事件观测器一律用 **async handler**（本框架推荐写法）——高频事件
     （`playerMove`）配同步 handler 会让事件桥在区域线程上长时间自旋，饿死其他派发（表现为
     移动/点击断言偶发失败）。移动断言改为**插件侧 teleport 到确定坐标 + 轮询确认落地**，
     不再依赖假客户端的位置包（会被服务端回拉）。
  7. **兄弟事件串扰（共享 HandlerList）**：`ProjectileLaunchEvent` / `CreatureSpawnEvent` / `ItemSpawnEvent`
     都没有自己的 `getHandlerList()`（javap 可证），整个 `EntitySpawnEvent` 家族共用一个 HandlerList——
     为其中一个注册监听器会收到兄弟事件。此前表现为每个刷怪/掉落物都触发一次
     `[EventValidity] Dropped projectileLaunch dispatch …` 告警与一次无效派发。现两个桥都在**监听器入口**
     按注册类型静默丢弃不匹配的事件（`c.isInstance(ev)` / 家族守卫）。

### 1.19–1.20.4：客户端命令需要已签名聊天会话（假客户端不可执行）

命令与聊天**走同一条库路径**：`client.chat('/…')`（minecraft-protocol 的 `_signedChat`）封装了签名/会话
（`chat_command` vs `chat_command_signed`、时间戳 / 盐 / `argumentSignatures` / `messageCount` /
`acknowledged` / `checksum`，并维护 `_lastSeenMessages`）。测试用 `auth:'offline'`（无 `profileKeys` /
`_session`），故 `client.chat` 发出的是**未签名**消息；1.19–1.20.4 的服务端在 `performChatCommand` 里用
`CommandSigningContext` **校验签名**（Paper 1.19.4 实测：`E2EPlayer lost connection: Chat message validation
failure`；未签名命令亦可能被静默丢弃）⇒ 该版本**不可用假客户端测试**（`caps.chatSignature === 'required'`，
由协议数据推导，不写版本正则；客户端侧该步骤**跳过**、不伪造成通过）。1.18.x（`client.chat` → legacy `chat`
带 `/` 前缀）与 1.21.4+/26.1.2（`chat_command`，服务端不要求签名）正常断言。

> 说明：`serverbound chat_command` 的签名字段**并非只存在于旧版**——现代协议同样带 `timestamp/salt/
> argumentSignatures`（由库填充），区别在于**服务端是否强制校验签名**。因此判据是"该协议是否要求签名会话"，
> 而不是"包名 / 字段形态"。

**客户端动作的前置一律服务端侧准备**（不依赖客户端执行插件命令）：
- 进食：插件在 `playerInteract`（客户端右键空挥）后把手持物换成 `cooked_beef`，客户端等 `set_slot` 出现该
  物品的数字 id（`client.itemId(...)`）再发 `use_item`；
- 丢弃：插件在 `playerItemConsume`（进食完成）后重新装备可丢物品（`diamond×64`），客户端等 `set_slot` 到达
  再发 `window_click` DROP；
- 挖掘：插件在 `onJoin` 把玩家脚下那一格设为 `minecraft:stone`（创造模式即时破坏），不受世界随机种子 / 水域影响。

### Folia 差异：能力缺失记 skipped，行为差异如实失败

区分两类差异（套件仍然**不写平台契约、不降级放行**）：

- **上游能力确实不存在**（`scoreboard` 全局目标创建、`PlayerTeleportEvent` 不派发）→ 插件侧
  `rec.skip(name, reason)` 记一条 **skipped**：不计通过、不计失败，原因随报告展示（终端 `−`、
  Markdown ⏭）；多版本矩阵里同样可见，因此**掩盖不了新回归**。
- **行为层面不符合统一断言**的值一律**如实失败**——这些正是插件在 Folia 上真实会遇到的问题，
  显示出来比掩盖更有价值。`World#getPlayers` 的区域范围语义按平台差异记录在 info。
  **Folia 1.20.4 另有偶发时序抖动**（`world-time-weather-difficulty` 的 `time` 设置后回读、
  `player-perform-command` 未达执行体）——非平台固有，属待查缺陷，出现时按失败呈现。

调试可用 --suite=<a,b> 只跑指定能力、--no-block-bench 跳过方块基准。
### 测试插件（多模块）

`tests/e2e/plugins/e2e-tests/` 是标准 Yeow 项目，源码按能力拆分为模块：

```
src/
  index.ts                # 编排：配置 → 静态套件 → /ready → 协同 → finalize → 重套件 → /report
  lib/{recorder,report,state,suite,wait}.ts   # 断言记录、端点/配置、共享状态、套件契约、等待
  suites/index.ts         # 注册表：新增能力只需加一个模块并登记
  suites/{env,server,task,timer,util,fs,assets,log,net,world,snap,command,pdc,worker,service,events,interact,bench,blockbench}.ts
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
  async start({ pluginPackages, onLine, onReady, onExit, options }) -> { stop(), kill(), exited()? },
  // 可选 connectClients(ctx) 覆盖默认假玩家；平台完全不兼容时用
}
```

`pluginPackages` 为 `[{ name, path }]`（套件构建好的 `.yeow.zip`），适配器负责加载并**写入端点文件**；
`onLine(line)` 逐行回传日志，`onReady()` 通知就绪（此后套件连接默认假玩家）。
服务器初始化 / 运行时构件 / 插件包加载 / 停止全部由适配器实现。

**停止语义**：`stop()` 请求优雅停止、`kill()` 强制结束；`exited()`（可选）返回进程是否已退出；
`command(line)`（可选）向服务器控制台写一条指令。套件在测试结束后调用 `stop()`，**宽限期（20s）内未退出则自动 `kill()`**
——否则卡住的子 JVM 会在测试进程 `process.exit()` 后变成孤儿，占着端口并锁住 `plugins/Yeow/*.yeow.zip`，
让下一次运行以 `EPERM` / 端口占用的形式失败。

> **超时时限覆盖启动阶段**：套件在调用 `adapter.start(...)` **之前**就武装 `--timeout`，
> 因此服务端 jar 的下载/解析与 JVM 启动同样受时限保护（此前 timer 在 `start` 返回后才设置，
> 最容易挂住的阶段反而没有任何时限）。

### profiler 探针（`profile:window-data`）

报告到齐后、任何重载之前，套件执行 `/yeow profile` 并要求输出出现
`-- Yeow Profile (N x 1s windows) --`（`N ≥ 5`）。窗口只能由**每 tick 的 `onTick`** 驱动
（`WindowCollector` 满 20 tick 才收口一个 1s 窗口），而窗口回调才是心跳 ping / 告警检测 /
挂起自恢复 / profile 环形数据的唯一来源——Folia 在 0.9.0 之前从不调用 `onTick`，整条链路
**静默失效**（命令永远回答 `Not enough data yet (0/5 windows)`）。因此这条断言是
「tick 插桩已接线」的端到端证据，Paper / Folia 各测一次。适配器默认写入
`profile:\n  enabled: true`（`/yeow profile` 与 `/yeow track` 的前置开关，运行时默认 false）；
被禁用或窗口不足会分别给出可定位的失败原因（`Full profiling is disabled` / `only n/5 windows`）。

### 重载探针（`--no-reload-probe` 关闭）

所有插件报告到齐之后、停止服务器之前，套件会对每个已上报的插件执行一次
`/yeow reload <plugin>`，并要求它在 30s 内**重新执行入口**，记为套件侧断言
`reload:re-ready`。判据取先满足者：插件在 `/report` 里声明的 `reloadMarker` 日志行再次出现
（最快）→ 再次 `/ready` → 再次 `/report`。这一条覆盖了此前完全没有 e2e 的整条链路：
控制台指令通道（适配器 stdin）→ 运行时卸载/重建插件实体（含平台资源清理）→ 插件重新注册
事件/命令并重新执行入口。探针放在报告之后执行，不会打断任何既有断言。

紧随其后还有 **HTTP 清扫探针**（`http:sweep-after-reload`）：向插件自建 server 上一个
**永不应答**的路径发请求，断言运行时在 `http.pending-timeout-ms` 之后回 503 并关闭连接。
适配器会把运行时配置的 `http.pending-timeout-ms` / `http.sweep-interval-ms` 压到 2s / 500ms，
所以只需几秒。**覆盖边界**：它走的是 `/yeow reload`（新建插件实体）；"清扫只注册一次且守卫
不随 `run()` 重置"这一历史缺陷只在 `reloadInternal`（dev 热重载，复用同一对象）上暴露，
由 core 的 `PluginThreadReloadTest` 守护——两条路径不可互相替代。

**跨插件同名命令注销探针**（`cmd:shared-before-unload` / `cmd:shared-survives-unload`）排在
**重载探针之前**（`/yeow reload` 会摘除命令条目，缺陷会提前显形而落不到判定点上）：`e2e-tests`
与 `minimal` 都注册名为 `e2eshared` 的命令（Bukkit 让同名命令并存，第二个注册者落到
`fallbackPrefix:name` 键下），探针以**完全限定名** `e2e-tests:e2eshared` 在 `/yeow unload minimal`
前后各派发一次，要求卸载后仍可解析（按名字匹配注册表的旧实现会把这一份也摘掉）。它会真正
卸载 `minimal`，因此重载探针据 `unloadedByProbe` 跳过该插件。实测记录：两插件同名时**裸名**
从控制台派发不到任何一个，只有 `<plugin>:<name>` 可用于观测。

**`console.*` 与 `log.*` 两条日志路径分别核验**：`log` 套件同时经 `log.info/warn/error` 与
`console.log/warn/error` 各输出一条标记，`logMarkers` 支持同一级别声明多条（`rec.addLogMarker`）。
`console` 由引导脚本 `init.js` 注入，与 `yeow-api` 的 `log.*` 是两个独立入口。

> **未落地的守护（如实记录）**：**并发 Tab 补全**。插件侧能收到两个并发请求（实测 2/2、token 正确），
> 但新加入的**辅助假客户端收不到任何 `tab_complete` 响应包**（`E2E_CLIENT_TRACE` 下亦无入站包），
> 疑为夹具的客户端就绪度问题而非运行时缺陷。需要先让辅助客户端"热"起来、或在客户端阶段内
> 用已就绪的客户端发起，才能建立判定点。`Batch B #4` 的修复目前只有 `command.ts` 的
> `_reqId` 契约与单测层面的间接覆盖。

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
  `snap`（`player.snap` / `entity.snap` / `world.snap`：字段完整性、JSON 可序列化、**快照是副本**）、
  `player-extra`（经验/等级/游戏模式/饥饿/列表名/标题/动作栏/选项卡/手持物/步速与飞行）、
  `entity-extra`（自定义名/可见性/发光/静默/重力/无敌/包围盒/乘客/载具/类型/所在世界/药水效果增删查）、
  `bossbar`（创建/显示给玩家/更新标题进度颜色/移除/销毁）、`scoreboard`（板/目标/队伍/计分/附加/删除）。
- **客户端驱动的游戏操作**（`client-extra` + `client-script.mjs` 两侧断言）：潜行切换（`entity_action`）、
  丢弃物品（`window_click` DROP 模式）、挖掘方块（`block_dig`，断言 `location.world`）、
  空挥交互（`use_item`）、进食（`playerItemConsume` + `foodLevelChange` 12→20）、关闭窗口
  （`close_window`）、客户端命令（`client.chat('/…')` → `PlayerCommandPreprocessEvent` + 执行体 sender/args）、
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

`--suite=<a,b>` 只跑指定能力的插件套件（`env`/`server`/`task`/`timer`/`util`/`fs`/`assets`/`log`/`net`/`world`/`snap`/
`command`/`pdc`/`worker`/`service`/`events`/`interact`/`bench`/`block-bench`）；客户端协同脚本会**自动跳过**
其对应套件未选中的步骤（`command` 选中时仍会跑 Tab 补全协同）。

每项断言在成功时附带 `info`（版本/数量/尺寸等），失败时打印错误与栈。

选项：`--platform=paper|folia`、`--server=<dir>`、`--server-jar=<jar>`（别名 `--paper`）、`--runtime=<jar>`、
`--only=<a,b>`（插件）、`--suite=<a,b>`（能力套件）、`--clients=<n>`、`--client-prefix=<name>`、
`--mc-version=<ver>`、`--java-home=<dir>`、`--no-block-bench`、`--keep-world`、`--build-only`、`--keep`、
`--outfile=<path>`、`--timeout=<sec>`、`--server-log`、`--report=<path>`。

环境变量：**世界默认固定种子**（`E2E_SEED=<值>` 指定，默认 `yeow-e2e`，并关闭结构生成）以保证可复现；
`E2E_RANDOM_SEED=1` 回到随机种子（模糊/复现地形相关 bug）；`E2E_CLIENT_TRACE=1` 转储关键收发包；
`E2E_STRICT_WRITE=1` 让"包没发出"立即中止。

服务器 stdout 默认**不打印**（保持输出整洁）；失败/超时时打印最后 100 行。`--server-log` 实时打印全部服务器输出，
`--outfile=<path>` 落盘。`--clients=0` 时跳过全部玩家相关套件（`needsPlayer`）。

产物与缓存（`tests/quickjs/out/`、`tests/e2e/.work/`、`tests/e2e/.paper/`、测试插件的 `.yeow/` 与 `dist/`）不纳入版本控制。

## 目录

```
tests/
  run.mjs                      # 统一入口（先打印测试平台信息；含协议能力自检）
  package.json                 # 测试依赖（@yeow/test-client / minecraft-protocol / minecraft-data / systeminformation / esbuild / adm-zip）
  lib/
    protocol.mjs               # 协议能力层（re-export @yeow/test-client/protocol；版本差异单一事实来源）
    mc.mjs                     # 假玩家客户端（观测缓冲 + 行为封装；版本差异委托 protocol.mjs）
    {proc,serverjar,systeminfo,report,theme}.mjs
  quickjs/
    build.mjs
    java/yeow/tests/quickjs/{Runner,Assert,Cases}.java
    cases/*.js
  e2e/
    harness.mjs                # CLI：选适配器（--platform）→ runSuite
    suite.mjs                  # 平台无关套件核心 + 上报端点（/config /ready /report /event）
    interactions.mjs           # 客户端协同**步骤清单**（send/pre/ack/skip）
    client-script.mjs          # 步骤执行器（事件驱动闭环）
    protocol-selftest.mjs      # 协议能力层自检（纯 Node；quickjs 层）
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



