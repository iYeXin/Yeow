# AGENTS.md

本文件面向在本仓库工作的 AI 代理。先读「依赖链」与「微妙依赖关系」再动手；改动前对照「维护注意事项」与「迭代同步要求」。

---

## 1. 组件与构建依赖链

构建/发布必须按依赖顺序进行（`<v>` 为版本号，当前 0.9.1；桥版本由 `quickjs-wrapper/CHANGELOG.md` 决定）：

```
quickjs-wrapper/            node build.mjs jar
   │  (node 代码生成 native/polyfill/js/*.js → js.generated.h，再 zig build)
   │  mvn install:install-file → wiki.yexin:yeow-quickjs:<quickjsVersion>
   │  ⚠ 必须在含 pom.xml 的目录下执行（如 yeow-runtime/jvm 加 -N；quickjs-wrapper 无 pom 会失败）
   ▼
yeow-runtime/jvm/           mvn clean install
   │  core → paper / folia（shaded：core + yeow-quickjs + gson(→ yeow.lib.gson) + snakeyaml）
   │  拷贝 paper/target/yeow-runtime-<v>.jar、folia/target/yeow-runtime-folia-<v>.jar
   ▼
create-yeow/templates/default/.yeow/assets/     ← 三个 jar 必须与此处文件名一致
   ▲
yeow-template/              mvn package（依赖 m2 中的 yeow-runtime:<v>）
   │  拷贝 target/yeow-template-<v>.jar → 同上 assets/
   ▼
create-yeow 生成的插件项目   .yeow/build.js、.yeow/dev-server.js 从 assets/ 读取这三个 jar
```

插件侧（开发期，与上面解耦）：`yeow-api`（TS 源）由 `create-yeow` 的 esbuild 打包进插件；`yeow-dev` 是构建期虚拟模块，由 `.yeow/yeow-assets.mjs` 拦截，不实际加载。

**NeoForge（开发预览，不发布，多 MC 行）** 是**独立 Gradle 工程** `yeow-runtime/jvm/neoforge`，
**不在**上面的 Maven reactor 里：先 `mvn install` 让 core 进 m2，再
`cd yeow-runtime/jvm/neoforge && gradle :versions:26.1:build`（ModDevGradle 2.0.148；当前构建矩阵
**26.1 / 26.2 / 26.3**，版本层需 JDK 25，common 用 JDK 21）。产物是**每个 MC 行一个 NeoForge 模组**
（`yeow-neoforge-<mc>-<v>.jar`，前置）；Yeow 插件在 NeoForge 上**只支持 `.yeow.zip`**（不做模板 JAR），
数据根是 `<gameDir>/yeow/`。

---

## 2. 微妙依赖关系（改一处必须顾及另一处）

**版本同构**
- `yeow-runtime/jvm/pom.xml` 的父 `<version>` 被 core/paper/folia 的 `<parent><version>` 引用；同时该文件的 `<quickjs.version>` 决定 core 依赖哪个桥版本。
- `yeow-template/pom.xml` 的 `<version>` 与它依赖的 `yeow-runtime` `<version>` 必须与运行时一致。
- `create-yeow/package.json`、`create-yeow/templates/default/package.json` 的 `yeow-api` 依赖范围、`yeow-api/package.json` 三者联动（见 §4）。
- 桥没有版本清单文件：`quickjs-wrapper` 的版本只写在 `CHANGELOG.md`，安装到 m2 时用 `-Dversion=` 指定，必须等于运行时的 `<quickjs.version>`。

**模板资产 jar 是"钉死的文件名"**
- `create-yeow/templates/default/.yeow/build.js` 硬编码 `assets/yeow-template-<v>.jar`；`dev-server.js` 硬编码 `assets/yeow-runtime-<v>.jar`。改了版本号就必须同步改名 + 更新这两处引用，否则脚手架报文件缺失。
- 这三个 jar 是**提交进仓库的二进制**（`.gitignore` 里 `*.jar` 的例外 `!create-yeow/templates/default/.yeow/assets/*.jar`）。不要把 `target/` 的直接提交。

**通信层跨越 Java / JS / API 三层**
- 运行时的 JS 桥是 `yeow-runtime/jvm/core/src/main/resources/js/init.js`（打进 core jar）：定义 `$send`、`$hm`、`console`、定时器、`_registerCallback`；`$_send` 被闭包持有并从全局移除。
- `PluginThread.inject()` 在 `evaluate(init.js)` **之前**注入 `__plugin`、`$dev`、`$binary`（= `BinaryCodec.ENABLED`，二进制传输默认停用）。`init.js` 读取 `globalThis.$binary` 决定 `$send` 走二进制还是 JSON。
- `yeow-api` 依赖 init.js 注入的全局（`$send`、`_registerCallback`、`performance`、`$dev`…），声明在 `yeow-api/src/global.d.ts`。改 init.js 的全局契约必须同步 `global.d.ts` 与 API 实现。
- **统一消息帧**：上行 `$_send(channel, t, p)`（channel 命名空间 + 操作/类型（可空）+ 参数对象 JSON）；处理器直接接收 `(t, p)`，无中间包装对象。下行 `$hm(t, p, r)`（桥层 `QuickJSContext.callHandleArgs` / 原生 `nativeCallHandleArgs` 多参投递，载体 `yeow.channel.DownMessage`）。改帧契约必须同步 init.js、`PluginThread`/`WorkerThread`/`RuntimeCore`、`yeow-api` 与消息规范文档（`yeow-doc-website/docs/cn/specifications/**`；英文站已冻结，不再更新）。
- 事件键是 **camelCase**（`playerJoin`/`playerQuit`…），由 `EventBridge.EVENTS`、`FoliaEventBridge` 与 `yeow-api` 的 `EventMap` 三处共同定义，必须一致。
- 事件注册三种：**监听**（`eventOn`，默认）与**手动**（`eventManual`）都会让运行时等待 `event.complete`（`yeow-api` 在 handler 返回／调用 `complete()` 时自动发；手写插件需自己发），否则事件桥阻塞至超时；**订阅**（`eventSubscribe`）只读、无需释放，运行时也不等待它。
- 权限检查**不是事件**：独立的 `permission.subscribeCheck` / `permission.complete` 请求-响应（`yeow-api` 的 `onPermissionCheck`），与事件桥无关（`PermissionBridge` / `FoliaPermissionBridge`）。
- **JS 侧上报**：`debug` 通道的 `report`（`type` = `jserror` | `warning`）是唯一入口；旧的 `reportError` 仍被接受（插件里自带的旧 `yeow-api` 副本）。运行时侧解析/开发转发/日志行集中在 `yeow/JSReport.java`；改载荷契约必须同步 `init.js`、`yeow-api/src/report.ts`、`create-yeow` 的 `dev-server.js`（`js-error` / `js-warning`）与 `docs/cn/specifications/message/debug.md`（英文站冻结）。

**调度器去 JSON 化**
- `submitGameSync` 返回 `CompletableFuture<Object>`；平台调度器（`PaperScheduler`/`FoliaScheduler`）的 `finish`/`fail`/`purge*` **不得**做 `gson.toJson`——序列化收归通信层。新增平台实现时遵守此约定。
- 下行消息生产者只把**原始对象**交给队列（`cbMessageObject` 等），由 JS 线程在分发前编码；`MsgQueue.sendJs` 同时接受 String（现成 JSON）。

**权限门控默认策略**
- `PermissionGate.DEFAULT_DENIED`：`fs:server.*`、`fs:outer.*`、`http:*`、`service:registerNative` 等默认拒绝；`task:*` 默认拥有；`worker`/`debug`/`lifecycle` 为内部通道。改默认策略会影响所有插件，需更新 `PermissionGateTest` 与相关文档。

**文档站点**
- **英文文档站已冻结（只读归档，不再常规更新）**：英文站（`vp-roots/en` 顶部横幅 + `docs/en/README.md`）已声明只读；**常规改动只更新 `docs/cn/`（维护中的文档）**，不要更新 `docs/en/`、`docs/en/sitemap.md`、英文侧边栏或英文 changelog。需要显式解冻时再整体同步（脚本传 `--en`）。
- **三档规范工具链（生成物，勿手改）**：
  - `yeow-doc-website/spec-tiers.json` 是分档的唯一事实源（tasks/events/values/text/formats）；`spec-support.json` 记录各平台已声明的 `approx`/`none` 覆盖。
  - `node yeow-doc-website/scripts/spec-tiers.mjs`（`npm run spec-tiers`）生成各任务/事件页顶部的档位速查、`specifications/core.md`（核心清单）与 `api/compatibility.md` 里的档位速查表（`<!-- spec-tier-overview:start/end -->`）。`--check` 校验同步。**默认只处理中文**（英文站冻结）；`--en` 显式解冻时用。
  - `node yeow-doc-website/scripts/spec-matrix.mjs` 生成 `specifications/capability-matrix.md`（Paper/Folia/NeoForge × 档位，✅/≈/⬜）；`--check` 校验。默认只生成中文，`--en` 才会写英文。
  - `node yeow-runtime/spec-capabilities.mjs` 从同样的元数据 + 实现源码生成各运行时 `src/main/resources/yeow/spec-capabilities.json`（`getEnv().spec/capabilities` 的数据源）与 `yeow-api/src/spec-core.ts`（旧运行时 Core 兜底列表）。
  - `tests/consistency.mjs` 依次 `--check` 以上（中文）生成物并校验分档元数据/覆盖表；**改任务、事件、分档或实现后三处都要重新生成**（`--check` 会指出漂移）。
- `sitemap.md`（`docs/cn/sitemap.md`）是**手工维护**的页面索引；`npm run build` 只把 `docs/cn/sitemap.md` 复制到 `create-yeow/templates/default/sitemap.md`，**不会生成行**。新增页面必须手改 `docs/cn/sitemap.md` + `vp-roots/cn/.vitepress/config.mts`（英文站冻结，不再同步 `docs/en/sitemap.md` / 英文侧边栏）。
- 文档内相对链接保留 `.md` 后缀（站点构建重写）；「上次修改」由 VitePress 读取 git 提交日期，勿手写。

**`.gitignore` 的通用规则会误伤**
- `plugins/` 规则会命中 `tests/e2e/plugins/`，因此有反选 `!tests/e2e/plugins/`；`*.jar` 规则命中模板资产，因此有 `!create-yeow/templates/default/.yeow/assets/*.jar`。新增同类目录/资产时要检查是否需要反选。
- 生成物已忽略：`quickjs-wrapper/native/polyfill/js.generated.h`、`tests/quickjs/out/`、`tests/e2e/.work/`、`tests/e2e/.paper/`、`tests/e2e/.folia/`、`tests/e2e/plugins/*/.yeow/`、`tests/e2e/plugins/*/dist/`、`yeow-test-client/.work/`。

**测试工具链**
- `tests/e2e/plugins/*` 是**标准 Yeow 项目**（TS，`yeow-api` 以相对路径 `file:` 依赖）。`tests/e2e/build-plugin.mjs` 会把模板 `.yeow` 工具链复制进项目、把 `yeow-api` 链接到 `node_modules`，再运行 `build.js`——所以模板 `build.js`/`yeow-assets.mjs` 的改动会直接影响 e2e 构建。
- **套件核心 / 适配器**：`tests/e2e/suite.mjs` 平台无关（不假设 JVM）——只做「构建插件包 → 起本地上报端点 → 调适配器启动 → 驱动假客户端协同 → 收集报告 → 汇总」。**上报走 HTTP 而非日志**：套件把端口写进 `plugins/<插件名>/e2e.json`，插件 `GET /config` 取配置（如是否跑方块基准）、`POST /ready` 声明就绪、`POST /report` 回传结果、`POST /event` 上报协同 ack、`POST /client-next` **逐用例请求**客户端执行（**客户端用例顺序由主进程持有，用例隔离、单例失败不影响后续**）；服务器日志只用于诊断与 log 通道标记核验（旧的 `[YEOW-E2E]` 哨兵已移除）。**版本差异是单一事实来源**：`tests/lib/protocol.mjs` 从 minecraft-data 推导包名/载荷/语义 `caps`，客户端编码、协同脚本 `skip` 判定、插件（经 `/config`）三处共用；协同步骤声明在 `tests/e2e/interactions.mjs`（`send`/`pre`/`ack`/`skip`），由 `tests/e2e/client-script.mjs` 执行——**不得再在断言里写版本正则**。假客户端（默认 minecraft-protocol）在 `tests/lib/mc.mjs`。适配器 `tests/e2e/adapters/{minecraft,paper,folia,neoforge}.mjs` 实现 `start({ pluginPackages, onLine, onReady, onExit, options })`（服务器初始化 / 运行时与 `.yeow.zip` 加载 / 写端点文件 / 重建世界数据 / 停止）。**接入新平台只需新增适配器，勿改套件核心**；平台不兼容默认假玩家可用 `connectClients` 覆盖。适配器还负责写运行时 `plugins/Yeow/runtime/config.yml`（压低 http 清扫间隔、打开 `profile.enabled`）；套件的 **profiler 探针**（`profile:window-data`）据此执行 `/yeow profile` 并要求报告 ≥5 个 1s 窗口——窗口只能由每 tick 的 `onTick` 驱动，所以这条断言是「tick 插桩已接线」（Paper/Folia 心跳、告警与自恢复链路）的端到端证据，勿删。
- `tests/e2e/plugins/minimal/` 为轻量冒烟插件（`env`/`version`/`maxPlayers` + `fetch` 帧回归，不发起协同时序），重量级场景在 `e2e-tests`（多模块：`src/suites/<capability>.ts`，注册表 `src/suites/index.ts`）。
- `full`（Paper）运行时 jar 解析顺序：`--runtime` → `$YEOW_RUNTIME_JAR` → **本地最新构建 `yeow-runtime/jvm/paper/target/yeow-runtime-*.jar`** → 模板资产；`full-folia` 对应 `folia/target/yeow-runtime-folia-*.jar`（`$YEOW_RUNTIME_FOLIA_JAR`）。因此验证运行时源码改动前必须 `mvn install`，否则会跑到旧 jar。服务器 jar 由 PaperMC **Fill API v3**（`fill.papermc.io/v3`，v2 已 sunset）解析/缓存到 `tests/e2e/.paper/` / `.folia/`。
- `tests/` 需要 `npm install`（`minecraft-protocol`/`systeminformation`/`esbuild`/`adm-zip`）。
- **测试工具链**：`tests/lib/protocol.mjs` 已改为转出 `@yeow/test-client/protocol`（tests 固定依赖 `@yeow/test-client@0.1.3`），`tests/lib/mc.mjs` 仍是测试专用假客户端；下一步把 mc/服务器适配器迁移到 `VirtualClient` / `launchYeowServer` + 测试桥。`create-yeow` 模板已加入 `npm test`（`tests/smoke.test.mjs`，依赖 `@yeow/test-client`），已随 `create-yeow 0.9.1` 分发。
- **`@yeow/test-client`（开发者虚拟客户端，Phase 1 + Phase 2 基础）**：主仓库顶层 `yeow-test-client/`（npm 名 `@yeow/test-client`，Node >= 22），独立于 Yeow 运行时；可连任意 Java 服务器。主要文件：`src/versions.js`（声明版本/能力）、`src/protocol.js`（协议数据/包名/payload）、`src/client.js`（`VirtualClient` 高层行为 + raw）、`src/daemon.js` + `src/cli.js`（HTTP/SSE/CLI）、`src/server.js`（Paper/Folia 服务器夹具 `launchServer`/`launchYeowServer`，Folia 需 Folia 运行时 jar）、`src/bridge.js`（运行时测试桥客户端）、`types/index.d.ts` 等类型。测试：`cd yeow-test-client && npm install && npm test`；真实服务器冒烟设 `YEOW_TEST_SMOKE_SERVER=host:port`，夹具/桥冒烟设 `YEOW_TEST_SERVER_JAR` / `YEOW_TEST_RUNTIME_JAR` / `YEOW_TEST_JAVA_HOME`。依赖中 `protodef` 必须保留官方 `1.19.0` 直接依赖（否则 npm 会把 fork 的 protodef 提升到根并污染上游，1.21.4 配置阶段编解码会报错）；`src/protocol.js` 有仅作用于 `@wp2508` 包的 `minecraft-data` 解析 shim，后续计划改为自有/内置现代 driver。
- **运行时测试桥**：`yeow-runtime/jvm/core/.../TestBridge.java` + `YeowConfig.test.{enabled,port}`；默认关闭，`test.enabled: true` 时只监听 127.0.0.1 随机端口，token 写 `plugins/Yeow/test-endpoint.json`；提供 status/plugins/console（Paper/Folia）/load/reload/unload/logs 与插件测试钩子（`yeow-api` 的 `test.ready/emit/handle` → `test` 通道 → `/v1/events`、探针 `/v1/plugins/:name/probes/:probe`；Node `TestBridgeClient` 的 `ready/waitForEvent/probe`）。`yeow-api` 0.9.1 已随 npm 发布；NeoForge 控制台尚未实现。模板 jar 改动后务必按 §1/§4 同步模板 assets。
- 当前已知限制：现有 e2e 客户端/服务器夹具尚未迁移到 `@yeow/test-client`；1.19–1.20.4 离线命令与 1.21.8+/26.x 潜行已由 `@yeow/test-client 0.1.3` 修复。实施路线见 `yeow-test-client/PLAN.md`（e2e 迁移、模板 `npm test`、插件探针、现代 driver、发布后续）。

---

## 3. 维护注意事项

- **改版本号**：按 §1 顺序同步 `<v>`；桥用 `CHANGELOG.md` + `-Dversion`；`yeow-api` 走 §4；`create-yeow` 模板 `package.json` 的 `yeow-api` 范围随之上调。
- **改 `quickjs-wrapper`（C/Java/polyfill JS）**：`node build.mjs jar` → `mvn install:install-file`（版本=<quickjs.version>；**在含 pom.xml 的目录下执行**，见 §1）→ 重建运行时（否则运行时仍链旧桥）。`zig build` 单独运行需要先有 `js.generated.h`（由 build.mjs 生成）。
- **改 `yeow-runtime`（core/paper/folia）**：`mvn clean install` → **必须把 paper/folia 的 shaded jar 复制到模板资产并改名**（否则模板项目仍用旧运行时，可能出现 `NoSuchMethodError`）；改动 `yeow-template` 同理。
- **改 `yeow-api` 行为/协议**：同步 `tests/e2e` 场景；发版时按 §4 三处版本并交由用户 `npm publish`。
- **`native/quickjs` 是 git submodule**（QuickJS 本体），锁定其自身版本；本仓库只维护桥接层，不修改引擎源码。
- **`yeow-tools`** 依赖 `lib/quickjs-java-wrapper.jar`（旧包装器，已过时），仅作历史诊断；新工作不要沿用其 API。
- **`packages/`** 为独立发布的关联包，各自独立仓库，本地被 gitignore，**不入本仓库版本线**。
- **Windows 控制台编码**：dev-server 的「继承控制台」路径不要强制 `-Dstdout.encoding=UTF-8`（中文 GBK 控制台会乱码）；headless 路径才强制 UTF-8。e2e harness 属 headless，强制 UTF-8。
- **强杀/线程亲和**：`QuickJSContext` 有 owner-thread 守卫（除 `interrupt()` 外跨线程调用抛错）；中断不可捕获（`catch`/`finally` 吞不掉）；终止失败时遗弃+隔离是**临时**的（卡住调用返回后自回收）。不要移除这些不变量。
- **`/yeow` 与平台管理面**：管理命令的分派、用法文本、Tab 补全在 core 的 `AdminCommand`——平台只把 `CommandSender` 适配成 `AdminCommand.Sender` 并注册命令（Paper/Folia 各一处）。改子命令/权限/文案只改这一处；新增平台时实现 `PlatformHost` 后按同样方式注册即可。`PlatformHost.debugCommand` 是可选的开发基准入口（Paper 切主线程；Folia 按区块投递 region 线程）。
- **Profile 插桩**：检测点通过 `ProfileSink` 判空短路调用（`if (s != null) …`），聚合/告警逻辑放在 `collector`/`warnings`，运行时组件不直接依赖 Profiler（见 `CONTRIBUTING.md`）。
- **等待完成帧**：事件 / Tab 补全 / 权限检查等待 `pend`/`latch` 统一用 `yeow.util.AdaptiveWait`（100µs 自旋 ↔ 100µs park；排空到任务就重新计时，静默期让出 CPU）——**不要再写纯自旋循环**，新增等待点同时让 drain 返回"是否排到了任务"。`PaperScheduler.idleSpin` 是例外（等的是新任务，没有 unpark 钩子时 park 会给 `for await` 每轮加 100µs）。
- **预警/告警**：检测器只负责"报告窗口内的事实"，**输出频率统一由 `WarningEngine` 按 (告警 code, 插件) 决定**——提醒窗口 `profile.warn-cooldown-seconds`（默认 30min）+ 每窗口输出上限 `profile.warn-max-prints`（默认 3）；超限只计数，下一个窗口的首次输出附带上一窗口合计（"xx 分钟内触发 xx 次"），连续一个窗口无触发即归零。新增检测器**不要**再自带冷却/级别判定（`WarningDetector` 只有 `code()` 与 `check()`）；改默认值需同步 `YeowConfig.defaults()`、`docs/cn/runtime-warning.md`（含 `operations.md` 的配置示例）与 `WarningEngineTest`（英文站冻结）。
- **二进制传输**：`BinaryCodec.ENABLED = false`（默认纯 JSON）；代码隔离保留。若要重新启用，改该开关（注入 `$binary`），并跑 `full`。

**NeoForge（开发预览，多 MC 行）**
- **分层（先判断改哪层）**：`yeow-runtime/jvm/neoforge/common/` 是**平台中立**层（不 import MC：
  调度器 / 事件分发等待 / 权限模型 / 命令注册表 / 任务 switch）；`versions/_family26/` 是 26.x
  家族共享的**版本层**（@Mod 入口 + `ServerAccess`/`McOps`/`EventAdapter`/`CommandAdapter` 实现）；
  `versions/<mc>/` 只有 `build.gradle` + `mods.toml`。
- **构建解耦**：`neoforge` 不进 `yeow-runtime/jvm/pom.xml` 的 `<modules>`，通过 `mavenLocal()` 消费
  `wiki.yexin:yeow-runtime-core:<v>`；改 core 后必须 `mvn install` 再 `gradle :versions:<mc>:build`。
- **契约同步**：改 core 的 `PlatformHost` / `TaskScheduler` 契约时，common 的
  `NeoForgePlatform` / `SchedulerCore` 会编译失败——按新契约补齐；**不要**把 MC 调用写回 common。
- **客户端 / 服务端**：运行时在**服务端生命周期事件**里惰性创建（`RegisterCommandsEvent` / `ServerStartedEvent`），
  纯客户端不加载插件；单人 / 局域网随集成服务端加载，退出世界/关服时关闭并丢弃运行时（`ServerStoppingEvent`）。
  不要把初始化放回 `@Mod` 构造函数。
- **多版本**：一个 MC 行一个 jar（`yeow-neoforge-<mc>-<v>.jar`），`mods.toml` 的 `versionRange` 锁到该行；
  新版本优先只改 `versions/<mc>`；家族能编译就复用 `_family26`，否则复制成 `_family27`（**不要**两个
  来源目录同时提供同名类）。未来 1.20/1.21 需要 mappings + JDK 21，但 common 与四个 SPI 接口不变。
- **权限**：统一走 Yeow 自己的模型（注册表 `{node,default}` + `onPermissionCheck` → 默认值策略），
  **不要**把 NeoForge/vanilla 权限当作语义来源；`/yeow` 管理命令例外（引导性，用 OP 级判定）。
- **任务表**：未实现的任务必须抛 `yeow.NotImplementedException`（统一错误：`Not implemented: <type>` + `code: not-implemented`），不得静默返回 null/假结果；
  新增任务要确认目标 MC 行的映射路径存在（例：26.x 世界时间用 `Level#getOverworldClockTime` /
  `ServerClockManager#setTotalTicks`，不是旧的 `LevelData#getDayTime`）。
- **已知限制标记**：暂时不能完美实现的映射写在源码 // LIMITATION(26.1): …，由 coverage.mjs 汇总进 COVERAGE 的「已知限制」一节——改实现时同步删标记，别让清单漂移。
- **版本分叉**：家族共享目录只放能同时编译的代码；单点 API 改名放进 _family26/src/compat/java（26.1/26.2）并给分叉版本一个同名覆盖（见 EntityHooks：26.3 的 setPermanentlyInvulnerable）。不要用 sourceSets.exclude（会连版本自己的同名文件一起排除）。
- **规范覆盖**：`yeow-runtime/jvm/neoforge/COVERAGE.md` 是**生成物**（`node …/coverage.mjs`），
  把规范任务页 / `yeow-api` 的 `EventMap` / Paper 参考实现 / NeoForge 实现四方对照，标出未完成项。
  改实现后重跑（提交前 `--check` 校验不漂移）；新增任务/事件时**不要手改**这份文件。
- **验证**（不在 CI）：`gradle :versions:<mc>:build` → `pwsh -File test-plugin/smoke.ps1 -Mc <mc> [-Client]`
  （自动打包冒烟插件、起服务器、等 `SMOKE-RESULT ok=… fail=…`、停服）。

---

## 4. 发布模式（运行时 / yeow-api 变更后）

复制编译产物到模板（`<v>` 为当前版本）：

```
create-yeow\templates\default\.yeow\assets\yeow-runtime-<v>.jar         ← yeow-runtime\jvm\paper\target\yeow-runtime-<v>.jar
create-yeow\templates\default\.yeow\assets\yeow-runtime-folia-<v>.jar   ← yeow-runtime\jvm\folia\target\yeow-runtime-folia-<v>.jar
create-yeow\templates\default\.yeow\assets\yeow-template-<v>.jar        ← yeow-template\target\yeow-template-<v>.jar
```

改名 jar 的同时更新 `create-yeow/templates/default/.yeow/build.js` 与 `dev-server.js` 中的文件名引用。

若变更涉及 `yeow-api`（TypeScript），依次执行：

1. 修改 `yeow-api/package.json` 中的版本号
2. 修改 `create-yeow/templates/default/package.json` 中 `yeow-api` 的版本号（依赖范围）
3. 更新 `create-yeow/package.json` 中的版本号

然后由用户发布至 npm（`yeow-api`/`create-yeow`/`yeow-dev`）与 Hangar / Modrinth（运行时）。

### 关联包（`packages/` → github.com/iYeXin/yeow-packages）

- `packages/` 在本仓库被忽略，实际是独立仓库 **`iYeXin/yeow-packages`**（`packages/` 目录本身是它的工作副本，`git remote` 指向该仓库）。
- 包含 `yeow-command`、`yeow-server`、`yeow-fflate`、`yeow-docs`；适配 0.9.0 后 peerDependency 为 `yeow-api ^0.9.0`（命令 0.3.1 / server 0.3.1 / fflate 0.4.1 / docs 0.1.2）。
- 发布：`.github/workflows/publish.yml` 一个工作流覆盖四个包（npm Trusted Publishing / OIDC，无 `NPM_TOKEN`）。支持 `v*` 标签（`yeow-command-v<v>` 等）或手动 `workflow_dispatch` 的 `package` 参数（`all | yeow-command | yeow-server | yeow-fflate | yeow-docs`）。`yeow-fflate` 会先 `npm ci` 再通过 `prepublishOnly` verify+build。
- 四个 npm 包的 Trusted Publisher 字段相同：Organization or user `iYeXin`、Repository `yeow-packages`、Workflow filename `publish.yml`、Environment name 留空、Allowed actions 勾选 `npm publish`。`package.json` 的 `repository.url` 指向 `git+https://github.com/iYeXin/yeow-packages.git`（含各自 `directory`）。
- `yeow-docs/docs.zip` 由 `yeow-doc-website/scripts/build-docs-zip.mjs` 从中文文档刷新后提交到该仓库。

### npm 受信发布（Trusted Publishing，OIDC）

- `.github/workflows/publish-npm.yml` 通过 GitHub OIDC 发布 `yeow-api` 与 `create-yeow`（`workflow_dispatch` 或 `v*` 标签触发；包含「版本已存在则跳过」的守卫；**不使用 `NPM_TOKEN` secret**）。
- `.github/workflows/publish-test-client.yml` 独立发布 `@yeow/test-client`（`workflow_dispatch` 或 `test-client-v*` 标签；先跑 `npm ci`/typecheck/unit，再跳过已存在版本；**不使用 `NPM_TOKEN`**）。首次由用户手动 `npm publish --access public` 后，在 npm 该包 Settings → Trusted Publisher 配置：Provider `GitHub Actions`、Organization or user `iYeXin`、Repository `Yeow`、Workflow filename **`publish-test-client.yml`**、Environment 留空、Allowed actions 勾选 **npm publish**。
- 需要 npm CLI ≥ 11.5.1 / Node ≥ 22.14（workflow 使用 Node 24），workflow 权限 `id-token: write` + `contents: read`。
- 每个 npm 包的 Settings → Trusted Publisher 需分别配置：Provider `GitHub Actions`；Organization or user `iYeXin`；Repository `Yeow`；Workflow filename `publish-npm.yml`；Environment name **留空**；Allowed actions 勾选 **npm publish**（以及需要时的 npm dist-tag）。
- 每个发布包的 `package.json` 必须带指向该 GitHub 仓库的 `repository.url`（npm 会规范化为 `git+https://github.com/iYeXin/Yeow.git`；已为 `yeow-api` / `create-yeow` 添加）。
- `yeow-dev` 暂不在该 workflow 中；其版本变化时再单独配置受信发布者或手动发布。

### 运行时发布到 Hangar / Modrinth

脚本：`yeow-runtime/release.mjs`（Node.js，无第三方依赖）。凭证写在 `yeow-runtime/.env`
（`HANGAR_API_KEY`、`MODRINTH_API_KEY`，已 ignore；模板见 `yeow-runtime/.env.example`，也可用同名环境变量；`MODRINTH_PROJECT` 默认 `yeow`）。

```
node yeow-runtime/release.mjs --check    # Hangar 鉴权 + 两边计划（不上传）
node yeow-runtime/release.mjs --dry-run  # 校验产物与 Hangar/Modrinth 载荷，不发网络请求
node yeow-runtime/release.mjs             # 发布 paper-<v>、folia-<v> 到 Hangar 与 Modrinth
node yeow-runtime/release.mjs --sync-page-only --modrinth-page-file=yeow-runtime/modrinth/main-page.md
node yeow-runtime/release.mjs --sync-page-only --main-page-file=yeow-runtime/hangar/main-page.md
```

- Hangar：一次发布两个版本，均挂在 **Paper** 平台：`paper-<v>`（Paper jar）、`folia-<v>`（Folia jar）。
- Modrinth：配置了 `MODRINTH_API_KEY` 且未传 `--no-modrinth` 时自动发布；Paper → `version_number = <v>-paper`、loaders `paper/purpur/bukkit`，Folia → `<v>-folia`、loaders `folia`；`game_versions` 取 Hangar 平台版本与 Modrinth `/tag/game_version` 的交集；`version_type` 默认取 Hangar 通道小写（Beta→beta），可用 `--modrinth-version-type` 覆盖。版本已存在时跳过。注意项目级 PAT 可能没有 `USER_READ`（`/user` 会 401）但仍可写入项目/上传版本，所以脚本不调用 `/user` 做鉴权探测。
- 版本号默认读 `yeow-runtime/jvm/pom.xml`；上传前校验 jar 内 `plugin.yml` 的 `version` 与 `main`
  （Paper：`yeow.paper.YeowRuntime`，Folia：`yeow.folia.FoliaRuntime`）。
- 平台版本列表默认**沿用项目最新版本**的 `platformDependencies.PAPER`；
  需要指定时用 `--platform-versions=1.18.2,1.19.4,…` 或 `HANGAR_PLATFORM_VERSIONS`。
- 同名版本已存在时跳过（`--require-new` 改为报错；仅对 Hangar 生效）。
- **Pin**：发布后自动 **Pin 新版本、取消旧版本的 Pin**（`--no-pin` / `--no-unpin` 关闭）。
  Pin 走 Hangar 内部端点（公开 API 无替代）；失败只告警，不影响发布结果。
- **版本说明**：默认按平台生成；可用 `--description=`（共用）、`--description-paper=` /
  `--description-folia=`、或 `--description-file=<json|txt>`（JSON 形如 `{"paper": "...", "folia": "..."}`）。
- 核验 Pin 状态用**单版本接口** `/projects/{slug}/versions/{name}`——列表接口有缓存，会读到旧值。
- **项目主页**：Hangar 源文件 `yeow-runtime/hangar/main-page.md`（`--main-page-file`）；Modrinth 源文件 `yeow-runtime/modrinth/main-page.md`（`--modrinth-page-file`，PATCH `/project/{id|slug}` 的 `body` 并同步 `wiki_url`）。`--sync-page-only` 支持只更新其中之一。短描述（tagline）走各平台站点设置，不在脚本内。

---

## 5. 测试

统一入口 `node tests/run.mjs <tier>`（详见 `tests/README.md`）：

- `quickjs`：协议能力层自检 + **跨语言一致性校验**（`tests/consistency.mjs`：事件键 / 任务类型 / 可回写字段 / 版本同构 / 模板 sitemap 镜像）+ QuickJS 桥测试组件 + `mvn -q test`（core/paper/folia），不启动服务器。改 `quickjs-wrapper` 或运行时逻辑后先跑此层（`simple` 为旧名，2026-09-25 更名）。
- `full`：实机 Paper（缓存 jar），构建 `tests/e2e/plugins/*` 测试插件、驱动假客户端协同并校验断言（含通信层基准、方块基准）。需要 `cd tests && npm install`；运行时 jar 取自本地最新构建（见 §2）。服务器输出默认不打印（`--server-log` 可实时查看）；世界数据每次运行重建（`--keep-world` 保留）。
- `full-folia`：实机 Folia，复用同一套件核心，仅切换适配器（`--platform=folia`）。Folia 无全局 TPS：相关断言自动降级。首跑需下载/补丁 Folia（较慢），之后走缓存。
- `full-neoforge`：NeoForge（开发预览），用 **Gradle 开发服务器**（MC 行 26.1 / 26.2 / 26.3）；gameDir 隔离到 `tests/e2e/.work/server-neoforge-<mc>/`，插件数据目录 `<gameDir>/plugins/<name>`。**无控制台通道**（Gradle 不转发 stdin）→ 套件跳过 `/yeow` 探针；未实现任务如实失败（历史 full 记录 132/6，进度以 `neoforge/COVERAGE.md` 为准；2026-12-31 `core` 套件 27/27 通过；Paper/Folia 28/28）。
- `core`：**核心规范一致性套件**（Core 档，默认 Paper；`--platform=folia|neoforge` 切换）——只跑 `--suite=env,core`（含客户端协同 `core-chat-rewrite`/`core-chat-cancel`），是「新平台接入 = 通过 core」的验收面。改动 Core 语义（任务/事件/文本/错误对象/环境能力）必须同步 `tests/e2e/plugins/e2e-tests/src/suites/core.ts` 与 `tests/e2e/interactions.mjs`。
- **测试矩阵**：`tests/e2e/versions.mjs` 的 `MATRIX` 是版本/JDK 的单一事实来源（目前含 Paper 26.3，需 JDK 25）。上游 `minecraft-protocol` / `minecraft-data` 尚无 26.2+ 协议数据，`tests/lib/protocol.mjs` 按版本选择：上游优先、缺失时回退到精确固定的 `@wp2508/minecraft-protocol@1.69.10` + `@wp2508/minecraft-data@3.111.9`（`tests/package.json` 用 `overrides` 隔离 fork 的 `minecraft-data`）。26.3 的 `teleport_confirm` 带解析后坐标，`tick_end` 必须在每个带位置包之后发送，否则 Paper 26.3 会以 `invalid_player_movement` 踢人；Paper 26.3 新服默认 `white-list=true`，Paper 适配器强制改为 false。

**CI**（`.github/workflows/ci.yml`，此前根仓库没有任何 workflow）：`consistency` / `typescript` / `test-client` / `java`（桥 + 单测）/ `e2e-paper` 五个 job。`test-client` 在 `yeow-test-client/` 跑 `npm ci` + `npm run typecheck` + `npm test`（不连真实服务器）。e2e job 按 §4 先构建运行时与模板、**把产物同步进模板资产**，再跑 `full`——否则 e2e 会回退到仓库里已提交的旧 jar，源码改动等于没测；随后跑 Paper core、Folia core（CI 2 核 runner 上 Folia 时序波动大，`continue-on-error` 仅作诊断）、并用 JDK 25 追加 **Paper 26.3 core**（CI Node 统一为 24，满足 `@wp2508` 协议 fork 的 engines）。

新增 full 场景：在 `tests/e2e/plugins/` 增加插件目录（`package.json` + `yeow.config.json` + `src/index.ts`，`yeow-api` 相对依赖），套件自动构建并加载；插件需实现端点发现（`plugins/<name>/e2e.json`）+ `POST /report`（参考 `minimal`）。新增能力断言：在 `e2e-tests` 的 `src/suites/` 加模块并登记到 `src/suites/index.ts`；需客户端配合时同步扩展 `tests/e2e/client-script.mjs`（同一行为两侧各断言一次）。

### 迭代同步要求（强制）

任何改动必须**在同一次改动中**同步更新对应的测试组件，不得留待后续：

| 改动位置                                               | 必须同步更新                                                |
| ------------------------------------------------------ | ----------------------------------------------------------- |
| `quickjs-wrapper/native/**`、`quickjs-wrapper/java/**` | `tests/quickjs/`（Java 用例与/或 JS 语料）                  |
| `yeow-runtime/jvm/core/**`                             | `yeow-runtime/jvm/core/src/test/**`（JUnit，quickjs 层）    |
| `yeow-runtime/jvm/{paper,folia}/**`                    | 对应模块 JUnit；涉及协议/通道行为时补 `tests/e2e/plugins/*` |
| `yeow-api/src/**`（行为或协议）                        | `tests/e2e/plugins/*` 场景；必要时类型检查                  |
| `create-yeow/templates/default/**`（协议/构建/模板）   | `tests/e2e/plugins/*`；受影响时验证模板构建                 |
| 消息通道 / 任务 / 事件 / 命令 / 服务语义               | `tests/e2e/plugins/<scenario>/`                             |

提交/发布前至少跑通 `quickjs`；涉及协议、运行时行为或 API 语义时再跑 `full`（Folia 相关跑 `full-folia`）。测试组件与实现同等对待：只改实现不改测试视为未完成。

---

## 6. 文档站点

- 文档源：`yeow-doc-website/docs/cn/`（直接提交；维护中的文档）；`docs/en/` 为**只读归档**（英文站已冻结，不再常规更新，见 §2「文档站点」）。
- 构建：`npm run build`（双语言；`vp-roots/<lang>/.vitepress/config.mts` 配置，侧边栏/导航在此）；产物在 `vp-roots/<lang>/.vitepress/dist`。
- 发布：`npm run publish`（构建 + 按 `.env` 的 `CN_PATH`/`EN_PATH` 上传；配置不入库，模板见 `.env.example`）。
- `docs/cn/sitemap.md` 在构建时同步到 `create-yeow/templates/default/sitemap.md`（仅复制，不生成内容）。

### 文档语气规范

中文文档面向插件开发者、服主与运行时实现者，采用正式、简洁的技术文档语气。新增或修改内容时遵循以下规则：

- **直接陈述**：使用短句，先说结论或行为，再给必要示例；避免营销化、口语化和情绪化表达（如“强大”“极致”“一键”“开箱即用”“无缝”“大胆”“喂给”“享受”“强烈建议”“必须重视”）。
- **不写无关内部信息**：用户文档不记录 CI、e2e、测试套件、断言、运行 ID、提交/发布流程、开发阶段或内部类/方法实现细节；架构、规范等主题确需说明实现细节时仅保留必要部分。变更过程记录在 changelog，开发流程说明放在开发工具文档。
- **不堆砌数量**：不列出非必要的条目总数、通过数、窗口数或清单长度；保留版本、超时、阈值、API 枚举等必要技术数值。
- **减少防御性内容**：不做重复的自我辩护或 reassurance；必要的兼容性、安全性、权限、已知限制仍须明确说明。
- **FAQ 保持简短**：问题与答案都直接对应行为或处理方式，避免背景铺陈。
- **生成物与冻结范围**：不手改生成文件或 `spec-tiers` / `spec-tier-overview` 生成块；英文站为只读归档，常规改动只更新 `docs/cn/`。
- **changelog**：站点与仓库根 changelog 以简洁发布说明为主，不写测试数量、CI/发布 run ID、内部实现过程；只保留版本、兼容性、API 与行为变更。
- **引用与同步**：新增文档或开发流程引用时，同步更新对应侧边栏、`docs/cn/sitemap.md`、模板镜像与相关开发流程页面（如快速开始、AI 辅助启动指南）。









