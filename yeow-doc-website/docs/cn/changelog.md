# 更新日志

> 从 2026-08-08 开始记录。**简短版本**：每日条目一览（相邻日期合并为「日期区间」）。详细版本见仓库根目录 `changelog.md`。

---

## 2027-01-01

### 0.9.1 补丁发布

> 运行时 / API / 脚手架 / @yeow/test-client 补丁发布。

- **运行时 0.9.1**：本地测试桥、插件测试钩子（`test.ready/emit/handle`）、Paper/Folia 控制台；已发布 Hangar + Modrinth（平台版本含 26.3）。
- **yeow-api 0.9.1 / create-yeow 0.9.1**：测试 API 导出；模板 `npm test`、`yeow-api ^0.9.1`、0.9.1 资产。
- **@yeow/test-client 0.1.2**：bridge `ready/waitForEvent/probe`、Folia 夹具、`port: 0`、`waitForLog`。

### @yeow/test-client 初始实现（开发者虚拟客户端）+ Paper 26.3 适配

- **@yeow/test-client**：主仓库顶层新包，基于真实协议的虚拟客户端；提供 TS SDK（连接/聊天/命令/Tab/移动/视角/潜行/挖掘/使用/背包/重生/状态/事件/raw）、本地 daemon HTTP/SSE API、CLI；声明 1.18.2–26.3 共 8 个版本；已对 Paper 26.3、1.21.4、1.19.4 冒烟。详见包内 `PLAN.md`。
- **已知限制**：1.19–1.20.4 离线 `command` 不可用（signed chat）；1.21.8/26.1.2/26.3 `sneak` 暂为 `approx`。e2e 迁移、模板 `npm test`、插件探针与 NeoForge 控制台后续进行。
- **Phase 2 基础**：Paper 服务器夹具（`launchServer`/`launchYeowServer`）与 Yeow 运行时测试桥（回环 + token，状态/插件/控制台/reload/日志）已落地并验证（Paper 26.3 + minimal 插件）。
- **模板与 e2e**：`create-yeow` 模板加入 `npm test`（构建 + Paper 夹具 + 测试桥 + `/ping` 断言，已用 0.1.0 验证）；`tests/lib/protocol.mjs` 改为复用 `@yeow/test-client/protocol`，e2e 回归正常（26.3 仅既有 sneak 失败）。
- **夹具增强**：服务器夹具支持 Paper/Folia 自动下载与测试桥，`port: 0` 空闲端口、`waitForLog`；Folia 1.21.4 已验证。
- **发布准备**：`@yeow/test-client@0.1.0` 依赖固定，新增 `publish-test-client.yml`（OIDC；`test-client-v*`/dispatch）；首次手动发布后配置 Trusted Publisher，之后由 workflow 发布。
- **插件测试钩子**：`yeow-api` 新增 `test.ready/emit/handle`，运行时 `test` 通道 + `/v1/events` / 反向探针；`TestBridgeClient` 增加 `ready/waitForEvent/probe`（待下一次发布随 npm 分发）。
- **0.1.1 发布与 CI**：`@yeow/test-client@0.1.1` 已由 Trusted Publishing workflow 自动发布；CI 修复 YAML、e2e 类型检查依赖与 Folia 时序波动（Folia core 在 2 核 runner 上标为 advisory），最新 CI 通过。

- **运行时**：Adventure 5 文本兼容——`parseMessage` 改用 builder `arguments(...)` + `ComponentLike.asComponent()`，同时支持 Paper 1.21.4（Adventure 4.20）与 26.3（Adventure 5.2）；用 Paper API 26.3.build.278-stable 编译及单测通过。
- **测试矩阵**：新增 Paper 26.3（JDK 25、protocol 777、build 278）；假客户端对 26.2+ 回退 `@wp2508/minecraft-protocol@1.69.10` / `@wp2508/minecraft-data@3.111.9`（精确固定，`overrides` 隔离）；新增 `teleport_confirm` 坐标、`tick_end`（避免 26.3 invalid_player_movement 踢人）、`white-list=false` 适配；`protocol-selftest` 增 26.3。
- **结果**：Paper 26.3 full 162 passed / 1 failed（仅既有 `client-sneak-event`；含 block-bench 163/1）；矩阵回归 1.21.4 paper/folia 全绿、26.1.2 paper 162/1。26.2 暂未列入，NeoForge 仍验证 26.1.2。
## 2026-12-31

> Modrinth 发布接入 + 关联包仓库整合。

- **Modrinth**：`release.mjs` 支持 Hangar + Modrinth 双发（`MODRINTH_API_KEY`）；已发布 `0.9.0-paper` / `0.9.0-folia`，项目主页更新（含 wiki_url 修正）。支持 `--modrinth-page-file` / `--sync-page-only`。
- **关联包**：统一到独立仓库 `iYeXin/yeow-packages`；`yeow-command 0.3.1` / `yeow-server 0.3.1` / `yeow-fflate 0.4.1` / `yeow-docs 0.1.2` 适配 `yeow-api ^0.9.0`；单一 `publish.yml` 按 `package` 参数（或 `yeow-<name>-v*` 标签）按需发布，npm 受信发布字段 `iYeXin` / `yeow-packages` / `publish.yml` / 空环境 / `npm publish`。详见根 `changelog.md`。

> 核心规范缺口修复 + Core 一致性套件 + 插件开发者兼容性文档。

- **核心事件修复**：`playerChat` 在 Paper/Folia 改用 `AsyncChatEvent` 并同步派发（`message` 改写、`cancelled` 取消生效，`format` 废弃）；NeoForge `entityDamage` 改用 `LivingIncomingDamageEvent`（真取消），`cause`/`deathType` 统一 R1 伤害类型键；值域与事件页补充字段级档位与出生点 `yaw/pitch` 说明。
- **Core 一致性套件**：`node tests/run.mjs core`（默认 Paper，`--platform=folia|neoforge` 可切换；只跑 Core 档），接入 CI；Paper 24/24、Folia 24/24、NeoForge 23/23 通过（NeoForge 首跑暴露的 `player.setDisplayName` 往返缺口已修复）；`full` Paper 158 通过 / 1 失败（既有 `client-sneak-event`）。
- **英文文档站冻结**：英文站顶部横幅与 README 声明「只读归档，不再常规更新」，中文文档站继续维护；三档规范生成脚本默认只处理中文，`consistency` 不再校验英文文档。
- **插件开发者文档**：新增 [跨平台兼容与三档规范](https://cn.yexin.wiki/yeow/v1/api/compatibility)（cn/en，含按模块档位速查）；`api/text.md` 增加三档与降级表；`v1-pre` 更新已落地/剩余规划。详见仓库根 `changelog.md`。

- **缺陷修复**：NeoForge 的 `broadcast`/BossBar/计分板/Inventory 标题/物品名与 lore 统一解析 MiniMessage；游戏规则 R3 统一为规范化 camelCase 并补齐三平台历史别名、未知规则写入返回 `false`；Folia `world.getPlayers` 改为世界范围，`world.getEntities`/`getNearbyEntities` 降为标准档并标 `approx`；权限拒绝与 debug 错误补 `code`；Core 套件增加文本渲染、规则别名与世界玩家断言（Paper 25/25、Folia 25/25、NeoForge 24/24）；e2e jar 稳定性阈值 60s→2s。详见仓库根 `changelog.md`。

- **规范措辞收窄**：MiniMessage 的「不得暴露原始标签」承诺仅覆盖**已识别的受支持标签**；未识别的自定义标签按平台解析器处理（可能原样输出）。同步 `tiers/values/text/compatibility`（中文文档）。
- **能力模型扩展**：`supports()` 新增 `text:` / `format:` / `value:` 查询（`getEnv().capabilities` 覆盖 tasks/events/text/formats/values）；`spec.level` 按五类综合后 NeoForge 诚实降为 `core`（标准档文本/格式缺口）；`spec-support.json` 声明 NeoForge 的 `message-key-localization`、`item-meta-full`、`world-type` 缺口。**错误码兜底**：新增 `ErrorEnvelope` 为仅含 `err` 的通道错误补 `code: error`，WorkerThread 错误补码。Core 套件扩展 command/permission 控制帧与 playerQuit 断言后三平台仍全过（Paper/Folia 28/28、NeoForge 27/27）。

- **npm 受信发布**：新增 `.github/workflows/publish-npm.yml`（GitHub OIDC，无 `NPM_TOKEN`），为 `yeow-api`/`create-yeow` 补 `repository` 字段；npm Trusted Publisher 配置字段见 AGENTS.md。详见仓库根 `changelog.md`。
## 2026-12-18

> 规范三档化开端：新增「三档规范」定义页（Core/Standard/Extension）；重修值域附录（去 Paper 枚举、游戏规则版本化、方块状态清单收敛、值域分档）。

- **三档规范**：新增 [三档规范](https://cn.yexin.wiki/yeow/v1/specifications/tiers)（cn/en）——核心（MUST）/ 标准（SHOULD）/ 扩展（MAY）定义、支持度（`full`/`approx`/`none`）与硬规则；首版摘要：任务 110/114/9、事件 21/13/7、控制帧全核心。
- **值域附录**：三档化重组；核心值域不再含 Paper 专有枚举；`Sound` 改为 R1 键（如 `minecraft:block.note_block.pling`）；游戏规则为版本相关标准值域（26.x `advanceTime` 等，入参兼容旧别名）；删除方块状态完整键清单；`UNKNOWN` → `minecraft:generic`。详见仓库根 `changelog.md`。

- **分档元数据与核心清单**：新增 `spec-tiers.json` 与 `scripts/spec-tiers.mjs`；各任务/事件模块页顶部生成「档位速查」；新增 [核心规范清单](https://cn.yexin.wiki/yeow/v1/specifications/core)。`consistency` 新增档位覆盖与生成物同步校验。详见仓库根 `changelog.md`。
- **能力矩阵**：新增 [能力矩阵](https://cn.yexin.wiki/yeow/v1/specifications/capability-matrix)（Paper/Folia/NeoForge × 档位，由实现生成）；`consistency` 同时校验其生成物。

- **运行时能力与错误语义**：`getEnv()` 新增 `spec.level` 与 `capabilities.tasks/events`，新增 `supports('task:…')` / `supports('event:…')`（旧运行时 Core-only 兜底）；任务错误对象新增 `code`（`not-implemented` 等），未实现统一为 `Not implemented: <type>`。详见仓库根 `changelog.md`。

## 2026-10-23 ~ 2026-10-24

> 0.9.0（破坏性）：事件注册重塑为 `event.on`（默认，运行时等待处理）/ `event.manual`（异步决定后归还）/ `event.subscribe`（只读、完全不阻塞）；`eventWatch`、`eventIntercept` 移除；新增 `event`/`command` 命名空间；`Material`/`Gzip` 改小驼峰；命令补全标志改 `manualComplete`。详见仓库根 `changelog.md`。

- **事件**：默认 `event.on`（可改事件、运行时等待；返回 Promise 即立即归还、同步段写入生效）、按需 `event.manual`（`complete(result)` 与字段赋值合并回写）、进阶 `event.subscribe`（只读、不阻塞）；`eventOff` 通用
- **命令**：新增 `command.register`（与 `registerCommand` 同物）；`manualRelease` → `manualComplete`；自动模式 completer 返回 Promise 时 dev 模式告警一次
- **命名空间**：`Material`→`material`、`Gzip`→`gzip`；新增 `event` 命名空间；命名空间成员都保留等价顶层导出
- **上报**：`debug.reportError` → `debug.report`（`type` = `jserror` / `warning`，旧名仍兼容）；新增 `reportWarning()`；yeow-api 自动检测"事件结束后写字段 / 只读订阅写字段"并上报 `event.write-after-release` / `event.write-readonly`
- **预警**：同类告警改为**每个 30 分钟窗口最多提醒 3 次（可配）并附带计数**，超限只计数、下个窗口附带合计；粒度改为 (code, 插件)；顺带清理提醒状态泄漏、失效的配置默认值与死配置键
- **Folia**：补齐 `/yeow` 管理命令（core `AdminCommand`，两平台共用）、事件/补全插桩与 fill 基准；**预警/自恢复时间源接通**（`FoliaScheduler` 每 tick 上报 tick 耗时与队列深度，此前窗口从未产出）；`scheduler.saturated` 在 Folia 上停用（指标口径不同）、积压告警文案按平台改写；停用阶段资源清理、权限检查退订；e2e 平台差异改为 skipped 并新增 `profile:window-data` 探针（`full-folia` 141/0/2、Paper `full` 143/0）
- **NeoForge（开发预览，不发布）**：新增独立 Gradle 工程 `yeow-runtime/jvm/neoforge`——运行时是 NeoForge **模组**（前置），Yeow 插件只支持 `.yeow.zip`；分层为**平台中立的 `common`** + **每 MC 行一个薄版本层**（26.1 / 26.2 / 26.3 共用同一份版本层源码，一版一 jar，`mods.toml` 锁行）；权限收拢到 Yeow 模型（`onPermissionCheck` → 节点默认值）、命令走 Brigadier；三个版本各 16/16 冒烟通过
- **脚手架**：位置参数项目名、横幅真实版本、`.gitignore` 补齐而非覆盖、dev-server 清理旧版本运行时 jar
- **文档**：事件 API 与事件桥/协议页按三种注册重写；命令补全失败模式与 `args` 语义；`fs` 存在性/目录语义；方块事件补 `world`；清理残留同步措辞
- **测试**：`full` 新增 `event-manual-merge` 回归用例；e2e 插件迁移到新 API
- **版本**：16 处版本身份升到 0.9.0；桥按同一源码重建以对齐版本


## 2026-10-17

> 0.8.0：移除同步 API（破坏性）、事件注册拆分为订阅/拦截、权限检查独立；测试套件加入多版本矩阵并行与假客户端载荷。详见仓库根 `changelog.md`。

- **API**：删除 127 个 `*Sync` 名字 / 140 处声明、81 个同步属性访问器（保留 `Player.inventory`、`BossBar.handle`）、`callBatch` 与 `call` 导出；字段访问统一为 `await x.getXxx()` / `await x.setXxx(v)`；补齐 `world` 的时间、天气、雷暴、难度、出生点共 10 项方法与 `Player.getName()`；新增只读快照 `player.snap()` / `entity.snap()` / `world.snap()`
- **控制面**：`registerCommand` / `registerPermission` 返回 `Promise`，`http.listen` 返回 `Promise<HttpResult>`，`eventWatch` 返回带 `ready` 的订阅句柄
- **事件**：`eventOn` 更名 `eventWatch`（订阅，只读、不等待），新增 `eventIntercept`（拦截，可修改并等待 `event.complete`）；`event.subscribe` 增加 `mode: "watch"`
- **权限检查**：从事件体系移出为 `onPermissionCheck(handler)`（`permission.subscribeCheck` / `permission.complete`，支持 async handler）
- **运行时**：`event.complete` / `command.tabComplete` 改用 `noReply`（事件结束不再阻塞 JS 线程）；`service` 注册与查询改回调返回；`getEnv()` 不再包含 `timestamp`
- **验证**：Paper `full` 139/0；Folia `full-folia` 133/6（6 项为已知项：2 项平台差异 + 4 个依赖 `/yeow` 管理命令的探针）；12 行矩阵 Paper `138/0`、`135/1`、`137/1`，Folia `132/6`、`129/7`、`131/7`
- **文档**：事件两种注册、快照、异步 API、权限检查独立等页面改写（cn + en），站点已发布

## 2026-09-24 ~ 2026-09-27

> 0.7.0 破坏性开发（暂不发布）：消息协议统一 + 运行时跨版本兼容 + 测试套件多版本矩阵。

- **消息协议统一（0.7.0，破坏性，暂不发布）**：上行统一为 `$send(channel, t, p)`、下行统一为 `$hm(t, p, r)`（桥层新增多参 `callHandleArgs`），移除 JSON 信封嵌套与 `PluginThread.normalize` 过渡层；quickjs-wrapper 0.7.0；版本全面升 0.7.0。完整变更见仓库根 `changelog.md`

- **运行时跨版本兼容**：编译目标 Java 17（class 61，旧版 Paper 可加载）；Folia in-flight 回收（原子守卫，解开事件 / 同步 5s 闭环）；任务 id 归 core（提交时分配、随调度器签名下传，平台只携带）；命名空间键 → 旧版常量名回退 + `Registry` 兼容 shim；命令建议树 `syncCommands()`；`GameRule` 按声明类型强转；事件桥补 `world` 字段 / 修复兄弟事件串扰 / 异步事件跳目标 region；方块 PDC 非 tile entity 显式报错

- **测试套件**：统一入口 `node tests/run.mjs <quickjs|full|full-folia>`；上报走 HTTP（`/config` / `/ready` / `/report` / `/event`）；**测试主进程逐用例驱动客户端**（`/client-next`，用例隔离、单例失败不影响其它）；版本协议按 minecraft-data 推导（`tests/lib/protocol.mjs` + 自检）；多版本矩阵 `--mc-versions=<a,b>|matrix`；平台无关套件核心 + 适配器；测试插件改为标准 Yeow 项目（多模块 `--suite` 过滤 + 轻量 `minimal`）；世界默认固定种子（可关）、实体按地形择地

- **矩阵结果**（实测，统一口径 **通过 / 未通过**）：Paper — 1.18.2 通过 120 / 未通过 0；1.19.4 / 1.20.4 通过 117 / 未通过 1；1.21.1 通过 120 / 未通过 0；1.21.4 通过 120 / 未通过 0；1.21.8 通过 119 / 未通过 1；26.1.2 通过 119 / 未通过 1。Folia — 1.19.4 / 1.20.4 通过 115 / 未通过 3；1.21.4 通过 118 / 未通过 2；1.21.8 通过 117 / 未通过 3（1.21.1 上游无构建）

- **文档**：统一帧签名（`AGENTS.md` / `CONTRIBUTING.md` / `README.md` / `tests/README.md` / 消息规范 cn+en）；同步调用自锁警告；环境要求 Java 17+；Folia 指南重写

## 2026-09-19

- 测试套件：新增测试平台信息输出（CPU/内存规格，`systeminformation`）与假玩家 e2e（`minecraft-protocol`，离线 1.21.4 客户端；`e2e-players` 订阅 `playerJoin` 并经 `player.get` 校验，harness 交叉校验用户名）；新增 `tests/package.json`

- 测试插件改为标准 Yeow 项目（TypeScript + `yeow-api` 相对依赖），由 `create-yeow` 的 `build.js` 构建（不再手写 `main.js`）；修复 `util:gzip.compress` 未指定 `level` 时被误拒（放宽为 `-1..9`）

- e2e harness：默认不打印服务器输出（失败时打印尾部；`--server-log` 实时、`--outfile` 落盘）；运行时 jar 优先取本地最新构建

- e2e 场景扩展（server/material/util 异步/fs 目录/命令注册+派发/玩家定向消息 + 客户端 systemChat 校验，断言附 info）；修复 full 成功路径未显式退出导致的约 30s 结束延迟

## 2026-09-18

- 测试套件重写为两层：`node tests/run.mjs simple`（QuickJS 桥测试组件 + runtime `mvn test`，不启动服务器）与 `node tests/run.mjs full`（实机 Paper + 测试插件断言，结果经 `[YEOW-E2E]` 哨兵回传）；新增顶层 `tests/`，QuickJS 组件为独立零依赖 Runner（`--filter`/`--json`），e2e 插件放入 `tests/e2e/plugins/` 即自动纳入；full 层含通信层性能基准（`debug.payload`，固定小规模，回传 mean/p50/p99/max）。用法见 `tests/README.md`；实现变更须在同一次改动中同步更新对应测试组件（见 `AGENTS.md`）

- quickjs-wrapper：polyfill 的 JS 引导改为 `native/polyfill/js/` 资源，由 `build.mjs` 生成 C 头并主持构建（调用 zig）；许可由 Apache-2.0 改为 MIT

- `getEnv()` 时间戳字段 `now`（epoch 微秒）→ `timestamp`（epoch 毫秒，微秒精度）；版本 0.6.1 → 0.6.2（暂不发布）

## 2026-09-13

- **yeow-runtime 0.6.1**：强制终止鲁棒性——`QuickJSContext` 线程亲和守卫（跨线程调用除 `interrupt()` 外抛错，避免 use-after-free/崩溃）；原生中断不可捕获（`catch`/`finally` 吞不掉），无法终止时遗弃+隔离引擎（`postMessage`/`ping` 丢弃、其 `$send` 立即触发不可捕获中止）并重建实体（**遗弃为临时**：卡住调用返回/检查点触发即自毁回收，仅永不返回者泄漏）；作为**平台通用行为**写入运行时环境标准（新增「卸载与强制终止」节：两条强制要求——**顺序与受控终止**、**优先优雅卸载**——另附**示例流程**，插件与 Worker 同适用），`runtime-warning` / `advanced/lifecycle` 链接引用

## 2026-09-12

- quickjs-wrapper 重写为 Yeow 专用桥：原生层 C + **Zig 0.16** 单工具链构建（六平台交叉编译），Java 包名 `wiki.yexin.quickjs`，仅保留 evaluate / 全局函数上下行 / job 泵 / 中断；Maven 组 `io.yeow` → `wiki.yexin`，新构件 `wiki.yexin:yeow-quickjs`
- 新增**原生 polyfill**（`quickjs-wrapper/native/polyfill/`，C，随上下文创建注入，不改 QuickJS 源码）：`performance.now()`（零点为**上下文创建**时刻）/ `performance.timeOrigin`（单调高精度时间）与原生 UTF-8 版 `TextEncoder` / `TextDecoder`；yeow-api `global.d.ts` 声明 `performance`
- JS↔Java 链路清理（仅 JSON 路径）：`$hm` 绑定句柄、微任务泵合并为单次 JNI `drainJobs()`、异步回调 `cbMessageRaw` 直接拼装结果 JSON、批量同步结果直接拼接数组、字符串 ASCII/BMP 快路径
- **原生服务强制声明**：`yeow.config.json` 必须声明 `native`（构建时校验：有 `service:registerNative` 权限但清单为空 / 文件缺失 → 构建失败；加载时为空 → 拒绝加载）；`registerNativeService` 校验 serviceId、二进制路径、SHA-256，缺一即拒绝；**移除目录模式**（仅单文件）；`native-service-allow-untrusted` 保留（声明 ≠ 可信）
- **统一权限门控 + Worker 权限/销毁**：主插件与 Worker 共用 `PermissionGate`（所有消息节点受控、`task:*` 默认拥有、deny 优先、allow 不可提权）；`createWorker({ permissions: { allow?, deny? } })`；新增 `worker.destroy()`
- 版本 0.5.3 → 0.6.0（runtime core/paper/folia、yeow-template、create-yeow、quickjs）；模板内置 jar 同步为 `yeow-runtime-0.6.0.jar` / `yeow-runtime-folia-0.6.0.jar` / `yeow-template-0.6.0.jar`；yeow-api 0.5.0 → 0.6.0
- **原生服务协议 v2（破坏性）**：TCP 由 JSON line 改为帧协议（header JSON + raw/分块 body），支持原始二进制与流式；`serviceRequest` 返回 fetch 风格 `Response`（`json()`/`bytes()` 等）；事件语义不变；顺带修复出站帧并发交错、shutdown 缺帧、无大小上限
- **service API 改 OOP（破坏性）**：注册返回 `PluginService`/`NativeService` 句柄，新增 `getService`/`hasService`（含非原子性警告）与 `unregister`；`Service` 基类含 `request`/`subscribe`，`PluginService` 含 `token`/`publish`，`NativeService` 含 `ready`/`onTerminate`；运行时 `service` 通道新增 `info`/`unregister`，`request`/`response` 支持 `headers`、请求支持超时；移除函数式 `serviceRequest`/`serviceSubscribe`/`servicePublish`
- **文档**：service 文档重构为三种场景（插件自身提供 / 依赖包纯调用 / 依赖包内嵌服务），自包含设计移至最复杂场景
- **移除实验性集成能力**：删除「插件适配器规范」与「Java 插件集成」（`requestService`/`subscribeService`）文档、相关代码（`requestJava`/`subscribeJava`、`registerPluginEntity(PluginEntity)` 重载）与站点导航；未来可能并入主线
- **插件包缓存阈值**：新增 `assets.cache-max-bytes`（默认 30 MiB），超过不再缓存到内存（回退 ZipFile 直读）；`<=0` 不限制
- **`/yeow load` 增强**：路径找不到时回退 `plugins/Yeow/<path>` 与 `plugins/Yeow/<name>-<version>.yeow.zip`（忽略大小写、精确优先、多版本取最新）
- CI 重写：Zig 构建 + 冒烟测试，`v*` 标签自动发布 `yeow-quickjs.jar`

## 2026-09-06

- yeow-runtime 0.5.2 → 0.5.3：资源内存缓存（加载时预解析，默认启用）+ `__plugin.version/author` 修复 + 移除原生动态审批改配置开关（默认允许并警告）+ 配置缺失字段自动合并写回；yeow-template / create-yeow 同步至 0.5.3

## 2026-08-26

- 文档：`setMotd` 会写入 `server.properties` 持久化——动态 MOTD 请用 `serverPing` 事件回写（不落盘）
- yeow-runtime 0.5.1 → 0.5.2：挂起自恢复（30s告警/120s自动重载，默认启用，冷却300s/最大3次）+ BudgetScaler 编码修复；yeow-template 同步至 0.5.2

## 2026-08-21

- yeow-runtime 0.5.0 → 0.5.1：修复 Adventure 4.20+ TranslatableComponent.args() NoSuchMethodError（Paper 26.2 兼容）
- yeow-template 0.5.0 → 0.5.1：依赖 runtime 0.5.1
- 模板 jar 全量同步至 0.5.1

## 2026-08-20

- 版本 0.5.0：yeow-api / create-yeow / yeow-runtime / yeow-template 全量升版（BossBar/Scoreboard OOP + 消除 uuid 摩擦的破坏性发布；模板依赖 yeow-api ^0.5.0）
- API 重构：BossBar / Scoreboard 改 OOP；消除「必须传 uuid」摩擦（potion/advancement/sound 上移为实例方法，目标参数接受对象）
- 值域附录结构调整：方块状态直接维护 + 新增参考实现部分
- 方块状态 state 保留类型（数字/布尔）
- 方块状态：新增常用键值规范表
- 新增 `Material.getMaxDurability`（及同步版）
- 文档整理：API 索引重写与 ⭐ 标记重订 / 任务·事件统计核对 / 去日期标注 / 值域引用 / http-server 删例
- 开发模式热重载允许重新加载权限（修改 `permissions` 后热重载即生效）

## 2026-08-19

- fetch `arrayBuffer` + init.js 拆分为 polyfill.js（TextEncoder / TextDecoder）
- util 命名约定：默认异步、Sync 后缀 + 全局 TextEncoder/TextDecoder
- 游戏规则值域：出参驼峰 + 入参真正宽松

## 2026-08-18

- 新增 `world.isChunkGenerated`
- 移除 `Player#setBorder`（客户端边界；保留 `world.setBorder*`）
- assets 通道：移除权限拦截 + dest 强制限定插件目录

## 2026-08-17

- 版本升级 0.4.2 / 0.4.3 / 0.4.4（yeow-api / create-yeow）
- http.request 响应体 Uint8Array 化 + fetch 按需解码（responseEncoding、body 二进制、移除 requestSync）
- `$_send` 闭包化：外部仅可用 `$send`
- 新增 debug:payload（载荷回显）
- dev-server：移除代理能力
- 修复 getItemInMainHand NPE（attributeModifiers 为 null）
- 修复并发事件模式字段回写失效（deathMessage 等）
- Player 继承 LivingEntity / Entity（setVelocity 等可用）

## 2026-08-16

- yeow-fflate 0.3.1：ZipReader
- 版本升级（0.4.1 / 0.1.2）
- 新增 `player.sendBlockChange`（客户端假方块）
- 一致性修复（整体通读审查）
- http-server respond：body + encoding（移除 bodyBase64）
- yeow-server：mount / mountAssets 目录请求尝试 index.html
- fs.list 返回条目名（不再泄漏绝对路径）

## 2026-08-15

- 值域附录结构调整：平台枚举直接维护 + 版本变迁域规则化
- 值域格式统一（R1-R5 框架）：药水/粒子/属性键化 + 附录补全
- 协议/API 一致性修订（P1-P4）：实体类型键化、枚举小写、物品/坐标统一
- dev 模式栈追踪修复：未处理 rejection 也能还原完整异步链（P1-P6）
- init.js 修复：interval 实参 / GC 冲刷 / fetch 悬挂 / 双份日志
- dir 通道并入 env（pluginDir）+ log 通道等级支持
- 事件处理器抛错不再悬挂事件桥（event.complete finally 释放）
- 移除 dedupe 插件：yeow-api 多副本可安全共存
- fs API：二进制优先（Node 风格编码）+ 移除 Base64 专用 API
- assets.read 合并：默认 Uint8Array + 显式编码
- 版本升级（0.4.0）
- 流式 API：文件流 + 分块 gzip；util 上限可配置；http 回调修复
- yeow-utils 拆分为 yeow-command + yeow-server（独立 npm 包）
- 版本升级（0.3.10 / 0.1.30）

## 2026-08-14

- 三项修复：dev-server 中文乱码 / 事件 player 零往返构造 / 日志前缀对齐
- PlayerDeath 幽灵触发：根因已定位并修复
- 任务内触发事件 → 5s 死锁（Paper 调度器）修复
- Paper 调度器恢复拆分前线程模型（setBlock 吞吐回归）
- 新增 util 通道（gzip + UTF-8 ↔ 字节转换）
- Profiler：虚拟插件（Worker）默认不告警心跳超时
- CommandBuilder 重载匹配校验 enum 值
- path 模块兼容 Windows 反斜杠路径

## 2026-08-13

- 回调系统跨代串扰修复（PlayerDeath 幽灵触发根因）
- yeow-utils Command API 支持 Permission 对象
- 版本升级（0.3.2 / 0.1.23）
- Timer 通道修复（三项）
- 事件回写字段扩展（常用稳定字段）+ Folia 对齐 Paper
- 事件回写机制扩展（三种方式）与死亡消息回写
- Folia 调度器加固（幽灵执行封堵 / LOW 饿死保护 / 卸载清理）
- 版本升级（0.3.0 发布）
- API 覆盖扩充（Entity / WorldBorder / Tab / 批量任务 / Inventory 内容物）
- Folia：任务 / 事件 / 权限与 Paper 全对齐
- Folia：实机验证修复
- Folia：调度器 v1 打磨与看门狗
- PDC / ItemStack API 扩展
- Inventory 统一重构
- 文档（事件重入死锁专节等）
- 运行时修复：8 项审计确认 Bug
- quickjs-wrapper 3.9.0：`QuickJSContext.interrupt()`
- 任务执行器审计修复：30 项
- 文档结构优化

## 2026-08-12

- Folia：调度器脚手架 + 运行时拆分收尾

## 2026-08-11

- 运行时架构：core / paper 双模块拆分
- 协议层：instance id 不透明句柄
- 调度修复

## 2026-08-10

- 调度器：事件自旋无预算排空

## 2026-08-09

- 权限系统（permissionCheck / registerPermission）
- CommandSender 类型重构
- Java 插件集成 API
- dev-server AI / headless 模式
- 文档与模板

## 2026-08-08

- 文本与 Message 对象
- Worker API（虚拟插件）
- HTTP / yeow-utils
- 其他 API
- 文档站与 AI 工作流
