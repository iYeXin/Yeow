# 更新日志

> 从 2026-08-08 开始记录。一天内的多次更新合并为一节；相邻日期也会合并为「日期区间」一节。

---

## 2027-01-01

### 0.9.1 补丁发布（运行时 / yeow-api / create-yeow / @yeow/test-client 0.1.2）

- **运行时 0.9.1**：包含默认关闭的本地测试桥（状态/插件/控制台/load/reload/unload/日志）、插件测试钩子（`test.ready/emit/handle`）与 Paper/Folia 控制台适配；已发布到 Hangar（`paper-0.9.1` / `folia-0.9.1`）与 Modrinth（`0.9.1-paper` / `0.9.1-folia`）。发布平台版本 32 项，包含 26.3。
- **API 与脚手架**：`yeow-api 0.9.1` 增加 `test` 开发/测试导出；`yeow-template 0.9.1`；`create-yeow 0.9.1` 内置模板 `npm test`、`yeow-api ^0.9.1` 与 0.9.1 runtime/template 资产；quickjs 桥按同源码重建为 0.9.1。npm 受信发布已成功（run `53102061994`）。
- **`@yeow/test-client 0.1.2`**：增加测试桥 `events` / `waitForEvent` / `ready` / `probe`、Folia 服务器夹具、`port: 0` 与 `waitForLog`；已通过 Trusted Publishing 发布（run `53102061934`）。
- 版本同构、模板资产、运行时/Modrinth/Hangar 页面与文档已同步到 0.9.1。

### @yeow/test-client：开发者虚拟客户端 Phase 1

- **新包 `@yeow/test-client`**（主仓库顶层 `yeow-test-client/`）：面向 Yeow 开发者的无头虚拟客户端，基于真实 Minecraft 协议，可独立连接 Paper/Folia/NeoForge/原版服务器，不依赖 Yeow 运行时。
- **能力**：TS SDK（`VirtualClient`）提供连接/聊天/命令/Tab 补全/移动/视角/潜行/挖掘/使用/背包操作/重生，以及状态、消息事件、`waitFor` 和底层 `raw.send/waitFor/history` 逃生舱；不支持的版本/行为通过 `capabilities` 与 `UnsupportedBehaviorError` 显式声明。CLI 与本地 HTTP/SSE daemon 共用同一套行为表。
- **版本**：声明 1.18.2 / 1.19.4 / 1.20.4 / 1.21.1 / 1.21.4 / 1.21.8 / 26.1.2 / 26.3；自动探测优先使用 Server List Ping 的 protocol 号，协议/包/payload/能力由协议数据派生。已用 Paper 26.3、1.21.4、1.19.4 做真实连接与动作冒烟。
- **依赖与约束**：官方 `minecraft-protocol`/`minecraft-data` 优先、26.2+ 使用 `@wp2508` fork；`protodef` 固定官方 `1.19.0`（防止 npm 提升 fork 的 protodef 污染上游，已在 1.21.4 上复现）；`src/protocol.js` 含范围很窄的 fork 内部 `minecraft-data` 解析 shim，后续改为自有/内置现代 driver。`1.19–1.20.4` 离线 `command` 声明 `none`（签名会话缺失）；`1.21.8/26.1.2/26.3` 的 `sneak` 目前 `approx`（`player_input` 仍未能稳定触发 `PlayerToggleSneakEvent`）。
- **Phase 2 基础**：新增 Paper 服务器夹具 `launchServer`/`launchYeowServer`（`@yeow/test-client/server`：Fill API 下载缓存、属性/种子/白名单、运行时 jar 与 `.yeow.zip` 部署、控制台、日志、客户端连接）；新增 Yeow 运行时测试桥 `TestBridge`（`test.enabled` 默认关闭，回环随机端口 + `test-endpoint.json` token，提供状态/插件列表、控制台、插件 load/reload/unload、日志环）及 Node 客户端 `@yeow/test-client/bridge`。已用 Paper 26.3 + minimal 插件验证状态、控制台、reload/unload、日志。运行时 jar 已同步模板 assets。
- **模板与 e2e 复用**：`create-yeow` 模板新增 `npm test`（`tests/smoke.test.mjs`：构建插件 → `launchYeowServer` → 测试桥等待 Ready → 虚拟玩家 `/ping` 断言；生成器忽略 `.yeow/test-server/`），已在临时生成项目中用已发布的 `@yeow/test-client@0.1.0` 验证通过，随下一次 `create-yeow` 发布分发。`tests/lib/protocol.mjs` 改为转出 `@yeow/test-client/protocol`（tests 固定依赖 0.1.0），e2e 回归 1.21.4 全绿、26.3 162 passed + 既有 `client-sneak-event` 失败。
- **夹具增强**：`launchServer` 支持 `server: 'paper' | 'folia'`（Fill API 自动下载/缓存）、`port: 0` 自动选空闲端口、默认独立临时目录；`TestBridgeClient.waitForLog` 等待插件日志。Folia 1.21.4 已用 Folia 运行时 jar 验证测试桥/客户端连接。当前这些改动已随 `@yeow/test-client 0.1.2` 发布。
- **发布准备（0.1.0）**：`minecraft-protocol` 固定 `1.68.0`；新增 `.github/workflows/publish-test-client.yml`（`test-client-v*` 或 `workflow_dispatch`，OIDC，先 typecheck/unit 再发布，已存在版本跳过）。首次由维护者手动 `npm publish --access public`，随后在 npm 包设置配置 workflow `publish-test-client.yml` 的 Trusted Publisher。
- **插件测试钩子**：`yeow-api` 新增 `test.ready(data)` / `test.emit(name, data)` / `test.handle(name, fn)`（dev/test 扩展，非 Core 合同）；运行时 `test` 通道转发到 `TestBridge`，新增 `/v1/events` 与 `/v1/plugins/:name/probes/:probe`；`@yeow/test-client` 的 `TestBridgeClient` 增加 `events` / `waitForEvent` / `ready` / `probe`。已用修改后的 minimal 插件验证 ready/探针（`ping` → `pong`）。`yeow-api` 的该导出与 `@yeow/test-client` 的新 bridge 方法已随 0.9.1 / 0.1.2 发布。
- **0.1.1 已通过 Trusted Publishing 发布**：推送 `test-client-v0.1.1` 后 workflow 自动发布成功（run `53094794398`，含 provenance）；tests 依赖升级到 0.1.1。CI 修复同步完成：CI YAML 中以 `@` 开头的 job name 加引号、typescript job 安装 e2e 插件依赖、Folia permission 订阅重试/onJoin 超时、Folia core 在 2 核 GitHub runner 上标为 advisory；最新 CI run `53094787559` 成功。
- **未完成/后续**：现有 e2e 客户端迁移（协议层已复用）、插件测试探针（`test.ready/emit/handle`）、NeoForge 控制台与 NeoForge 服务器夹具；详见 `yeow-test-client/PLAN.md`。

### Paper 26.3 适配（运行时 + 测试矩阵）

- **运行时文本兼容（Adventure 5）**：Paper/Folia 的 `parseMessage` 不再调用 `TranslatableComponent.args(...)`（Adventure 4.20 已改名、Adventure 5 已移除），改用 builder 的 `arguments(...)`；builder 的 `build()` 在 Adventure 4/5 的返回类型描述符不同，统一改用 `ComponentLike.asComponent()`（两种 Adventure 都存在且描述符稳定）。同时兼容 Paper 1.21.4（Adventure 4.20）与 Paper 26.3（Adventure 5.2）。已用 Paper API `26.3.build.278-stable` 编译通过并跑通单元测试；默认 1.21.4 API 构建/单测亦通过。
- **测试矩阵新增 Paper 26.3**：`tests/e2e/versions.mjs` 增加 `26.3`（protocol 777，JDK 25，Paper build 278）；上游 `minecraft-protocol@1.68.0` / `minecraft-data` 尚无 26.2+ 协议数据，`tests/lib/protocol.mjs` 按版本选择：上游优先，缺失时回退到精确固定的 `@wp2508/minecraft-protocol@1.69.10` + `@wp2508/minecraft-data@3.111.9`（`tests/package.json` 的 `overrides` 把 fork 的 `minecraft-data` 隔离到 fork 内部，旧版本仍用上游数据）。新增 26.3 代号支持的假客户端适配：`teleport_confirm` 发送解析后的 x/y/z/yaw/pitch、每次带位置包后发送 `tick_end`（否则 26.3 以 `multiplayer.disconnect.invalid_player_movement` 踢人）、Paper 适配器强制 `white-list=false`（26.3 新服默认 true）；`protocol-selftest` 增加 26.3 用例。
- **验证**：Paper 26.3 full **162 passed / 1 failed**（仅既有 `client-sneak-event`；不跑 block-bench 的矩阵口径；直接 full 含 block-bench 为 163/1）；回归矩阵 `1.21.4 paper/folia` 全绿、`26.1.2 paper` 162/1（同样的 sneak 既有失败）；`npm ci` + `protocol-selftest` 通过。**26.2 暂未列入矩阵**（同一 fork 可后续加入）；NeoForge e2e 仍以 26.1.2 为验证版本。
- Modrinth 项目页要求更新为 Paper 1.18–26.3 并已同步；README/test docs 与 AGENTS 记录 26.3 的测试/协议约束。
## 2026-12-31

### Modrinth 发布接入 + 关联包仓库整合

- **Modrinth 发布**：`yeow-runtime/release.mjs` 扩展为 Hangar + Modrinth 双平台发布。配置 `MODRINTH_API_KEY` 时自动上传：Paper → `version_number = <v>-paper`（loaders `paper/purpur/bukkit`），Folia → `<v>-folia`（loaders `folia`）；`game_versions` 取 Hangar 平台版本与 Modrinth `/tag/game_version` 的交集；`version_type` 默认取通道小写（Beta→beta）；已存在的版本自动跳过。新增 `--no-modrinth`、`--modrinth-project`、`--modrinth-page-file`、`--modrinth-version-type`；`--sync-page-only` 可分别同步 Hangar / Modrinth 主页。注意项目级 PAT 可能没有 `USER_READ`（`/user` 返回 401）但仍可写项目/上传版本，脚本因此不调用 `/user` 做鉴权探测；同时改为自然退出（`await run()`）修复 Node 24 Windows 上 `fetch` 后 `process.exit` 触发的 libuv 断言。
- **0.9.0 已发布到 Modrinth**：`0.9.0-paper`（https://modrinth.com/mod/yeow/version/kib6mzN3）与 `0.9.0-folia`（https://modrinth.com/mod/yeow/version/KwOyZjZx）；项目 loaders 现为 `bukkit,folia,paper,purpur`，`game_versions` 31 项。项目主页更新为 0.9.0 内容（[yeow-runtime/modrinth/main-page.md](../yeow-runtime/modrinth/main-page.md)），`wiki_url` 修正为 `https://cn.yexin.wiki/yeow/v1/`。
- **关联包仓库整合**：`packages/` 现在作为独立仓库 **`iYeXin/yeow-packages`** 的工作副本（原 `iYeXin/yeow-fflate` 仓库待删除）。适配 0.9.0：`yeow-command 0.3.1` / `yeow-server 0.3.1`（peer `yeow-api ^0.9.0`）、`yeow-fflate 0.4.1`（peer `^0.9.0`、README + lockfile 更新）、`yeow-docs 0.1.2`（刷新 docs.zip 为 0.9.0 文档）；四个包统一 `repository.url = git+https://github.com/iYeXin/yeow-packages.git`。
- **关联包发布工作流**：单一 `.github/workflows/publish.yml` 覆盖四个包，`workflow_dispatch` 的 `package` 参数可取 `all | yeow-command | yeow-server | yeow-fflate | yeow-docs`，或推送 `yeow-<name>-v<version>` 标签。`yeow-fflate` 先 `npm ci` 再经 `prepublishOnly` verify+build。npm 受信发布字段：`iYeXin` / `yeow-packages` / `publish.yml` / 环境留空 / 勾选 `npm publish`（四个包各自配置一次）。
- **文档**：README 运行时下载增加 Modrinth、`packages` 链接改为独立仓库地址；中文快速开始提示同步增加 Modrinth 链接。

### 核心规范缺口修复 + Core 一致性套件 + 插件开发者兼容性文档

- **playerChat（Core 合同生效）**：Paper/Folia 桥接从 legacy `AsyncPlayerChatEvent` 迁移到 Adventure `AsyncChatEvent`；事件在触发线程上**同步派发**（Paper 不再 hop 主线程、Folia 对 `playerChat` 不再 hop region）——`e.message` 改写与 `e.cancelled` 取消在广播之前生效。NeoForge `ServerChatEvent` 现在应用 `cancelled`。`format` 字段废弃（不再出现在载荷中，写入被忽略）。
- **entityDamage（统一取消与原因值域）**：NeoForge 改用 `LivingIncomingDamageEvent`（`ICancellableEvent`：取消即不结算；`setAmount` 改写伤害）；`cause` / `deathType` 平台侧统一为 **R1 伤害类型键**（Paper/Folia 取 `DamageSource#getDamageType` 的 key，NeoForge 取 `DamageSource#typeHolder().unwrapKey().identifier()`）；移除 `entityDamage.cancelled` / `entityDamage.cause` / `entity.damage` 的旧限制标记。
- **值域与事件字段档位**：`entityDamage.cause` 明确为 R1 键；`playerTeleport.cause` / `entityRegainHealth.reason` 保持 R5 规范化枚举；补充玩家/世界出生点与床点 `yaw/pitch` 恒为 0 的说明；事件页标注「标准字段」（`joinMessage`/`quitMessage`、`playerDeath.deathMessage` 回写、`playerRespawn.respawnLocation` 回写、`playerTeleport.cause`、`entityRegainHealth.reason`、`entityDamage.cause`），`playerChat.format` 标为废弃。
- **能力快照**：重新生成 `spec-capabilities.json`（Paper/Folia 事件 41 全 full；NeoForge 事件 25 full / 10 approx；`spec-support.json` 去掉已修好的 `playerChat`、`entityDamage` 等近似）。
- **Core 一致性套件**：`e2e-tests` 新增 `core` 套件（只使用 Core 档任务/事件/文本子集：server/material/text/log/world/player/inventory/pdc/entity/block + `entityDamage` 取消 / `entityDeath` / `playerChat` 改写与取消），新增客户端协同 `core-chat-rewrite` / `core-chat-cancel`；新增 `node tests/run.mjs core`（默认 Paper；`--platform=folia|neoforge` 可切换），接入 CI（`e2e-paper` job 追加 core 步骤）；`tests/README.md` 补充 core 档说明。
- **文档**：新增 [跨平台兼容与三档规范](../yeow-doc-website/docs/cn/api/compatibility.md)（cn/en，含生成的按模块档位速查表）并登记到 API 索引、侧边栏、cn/en sitemap 与模板 sitemap；`api/text.md` 增加核心 MiniMessage 子集/标准/扩展降级表；`api/event.md`、`advanced/events.md`、`advanced/folia.md` 同步聊天语义；`v1-pre` 把能力元数据/错误语义/核心套件标为已落地并缩小剩余规划范围。
- **英文文档站冻结**：英文站（`vp-roots/en` 顶部横幅 + `docs/en/README.md`）声明为**只读归档**，不再常规更新，中文文档站继续维护；`spec-tiers.mjs` / `spec-matrix.mjs` 默认只生成/校验中文（`--en` 显式解冻用），`consistency` 不再校验英文文档；`AGENTS.md` 同步说明。
- **验证**：`node tests/run.mjs core`（Paper 26.1.2）**24/24 通过**（24.8s）；Folia 1.21.4 **24/24 通过**（40s）；`full` Paper 26.1.2 **158 通过 / 1 失败**（仅既有 `client-sneak-event` 假客户端 26.1 协议限制，非本次回归）；`tests/consistency.mjs` 全绿；`tsc`（yeow-api、e2e 测试插件）通过；文档 `build:cn` / `build:en` 通过；`mvn package/test`（core/paper/folia）通过。NeoForge Gradle 构建（`gradle :versions:26.1:compileJava`、`:versions:26.2:compileJava`、`:versions:26.3:compileJava`）全部通过；NeoForge 实机 core 套件 **23/23 通过**——其间暴露并修复了 `player.setDisplayName` 不往返的 Core 缺口（`playerDisplayName` 先读 custom name，快照同源）。

### 缺陷修复：文本入口、游戏规则、Folia 世界查询、能力声明与错误码

- **NeoForge 富文本统一**：`server.broadcast`、BossBar 标题、计分板 objective/队伍显示名/前缀/后缀、自定义 Inventory 标题、物品 meta displayName/lore 统一走 MiniMessage/legacy 解析（`richText`）；`entity.setCustomName`、`player.setDisplayName`、`kick` 等仍为纯文本字段，`api/text.md` 明确列出富文本入口与纯文本字段的边界。
- **游戏规则 R3 修正**：规范统一为**规范化 camelCase 输出**（`keepInventory`、`advanceTime`），不再误写 26.x snake_case；Paper/Folia/NeoForge 对齐同一组历史别名（`doDaylightCycle`→`advanceTime`、`doWeatherCycle`→`advanceWeather`、`doTileDrops`→`blockDrops`、`doEntityDrops`/`doMobLoot`→`entityDrops`）；Paper/Folia 的 `world.setGameRule` 对未知规则返回 `false`（不再静默 `true`）；Folia 的 `gameRuleCamel` 不再把已是 camelCase 的规则名小写化。同步更新 `values.md`、`api/world.md`。
- **Folia 世界查询**：`world.getPlayers` 改为全局在线玩家表按世界过滤（Core，世界范围）；`world.getEntities`/`world.getNearbyEntities` 在 Folia 上只能区域范围，降为 **标准档** 并标 `approx`（分档元数据、core.md、能力矩阵、文档同步；任务条目现为核心 108 / 标准 116 / 扩展 9）。`server.broadcast` 在 Folia 上改为逐在线玩家发送 + 控制台输出（`Bukkit.broadcast` 在 global 路由下只到控制台）。
- **能力表与限制同步**：`spec-support.json` 新增 Folia `world.getEntities`/`world.getNearbyEntities`、NeoForge `player.setLevel`、`command.register` 的 `approx`；移除 NeoForge 游戏规则的 `approx`（别名已对齐）；删除 NeoForge 已过时的 `world.getHighestBlockY`、gamerule 改名限制标记（COVERAGE 标记 26→24）。
- **错误码补全**：权限拒绝响应（`PluginThread`/`WorkerThread`）带 `code: permission-denied`，`PlatformHost.debugCommand` 默认错误带 `code: not-implemented`；任务错误语义不变。
- **Core 套件增强**：新增 `client:core-text`（断言客户端收到的广播不含原始 MiniMessage 标签）、游戏规则输出 camelCase + `doDaylightCycle` 历史别名可解析、`world.getPlayers` 含当前玩家。结果：**Paper 25/25、Folia 25/25、NeoForge 24/24**。
- **e2e 工具**：`awaitStableJar` 的 `minAgeMs` 60s→2s，避免构建后立刻运行 test 时悄悄回退到旧模板 runtime jar 造成假失败。
- 注：英文文档站仍为只读归档，本次仅更新中文文档与根 `changelog.md`。

### 能力模型扩展与通道错误码兜底

- **能力模型覆盖五类**：`getEnv().capabilities` 现包含 `tasks` / `events` / `text` / `formats` / `values`；`supports()` 新增 `text:<key>`、`format:<key>`（或 `formats:`）、`value:<key>`（或 `values:`）查询，旧运行时按生成的 Core 列表兜底（`spec-core.ts` 新增 `CORE_TEXT` / `CORE_FORMATS` / `CORE_VALUES`）。`spec-support.json` 声明 NeoForge 的缺口：`text.message-key-localization: none`、`formats.item-meta-full: none`、`values.world-type: none`。
- **`spec.level` 语义修正**：现在按全部五类综合计算「最高连续已实现（非 none）档位」——Paper/Folia 为 `standard`，NeoForge 因标准档文本/格式缺口（Message 本地化、完整 ItemStack.meta）诚实降为 `core`（Core 套件仍全绿；其能力表逐项可查）。
- **通道错误码兜底**：新增 `yeow.ErrorEnvelope`，在 `PluginThread` 的 `$_send` 出口为遗留的「只有 `err` 字段」响应（fs/http/service 等通道及未分类异常）统一补 `code: error`；WorkerThread 自身的错误（`workers cannot create workers` / `Unknown service op` 等）补 `invalid-argument` / `error`；权限拒绝与 debug 默认值沿用已有 code。新增 `ErrorEnvelopeTest`。
- **规范措辞收窄（MiniMessage 未知标签）**：`tiers.md` / `values.md` / `api/text.md` / `api/compatibility.md` 不再承诺「任何未识别标签都被消费」——只保证**已识别的受支持标签**不把原始 `<...>` 显示给玩家；未识别的自定义标签按平台 MiniMessage 解析器处理（可能按字面输出），插件不应依赖其被消费。
- **Core 套件扩展**：新增 `core.command.control`（`command.register` + `command.dispatch`）、`core.permission.control`（`permission.register` + `onPermissionCheck` 的 subscribeCheck/complete）、`core.player.quit`（断开时投递 `playerQuit`）。结果：**Paper 28/28、Folia 28/28、NeoForge 27/27**。`mvn install`/`mvn test`、`tsc`、`consistency`、文档 `build:cn` 通过；英文文档站保持冻结。

### npm 受信发布（GitHub Actions OIDC）

- 新增 `.github/workflows/publish-npm.yml`：通过 GitHub OIDC（npm Trusted Publishing，无 `NPM_TOKEN`）发布 `yeow-api` 与 `create-yeow`；支持 `workflow_dispatch` 与 `v*` 标签触发；已发布版本自动跳过；Node 24（npm ≥ 11.5.1）；权限 `id-token: write` + `contents: read`。
- `yeow-api/package.json` 与 `create-yeow/package.json` 增加 `repository`（`https://github.com/iYeXin/Yeow`，满足受信发布/来源校验的仓库 URL 精确匹配要求）与 `homepage`。
- `AGENTS.md` §4 记录 npm 受信发布所需字段：Organization/user `iYeXin`、Repository `Yeow`、Workflow filename `publish-npm.yml`、Environment name 留空、Allowed actions 勾选 `npm publish`。
## 2026-12-18

### 规范三档化开端：新增「三档规范」定义页 + 重修值域附录

- **三档规范**：新增 `specifications/tiers.md`（cn/en）——定义**核心（Core，MUST）/ 标准（Standard，SHOULD）/ 扩展（Extension，MAY）**、判定标准、支持度（`full` / `approx` / `none`）、硬规则（一项一档、字段级分档；Core 不得含只能近似/状态对比/mixin 的能力；Core 值域中立；文本降级不得暴露原始标签；协议层整体 Core，`service.registerNative` 属 Extension；档位只能升级、Standard→Core 需所有参考运行时 full 并通过核心套件）与首版分档摘要（任务 110/114/9、事件 21/13/7）。同步 cn/en sitemap、VitePress 侧边栏与模板 sitemap。
- **值域附录重修（三档化）**：
  - 分档：核心 = R1 注册键、R2 小写规范串、R4 翻译键、游戏模式/难度/环境/物品栏类型/文本颜色、`Message.key`、方块状态、`playerDeath.deathType`；标准 = 游戏规则（R3，版本相关）、音效/粒子/附魔/药水/属性/进度/配方键、玩家交互动作、计分板（展示槽/队伍颜色/队伍选项）、BossBar、ItemFlag、事件 `cause`/`reason`（推荐 R1 键）；扩展 = 世界类型、资源包状态、`ClickType`。
  - **去 Paper 值域耦合**：删除 Paper 专有 enum 清单（`DamageCause`/`TeleportCause`/`RegainReason` 不再维护，推荐 R1 键，旧 R5 仅兼容输入）；`Sound` 明确为 R1 键（`minecraft:block.note_block.pling`），修正任务/API 文档中「Paper 系 Sound 枚举名」的表述。
  - **游戏规则 R3 修正**：版本相关（1.20/1.21 camelCase；26.x snake_case 且 `doDaylightCycle`→`advanceTime` 等改名），入参必须兼容历史别名，出参为当前版本规范名。
  - **方块状态**：移除写死的完整键清单（版本无底洞），保留「常用键值规范 + 运行时/游戏百科为准」。
  - **其他**：伤害类型无法判定由 `UNKNOWN` 改为 `minecraft:generic`；`api/world.md` 游戏规则说明、`api/player.md` 等文档同步；`values.md` 锚点引用全部迁移；新增迁移说明章节。
- **验证**：`docs: build:cn` / `build:en` 通过（tiers/values 页面已生成）；`tests/consistency.mjs` 通过。
- **后续（按方案逐步落地）**：spec-tiers 元数据与全量标注 → core 清单/能力矩阵生成 → 运行时能力声明与统一错误码 → 参考运行时 Core 缺口修复 → core 一致性套件与插件开发者文档。

### 三档元数据与核心清单（`spec-tiers.json`）

- 新增 `yeow-doc-website/spec-tiers.json`（分档唯一事实源）：tasks 233（核心 110 / 标准 114 / 扩展 9）、events 41（21 / 13 / 7）、values 29（9 / 17 / 3）、text 26（11 / 11 / 4）、formats 15（12 / 1 / 2）。
- 新增 `yeow-doc-website/scripts/spec-tiers.mjs`（`npm run spec-tiers` / `spec-tiers:check`）：从元数据生成每个任务/事件模块页顶部的「档位速查」、`task/index.md` / `event/index.md` 的档位摘要，以及 `specifications/core.md`（cn/en，核心规范全量清单：核心任务/事件/值域/文本/格式）。
- 分档标注：全部任务模块页与事件模块页生成档位块；`core.md` 加入规范 README、cn/en sitemap、VitePress 侧边栏与模板 sitemap。
- `tests/consistency.mjs` 新增「spec tiers」校验：元数据合法性、任务/事件覆盖（与规范页 + Paper/NeoForge 实现 + EventMap 对齐）、生成物同步；`node tests/consistency.mjs` 通过；文档站点 cn/en 构建通过。
- 新增能力矩阵 `specifications/capability-matrix.md`（cn/en，生成物）：`scripts/spec-matrix.mjs` 从 Paper / Folia / NeoForge 的实现生成任务与事件覆盖（按档位汇总 + 逐项 ✅/⬜）；当前覆盖 Paper/Folia 任务 110/114/7、事件 21/13/7；NeoForge 任务 110/115/5、事件 21/13/1（差距即已记录的扩展项：6 个无上游事件、`setPlayerListName`、`recipe.add/remove` 等）。接入 `spec-matrix:check` 与 `consistency`。

### 运行时能力声明与统一错误语义

- `getEnv()` 增补 `spec.level` 与 `capabilities.tasks/events`；新增 `supports('task:<type>')` / `supports('event:<key>')`（运行时未上报能力时按 Core-only 兜底）；`yeow-api/src/spec-core.ts` 为生成的 Core 列表。
- 新增 `yeow-runtime/spec-capabilities.mjs`：从 `spec-tiers.json` + `spec-support.json` + 三平台实现生成 `yeow/spec-capabilities.json`（Paper/Folia 资源目录、NeoForge common 资源），由 `PlatformHost#specCapabilities()` 默认从 classpath 读取并在 `PluginThread.envStatic()` 注入 `__env`（Worker 继承）；`spec-support.json` 记录已声明的 `approx`/`none`（能力矩阵显示 ✅ / ≈ / ⬜）。
- 统一任务错误：新增 `yeow.NotImplementedException` / `yeow.TaskErrors`；Paper/Folia/NeoForge 任务表 default 统一抛 `NotImplementedException`；错误对象新增 `code`（`not-implemented` / `platform-unsupported` / `permission-denied` / `invalid-argument` / `error`），`err` 统一为 `Not implemented: <type>`；`yeow-api` 在 Error 上附加 `code`；e2e `task-error-shape` / `env` 场景、`AGENTS.md`、NeoForge README 同步。
- 文档：`api/env.md`（`spec`/`capabilities`/`supports()`）、`specifications/message/task.md`（错误对象 + `code`）、`specifications/tiers.md`（level/support 语义）、`tests/consistency.mjs` 校验 support/capability 生成物。
- 验证：`mvn package`（core/paper/folia）与 core/paper/folia JUnit 通过；`tsc`（yeow-api 与 e2e 测试插件）通过；文档构建 cn/en、`tests/consistency.mjs` 通过。

## 2026-10-23 ~ 2026-10-24

### 0.9.0：事件注册重塑、命名空间统一、预警与上报增强（破坏性）

> **破坏性**：`eventWatch` / `eventIntercept` 移除，`eventOn` 语义回到"监听并等待"；`Material` / `Gzip` 改名。

**事件 API：三种注册，收束到 `event` 命名空间**

- **默认监听** `event.on(eventType, handler)`（顶层 `eventOn`）：运行时**等待** handler 处理完再继续派发，
  handler 写入的字段（`e.cancelled = true`、`e.deathMessage = …`）或 `return { ... }` 在事件完成时被应用
  ——同名字段以**直接赋值**为准。**handler 返回 Promise 时事件立即结束**：同步段写入照常生效，
  `await` 之后的工作在后台继续（此后对事件对象的赋值不再生效）。
- **手动结束** `event.manual(eventType, handler)`（顶层 `eventManual`）：handler 收到 `(event, complete)`，
  由插件调用 `complete(result?)` 决定何时归还事件；`complete` 的参数与字段赋值**合并**回写
  （0.8.1 未发布的那处修复并入本版）。
- **只读订阅** `event.subscribe(eventType, handler)`（顶层 `eventSubscribe`）：即旧的 `eventWatch`——
  只读、运行时**完全不等待**、不应用任何回写；async handler 的 rejection 现在会进入 `reportError`（此前静默）。
- `event.off`（顶层 `eventOff`）退订；三种注册都返回带 `ready` 的订阅句柄。
- 移除 `eventWatch` / `eventIntercept` 与 `InterceptHandler` 类型；类型改名为 `OnHandler`（`event.on`）/
  `ManualHandler`（`event.manual`）/ `SubscribeHandler`（`event.subscribe`）。
- **协议未变**：`event.subscribe` 的 `mode: "watch"` 仍表示只读订阅，其余走等待路径；
  `manualComplete` 只是 JS 侧登记表字段，用于区分"何时发 `event.complete`"。

**命令**

- 新增 `command` 命名空间：`command.register(...)`（与顶层 `registerCommand` 同物）。
- `ManualCompleter` 的标志由 `manualRelease` 改名为 **`manualComplete`**。
- 自动模式 completer 返回 `Promise` 时，dev 模式每个命令**告警一次**（此前完全静默：
  补全被当作空列表释放，作者只能看到"Tab 没反应"）。

**命名空间统一为小驼峰**

- `Material` → **`material`**、`Gzip` → **`gzip`**（类是构造器，保持大驼峰：`Player` / `World` / `BossBar`…）。
- 新增 `event` 命名空间（`event.on` / `event.manual` / `event.subscribe` / `event.off`）；
  所有命名空间成员都保留等价的顶层导出。

**JS 侧上报：`debug.report`（类型化）**

- `debug.reportError` → **`debug.report`**：载荷新增 `type`（`jserror` 默认 | `warning`），
  `warning` 可带稳定 `code` 与结构化 `details`；**旧名 `reportError` 仍被运行时接受**——
  插件里自带的旧 `yeow-api` 副本无需改动。
- 运行时侧抽出 `JSReport`（解析 / 开发转发载荷 / 控制台日志行三合一）：桥层未捕获异常
  （`QuickJSException`）与 JS 主动上报走**同一条出口**，删掉两份重复的格式化代码；
  控制台行：错误 `[插件] JS Error: …`、告警 `[插件] JS Warning: … [code]`（worker 标 `[插件:worker]`）。
- dev-server 识别 `js-error` / `js-warning`：告警用黄色头部并展示 `code` / `details`，同样走 source-map 定位。
- **yeow-api 自动检测**（`warning` 的首个使用者）：
  · `event.on` / `event.manual`——事件归还之后的写入（`await` 之后再赋值、async handler
    `return { … }`、`complete()` 之后再改、重复 `complete()`）上报 `event.write-after-release`
    （含事件类型、被丢弃的字段、触发途径）；
  · `event.subscribe`——只读订阅里的任何字段写入上报 `event.write-readonly`；
  · 每个 handler 每种 code 只报一次；dev-server 按 source-map 定位到 **handler 注册点**（注册时捕获调用栈）。
- 新增公开 API `reportWarning(code, message, details?)`（与 `logError` 同一通道），插件/库作者可上报自己的用法告警。
- 测试：core 新增 `JSReportTest`；e2e 套件新增"JS 上报日志行核验"（`rec.expectJsReport(code)`），
  `client-extra` 故意写坏两处（只读订阅写字段、事件归还后写字段）并断言两条 code 出现在服务器日志。

**预警引擎（三次提醒 + 计数）**

- **提醒策略重做**：统计与节流粒度改为 **(告警 code, 插件)**——此前用的是**检测器**的 code，
  于是 `event.slow`/`event.timeout`、`tab.slow`/`tab.timeout`、`budget.congested`/`budget.restored`
  三对告警共用一个节流键、互相顶掉提醒。现在每个**提醒窗口**（`profile.warn-cooldown-seconds`，默认 30 分钟）
  内最多输出 `profile.warn-max-prints` 次（默认 **3**），每次附带累计触发次数；超出上限只计数、不再输出，
  **下一个窗口的首次输出附带上一窗口合计**（"30 分钟内触发 N 次（其中 M 次未输出）"）；连续一个窗口没有
  再次触发即计数归零；持续高频触发时窗口也会按自身时长滚动（否则超限后的合计永远看不到）。
- 同一窗口内同一 key 的多条告警（如同一插件的多个事件类型）合并为**一次触发**，只在统计里体现条数
  （`本窗口同类告警 N 条`），不会一个窗口烧光提醒额度；全局告警（积压/饱和）按 `*` 伪插件计数。
- **遗留修复**：插件卸载时清理其提醒计数（此前按插件累积且从不释放）；`warn-cooldown-seconds` 的代码默认值
  60 → **1800**（与生成的 config.yml / 文档一致）；`profile.enabled` 代码默认值 true → **false**
  （与"默认关闭逐任务采集"一致）；删除从未被读取的 `latency-degraded-multiplier` 配置键；
  `WarningDetector` 去掉无人使用的 `level()` / `cooldownMs()`（输出频率统一归引擎）；
  窗口判定改用单调时钟（`nanoTime`），不受系统时间跳变影响。
- **文案对齐 0.9.0 事件模型**：`event.slow` / `event.timeout` 的建议改为"只观察用 `event.subscribe`、
  必须改事件就只做同步段工作、异步决定用 `event.manual`"；心跳告警去掉"分片执行"等旧说法。
- **测试**：新增 `WarningEngineTest`（假时钟 + 日志捕获）覆盖三次提醒、超限只计数、跨窗口合计、
  安静归零、按 code / 插件独立计数、同窗口合并、卸载清理、窗口按时长滚动。

**Folia 遗留问题补齐**

- **`/yeow` 管理命令**：分派逻辑从 `paper/YeowRuntime` 提炼到 core 的 `AdminCommand`（含用法文本、Tab 补全、
  `Sender` 适配），Folia 用 `BukkitCommand` 注册**同一份实现**——`load / install / update / unload / uninstall /
  reload / profile / track` 在 Folia 上可用（`reload` / `unload` 相关 e2e 探针通过）。
- **Folia 插桩装配**：`FoliaEventBridge.setSink` / `FoliaCommandBridge.setProfileSink` 接入 Profiler，与 Paper 对齐（超时同样记录样本、按插件分别上报耗时）：`event.slow` / `event.timeout` /
  `tab.slow` / `tab.timeout` 在 Folia 上可触发，`/yeow profile` 带事件/补全数据。
- **预警/自恢复时间源接通（tick 插桩）**：`FoliaScheduler` 在每个 tick 边界向 Profiler 上报
  「本 tick 跨区域任务执行时间合计 + 三级队列深度」（`noteTaskTime` / `tickInstrumentation`，
  把原有"每 tick 全局任务"扩为职责四合一），与 Paper 同口径（心跳 ping、告警检测、挂起自恢复与
  `/yeow profile` 环形数据都由每 tick 窗口驱动）。
  单测 `FoliaSchedulerInstrumentationTest`（5 例：累加 / 每 tick 清零 / 负数忽略 / 无 sink / 插桩抛错不影响调度）。
- **`scheduler.saturated` 按平台分流（指标口径）**：该判定的分母 `tickDurationSumNs` 在 Paper 上是
  pump 的**墙钟**（tick 预算占用，HIGH+NORMAL 耗时为子集 ⇒ 比值 ≤100% 有明确含义），在 Folia 上是
  **跨区域任务执行时间合计**（并行重叠重复计入、含 LOW，可远超 20ms）⇒ 比值退化为"实时任务占总任务
  时间比"，纯实时负载即使每秒只跑几毫秒也会接近 100%——误报并掩盖真实积压。因此 Folia 上停用该检测器
  （饱和信号交由与平台无关的 `budget.congested` 承担），其"自动扩容 tick 预算"的建议在 Folia 上改为
  **固定预算、无动态扩容**（Folia 没有 `BudgetScaler`，`profile.scaler.*` 在 Folia 上不生效）。
  `TickMetric` / `WindowMetrics` / `ProfileConfig` 补平台口径说明；`DetectorTest` 新增 2 例守住分流。
- **e2e 新增 profiler 探针**（`profile:window-data`）：`/yeow profile` 必须报告 ≥5 个 1s 窗口
  （适配器写入 `profile.enabled: true`）。窗口只能由每 tick 的 `onTick` 驱动，因此这是
  「插桩已接线」的端到端证据。
- **`debug` 通道 command 节点（fill 基准）**：Folia 按区块把 fill 投递到各自的 region 线程执行，
  与 Paper 同口径返回 `{count, elapsedMs, blocksPerSec}`。
- **停用阶段资源清理**：`FoliaRuntime.onGameThread` 在插件已停用（关服/重载）时就地执行清理，
  不再因 `IllegalPluginAccessException` 把事件订阅 / 命令表 / BossBar 留在原地；`purgePlatformResources`
  同时退订**权限检查**回调（否则重载后 `permission.subscribeCheck` 会与旧回调串线）。
- **e2e 平台差异显式化**：新增 `rec.skip()` 与套件侧 `skipped` 统计（不计通过也不计失败，原因随报告展示，
  终端为灰色 `−`、Markdown 为 ⏭）；Folia 的两项**上游能力缺失**（全局记分板目标创建、`PlayerTeleportEvent`
  不派发）改为 skipped；`/yeow` 探针通过。
- 实测：`full-folia` **141 passed / 0 failed / 2 skipped**（`profile:window-data` 探针通过，34 个 1s 窗口），
  Paper `full` **143 passed / 0 failed**（26 个窗口）；`quickjs` 4/4。

**等待策略：100µs 自旋 ↔ 100µs park（`yeow.util.AdaptiveWait`）**

- 事件、Tab 补全、权限检查等待完成帧统一改为混合等待：
  100µs 自旋窗口内一旦排空到任务就**重新计时**；窗口内没有任务则 `parkNanos(100µs)`，醒来先排空——
  排到任务就回到自旋，否则继续 park，直到超时。100µs 内到达的 `event.complete` 仍走低延迟快路径，
  静默期把 CPU 让出来。
- 落点：Paper（`EventBridge` 两个等待点、`CommandBridge` Tab、`PermissionBridge`）、
  Folia（`SpinPump`：事件 + 补全 + 权限检查共用）、NeoForge（`EventDispatcher` / `PermissionModel` /
  `CommandBridge`）。`drainDuringWait` / `drainForPlugins` 返回执行任务数，供"是否排到活"判断。
- `PaperScheduler.idleSpin` **保持原样**：它等的是"新任务"而不是完成信号，没有 unpark 钩子时贸然 park
  会让 `for await` 热循环每轮多等 100µs（注释里已写明该权衡）。
- 验证：`mvn test`（含 `AdaptiveWaitTest`）通过；Paper `full` **143/0**、Folia `full-folia` **141/0**；
  NeoForge 26.1 冒烟 **16/16**（含 `playerJoin`/`playerQuit` 与权限检查全链路）。

**NeoForge 开发预览（新平台，0.9.0，不发布）**

- **形态与分层**：独立 Gradle 工程（ModDevGradle `2.0.148`），不进 Maven reactor；一个 MC 行一个模组
  （`yeow-neoforge-<mc>-<v>.jar`，`mods.toml` 的 `versionRange` 锁行），当前 **26.1 / 26.2 / 26.3**。
  `common/`（平台中立：调度器 / 事件等待 / 权限 / 命令注册表 / 任务 switch，**不 import MC**）+
  `versions/_family26/`（`@Mod` 入口与 4 个 SPI 实现）+ `versions/<mc>/`（`build.gradle` + `mods.toml`）。
  插件仍是单一 `.yeow.zip`，放 `<gameDir>/yeow/`；数据根与 `runtime/config.yml` 同目录。
- **运行环境**：纯客户端（无集成服务端）**不初始化运行时、不扫描/加载插件**——运行时延迟到服务端生命周期事件
  （`RegisterCommandsEvent` / `ServerStartedEvent`）才创建；单人 / 局域网随集成服务端正常加载；退出世界 / 关服时
  关闭并丢弃运行时，重进重建。- **规范覆盖**：任务 **215/218（99%）**、控制帧 **11/11**、事件 **35/41**；余下 `recipe.add` / `recipe.remove`
  （需数据包 + `/reload`）与 `player.setPlayerListName`（26.1 无 setter）。已实现面覆盖
  `server` / `player` / `world` / `entity` / `scoreboard` / `pdc` / `inventory` / `bossbar` / `advancement` /
  `chunk` / `material` / `block` 与 `recipe.getForItem`。逐条对照见 `neoforge/COVERAGE.md`（生成器
  `coverage.mjs`，`--check` 防漂移）；源码里的 `// LIMITATION(26.1): …` 汇总为 **30 项**已知限制。
- **事件**：玩家 19 + 实体 7 + 方块 2 + 库存 2 + 服务器 1；可回写字段按事件能力映射
  （`message` / `to` / `damage` / `amount` / `target` / `newFoodLevel` 等）。移动 / 潜行 / 飞行 / 饥饿用
  `PlayerTickEvent` 状态对比产生；不可取消的事件用等价手段（伤害归零、清空爆炸方块、关闭容器）并注明；
  `inventoryClick` 仅自定义 Inventory（原版容器点击无上游钩子）。余下 6 个无上游事件（`blockFade` /
  `blockSpread` / `blockExplode` / `serverPing` / `projectileLaunch` / `playerResourcePackStatus`）
  订阅时明确告警，需要 mixin。
- **文本**：`player.sendMessage` / `sendActionBar` / `sendTitle` / `sendTabHeader` 同时支持 **MiniMessage**
  （Adventure 的 `adventure-text-minimessage` + `adventure-text-serializer-gson` 随模组打包）与
  **旧式 `§` / `&`**；含 `<` 走 MiniMessage，否则走 `§`，解析失败自动回退。
- **版本分叉**：`EntityHooks`（26.3 `setPermanentlyInvulnerable`）、`ScoreboardHooks`（26.2+ 队伍颜色
  `Optional<TeamColor>`）、`RecipeHooks`（26.3 `SlotDisplay` 返回 `Holder<Item>`）——单点差异写成小 hook
  放版本目录（必要时 `_family26/src/compat/java`），**不要**用 `sourceSets.exclude`。
- **打包策略**：不打包 gson（MC / NeoForge 自带，避免 module path 上的 split package）；打包 snakeyaml
  与 Adventure（MC 均不自带）。
- **26.1 API 迁移**：`ResourceLocation` → `Identifier`、`Registry#get` 返回 `Optional<Holder>`、
  `CommandSourceStack.permissions()`、`BreakBlockEvent` 换包、世界时间改 WorldClock、gamerule 改名
  （`doDaylightCycle` → `advanceTime` 等，已别名兼容）、`performPrefixedCommand` 返回 void（改走 dispatcher）。
- **权限**：统一走 Yeow 模型（`{node, default}` 注册表 + `onPermissionCheck` → 默认值 `all` / `op` / `none`，
  控制台恒允许），不依赖 NeoForge 权限。
- **验证**：三个 MC 行共用同一份家族源码（仅 3 处小分叉）编译通过，产物无 `net/minecraft` / `net/neoforged`
  泄漏；26.1 冒烟 **16/16**；`full-neoforge` e2e **132 passed / 6 failed**（剩余为：`setPlayerListName` 未实现、
  2 个无上游事件、假客户端 `player_input` 未被 26.1 采纳、1 项偶发、无控制台通道导致 reload 探针跳过）。
  e2e 适配器使用 Gradle 开发服务器（无独立 server jar），**不转发 stdin ⇒ 无控制台通道**，`/yeow` 探针跳过。
- **示例插件 `test/practical-tools`**：`/rtp`、`/back`、`/sethome`、`/home`、`/delhome`、`/homes`、`/heal`
  与连锁挖矿；`yeow-api` 指向源码（`file:` + esbuild alias）。单人游戏实测通过，服务端正确性另由 e2e 覆盖。

**脚手架（create-yeow）**

- 支持位置参数指定项目名（`npm create yeow my-plugin`）；横幅打印真实版本；
  `.gitignore` 改为补齐缺失条目而非整体覆盖；dev-server 启动前清理 `plugins/` 中**其他版本**的
  `yeow-runtime-*.jar`（旧 jar 会被 Paper 一并加载）。

**文档（cn 源 + en 镜像）**

- `api/event.md` 按新模型重写（三种注册、对比表、回写三方式与约束、选择指南）；
  `advanced/events.md`、`specifications/event/index.md`、`specifications/task/event-system.md`、
  `specifications/runtime/index.md` 同步改写；
- `api/command.md` 改 `manualComplete` 并补 `command` 命名空间；全站 `Material.` / `Gzip.` →
  `material.` / `gzip.`；sitemap 与 Hangar 主页同步；
- `specifications/message/debug.md` 按 `report` 重写（类型表、兼容说明、dev 转发类型），`worker.md` /
  `specifications/README.md` / `advanced/channels.md` / `advanced/architecture.md` / `cli.md` 同步；
- 规范新增 **v1-pre（V1 前规划）** 模块：只记录 V1 冻结前的候选池（取消语义分层、载荷中立化、候补事件/任务、
  能力矩阵元数据），**明确不实现**、不新增 task/event 条目；cn/en 站点导航、sitemap 与模板 sitemap 同步。- `runtime-warning.md` 新增「提醒与计数机制（三次提醒）」+ 配置项 `warn-max-prints`，并指向 JS 侧上报；
  `api/event.md`、`advanced/events.md` 补自动检测说明；
- 顺带修正：事件示例的"载荷含玩家名"与"同步操作加 `Sync` 后缀"等残留说法、`api/fs.md` 的
  `exists`/`mkdir` 语义、方块事件的 `world` 字段（规范漏写）。

**测试**

- `full` 新增 `event-manual-merge` 用例（`event.manual` 里写 `e.damage = 0` 后用**无参** `complete()` 归还，
  探针实体生命值必须不变）——旧实现会丢掉字段赋值；e2e 测试插件全部迁移到新 API。

**版本**

- 版本同构 **16 处**升到 **0.9.0**；桥源码未变，构件按同一源码重建为 `wiki.yexin:yeow-quickjs:0.9.0`；
  模板资产改名为 `yeow-runtime-0.9.0.jar` / `yeow-runtime-folia-0.9.0.jar` / `yeow-template-0.9.0.jar`。


---

## 2026-10-17

### 0.8.0：移除同步 API（破坏性）

**API**

- 删除全部同步入口：127 个 `*Sync` 名字 / 140 处声明、81 个同步属性访问器（仅保留 `Player.inventory`、
  `BossBar.handle` 两个本地 getter）、`callBatch` 与 `call` 导出，以及 65 段 `@yeow-sync-warning` 注释。
- 字段访问统一为方法：`await player.getHealth()` / `await player.setHealth(20)`；新增 `Player.getName()`；
  `isOp()`、`isOnline()`、`isFlying()`、`isSneaking()`、`isSprinting()`、`isGlowing()`、`isInvulnerable()`、
  `isSilent()`、`hasGravity()`、`isOnGround()`、`isDead()` 去掉 `Async` 后缀。
- `world` 补充 `getTime`/`setTime`、`getStorm`/`setStorm`、`getThundering`/`setThundering`、
  `getDifficulty`/`setDifficulty`、`getSpawnLocation`/`setSpawnLocation`。
- 新增只读快照 `player.snap()` / `entity.snap()` / `world.snap()`：一次往返取回常用字段，返回冻结对象
  （`PlayerSnapshot extends EntitySnapshot`），并提供 `isAlive`、`isLiving`、`distanceTo`、`isWithin`、
  `gameRule`、`isRaining`、`toObject`、`toJSON` 等本地方法。
- `registerCommand` / `registerPermission` 返回 `Promise`；`http.listen` 返回 `Promise<HttpResult>`。
- `getEnv()` 不再包含 `timestamp`（环境信息为静态快照；需要时间用 `Date.now()` / `performance.now()`），
  `env` 通道与 `__env` 注入同步调整。

**事件**

- `eventOn` 更名为 `eventWatch`（订阅），新增 `eventIntercept`（拦截，支持 `{ manualRelease: true }`）。
  订阅拿到只读事件（`Readonly<Event>`），运行时投递后不等待；拦截可修改事件并等待 `event.complete`。
  协议上 `event.subscribe` 增加 `mode: "watch"`，事件桥分别维护观察者与拦截者两张订阅表。
- 订阅句柄带 `ready`：同一段代码内"订阅后立即触发"需 `await sub.ready`（Folia 上订阅与游戏操作不在同一
  调度队列，没有先后保证）。
- 权限检查从事件体系移出：改用 `onPermissionCheck(handler)`，协议为 `permission.subscribeCheck` /
  `permission.complete`（`_checkId` 关联请求与回答）。handler 可返回 `true` / `false` / `{ allowed }`
  或对应 Promise；返回 `undefined` 回退 Bukkit。该接口面向权限管理插件。
- 运行时新增 `PermissionBridge`（Paper）/ `FoliaPermissionBridge`；`EventBridge` / `FoliaEventBridge`
  不再包含权限逻辑。

**运行时**

- `event.complete` / `command.tabComplete` 改用 task 帧内部字段 `noReply`：事件结束时不再阻塞 JS 线程
  等待一次往返（空 `cb` 仍是同步语义，由 JUnit 覆盖）。
- `service` 的 `register` / `registerNative` / `info` / `unregister` 改为回调返回。
- `util.toB64` 与流式 UTF-8 编解码改用本地 `TextEncoder` / `TextDecoder`，异步路径不再夹带同步往返。
- 公开 API 不再读取 `$send` 的返回值；`consistency` 增加静态检查：`$send` 只能作为语句出现。

**测试与文档**

- e2e 75 处同步调用迁移为异步；新增 `permission` 套件与 `watch-does-not-modify` 用例。
- `quickjs` 4/4；Paper `full` 139 通过 / 0 失败；Folia `full-folia` 133 通过 / 6 失败（见「已知项」）。
- 12 行矩阵（`--no-block-bench`）：Paper 1.18.2 / 1.21.1 / 1.21.4 `138/0`，1.19.4 / 1.20.4 `135/1`，
  1.21.8 / 26.1.2 `137/1`；Folia 1.21.4 `132/6`，1.19.4 / 1.20.4 `129/7`，1.21.8 `131/7`。
- 文档 cn/en 全面改写（事件两种注册、快照、异步 API、权限检查独立）；文档站已发布。

**已知项**

- Folia 缺少 `/yeow` 管理命令：`reload:re-ready`（×2）、`cmd:shared-survives-unload`、
  `http:sweep-after-reload` 四个探针在 Folia 上失败，Paper 全部通过。
- 平台差异：`scoreboard`（Folia 不支持创建目标）、`player-teleport-event`（`teleportAsync` 不派发）。
- 版本与协议：`entity-target-event`（1.19.4 偶发）、`client-sneak-event`（1.21.8 / 26.1.2）、
  `client-player-command`（1.19–1.20.4 的 `chat_command` 需已签名会话，假客户端无法驱动）。

### 测试套件（矩阵并行 + 假客户端）

- **多版本矩阵并行**：`--matrix-jobs=<N>`（默认 `min(CPU-1, 空闲GB/5, 8)`）逐 (平台, 版本) 行并行；构建集中在一次串行
  `--build-only`，各行以 `--no-build` 与独立端口启动，运行锁按 (平台, 版本) 粒度。12 行耗时约 2 分钟。
- **适配器始终写入 `server-port`**：矩阵各行使用预留端口，缓存世界目录不再滞留在旧端口。
- **聊天 / 命令载荷按版本协议构造**（`tests/lib/protocol.mjs`）：该库不提供 `client.chat`；
  `chat_message.acknowledged` 为 3 字节 buffer（类型不符会导致序列化失败并中断收发循环）。

### 审计修复：运行时缺陷（P0/P1）

> 对代码 / 构建链 / 测试 / 文档做了一次系统性审计后分批修复。

- **Worker 的 `lifecycle:gc-collect` 不再误杀 Worker**：该通道语义此前在两个执行单元里**分叉**——Worker 把**所有** lifecycle 帧当卸载信号，于是 `init.js` 每次消息分发后自动发送的句柄回收帧会静默终止其消息循环（Worker 中任意 JS 句柄被 GC 即失效，且无任何日志）。新增 `yeow.channel.LifecycleFrame` 作为**唯一**语义实现（`gc-collect` = 释放 id 后继续运行；其余才是卸载信号），`PluginThread` / `WorkerThread` 共用；顺带把原先 `p.getAsJsonArray("ids")` 的裸取（缺字段抛 NPE）改为容错读取。
- **热重载后 HTTP 挂起清扫恢复生效**：清扫任务此前用一次性 `AtomicBoolean` 守卫"首次 listen 注册一次"，而 `cleanupResources()` 取消任务却不重置守卫 → 重载后 JS 侧从不 `respond` 的请求**永不超时**（`httpPending` 无界增长、客户端连接永久挂起）。改为在 `run()` 里与 timer 执行器**同生命周期**注册，二者同建同销。
- **卸载插件不再误删其它插件的同名命令**：`unregisterAll` 此前按 `cmd.getName()` 匹配注册表的**值**，而 Bukkit 的 `SimpleCommandMap` 让同名命令并存（第二个注册者落到 `fallbackPrefix:name` 键下）→ 卸载一个插件会连带摘掉别人的同名命令，并随即 `syncCommands()` 把它从客户端补全列表里抹掉。改为按命令**实例身份**移除（新增 `yeow.util.OwnedEntries`）。
- **Tab 补全请求 id 化**：等待键此前是"每条命令一个"的持久 `compCbId`，并发 Tab 请求互相覆盖 → 先到者自旋满 1s 超时并回退宿主默认补全、后到者拿到先到者的结果。运行时为每次请求生成 `tab:<cmd>#<seq>` 并随载荷下发 `_reqId`，`yeow-api` 原样回传（未下发时回退旧行为）。
- **重载路径主线程化**：宿主结构（命令表 `HashMap`、玩家视图、BossBar）此前会被 dev WebSocket 线程 / 挂起恢复线程直接调用。新增 `PlatformHost.onGameThreadAndWait(r, timeoutMs, what)`，平台侧 `purgePlatformResources` / `syncCommands` 一律经它派发；并把**事件退订**提前到破坏性清理之前（否则 `closeInventory` 会在主线程上为待卸载插件空等事件超时）。
- **调度泵顶层保护**：`mainTickPump` 此前没有顶层 try/catch——profiler / 告警 / 收集器任一处抛异常都会逃进宿主调度器，使**全部游戏任务停摆**。现在 tick 插桩与预算缩放在独立 try/catch 内；`WindowCollector` 的窗口通知改到**锁外**（此前监听器在持有累加器监视器时被同步调用）。
- 清理：`inject()` 里那条 `console.log = function(){}` 是**死语句**（在 `init.js` 之前执行、且 `init.js` 随后整体替换 `console` 对象；桥也未编译 `quickjs-libc.c`），已删除——它是一处陷阱：一旦有人调整顺序，全部 `console.log` 会无声消失。

### 测试体系：跨语言一致性 + 仓库级 CI + 新探针

- **跨语言一致性校验**（`tests/consistency.mjs`，纯 Node 零依赖，挂在 `quickjs` 层）：事件键三方（Paper `EventBridge.EVENTS` ↔ Folia 注册 switch ↔ `yeow-api` `EventMap`）、任务类型三方 + API 引用是否都已实现、可回写字段（Paper / Folia / 文档 cn+en）、**版本同构 16 处**、模板资产 jar 集合、**模板 `sitemap.md` 与 `docs/cn/sitemap.md` 一致**。白名单须精确匹配（条目消失时也会报错），避免掩盖后续漂移。
- **仓库级 CI**（`.github/workflows/ci.yml`）：此前根仓库**没有任何 workflow**，`consistency` / `typescript` / `java`（桥 + 单测）/ `e2e-paper` 四个 job。
- **新增 e2e 探针**：① **控制台指令通道**（适配器 `command()` → 套件 `POST /console`，顺带解开文档中"`serverCommand` 未覆盖"的盲区）；② **重载探针**（报告到齐后 `/yeow reload <plugin>`，要求插件重新执行入口）；③ **HTTP 清扫探针**（永不应答路径必须在 `http.pending-timeout-ms` 后收到 503；该值与 `http.sweep-interval-ms` 进运行时配置）；④ **跨插件同名命令注销探针**（两插件同名注册 → `/yeow unload` 其一 → 以完全限定名复核另一份仍可解析）。
- **`console.*` 与 `log.*` 两条路径分别核验**：`console` 由引导脚本 `init.js` 注入、与 `yeow-api` 的 `log.*` 是两个不同入口，此前只有后者有测试覆盖。
- **运行时 jar 解析收紧**：模板 assets 与 `target/` 的匹配式改为**锚定**（排除空骨架 `yeow-template-*.jar` 与 shade 前的 `original-*.jar`），`newestJar` 改按 mtime 排序，显式 `--runtime` / 环境变量指向缺失文件时**直接报错**而非静默换构件。实测：此前"回退模板 assets"这条路径拿到的其实是 **2968 字节的骨架 jar**，即重建运行时后 60s 内跑 e2e 加载的不是运行时。
- 每条新增探针都做了反向验证：把缺陷改回去，确认断言确实失败；据此纠正了两处判断（e2e 清扫探针抓不到 `reloadInternal` 路径；`CommandBridge` 的 `syncCommands()` 并非缺陷）。。

### 工具链（脚手架 / dev-server / 下载）

- `serverjar.mjs` 下载健壮化：临时文件 + 校验后原子 `rename`、响应流错误处理、截断检测、超时；Fill API 调用补 `r.ok` / 超时 / 重试（此前一次 IPv6 抖动就以 `fetch failed` 中止整轮）。
- 套件超时**前置**到 `adapter.start` 之前（下载/启动阶段此前没有时限，最容易挂住的阶段反而无保护）；停止兜底（20s 宽限后 `kill`，杜绝孤儿 JVM 占端口、锁插件包）。
- `create-yeow` 模板 `build.js` 的类型检查改用**本地** typescript（原先无条件 `npx -p typescript`：忽略已声明的依赖、需要联网、版本可能不一致）。
- dev-server：headless/交互退出码如实（非计划退出不再一律 `exit(0)`，服务端崩溃不再看起来像成功）；Paper 自动下载迁到 **Fill API v3**（v2 已 sunset，实测 410 Gone）；JDK 解析排除 **JBR**（Android Studio 自带 JVM 会让服务端以 `0xC0000409` 崩溃）；`dev.memory` 与 `java` 这两个此前**没人读**的配置项落地（内存参数化 + 最低 JDK 主版本前置校验）。

### 文档口径与漂移

- **Java 版本口径统一**：`yeow-runtime` / `yeow-template` 为编译目标 **17**（class 61，旧版 Paper 的重映射器才能加载），`yeow-tools` 为 21，服务端本体另按版本要求；`README` / `CONTRIBUTING` 此前写作 "Java 21" / "JDK 21+"，与 pom 的 `<release>17</release>` 矛盾。
- `changelog.md` 2026-10-17 的「矩阵结果」与「矩阵实测」**整段重复**已合并；`numPlayers` 的平台说明改为"要求派发的事件实例是 Paper 的 `PaperServerListPingEvent`"（Folia 派生自 Paper，实际通常也生效）；`.gitignore` 注释编码损坏修复。
- `yeow-api` 事件接口把**运行时不会应用的字段**标注 `readonly`（此前 `e.newLevel = 5` 能通过类型检查却被静默忽略；可写集的唯一来源是 `applyMods`，已由一致性校验与文档表交叉守住）。
- `YeowConfig` 的孤儿 javadoc、`versions.mjs` 的重复 javadoc 清理。

### 已知未完成（如实记录）

- **并发 Tab 补全的集成用例**未落地：插件侧能收到两个并发请求（实测 2/2 且 token 正确），但**新加入的辅助假客户端收不到任何 `tab_complete` 响应包**（`E2E_CLIENT_TRACE` 亦无入站包），疑似测试夹具的客户端就绪度问题而非运行时缺陷。需要先让辅助客户端"热"起来（或在客户端阶段内用已就绪的客户端发起）才能建立判定点。
- **Folia 没有 `/yeow` 管理命令**：已确认并**如实写入文档**（`operations.md` 的"平台范围"、`advanced/folia.md` 的"已知差异"、cn + en 双语），移植列为后续特性（`FoliaRuntime` 需补 `registerYeowCommand`：8 个子命令 + Tab 补全 + 权限，约 200 行）。
- 实测记录（Paper 1.21.4）：两个插件注册同名命令时，**裸名**从控制台派发不到任何一个，只有 `<plugin>:<name>` 完全限定名可用——属 Bukkit 命令表行为，供后续判断。

### 协议细节修正（`http:listen` 字段契约）

- `pluginName` 是**协议遗留字段**：运行时不读取（`serverId` 用插件自身名字构造）——Java 侧不再裸取（缺失曾 NPE 成 `Cannot invoke "…getAsString()" because … is null`），规范（cn + en）改为"接受但忽略/可选"。
- `callbackId` **确认为必需**（它就是请求回调的投递目标），缺失时返回明确的 `{ "err": "listen requires callbackId" }` 而不是 NPE 文案；新增 JUnit `PluginThreadReloadTest#httpListenFieldContract` 覆盖这两种情形（已负向验证）。
- 顺带修正一处**由本批修复引入的文档漂移**：规格里"`listen` 首次调用时启动周期清扫"已过时——清扫现与插件执行单元**同生命周期**注册，因此热重载后依然生效。

### 文档：为什么移除同步 API（决定与缘由）

- 新增[进阶 · 为什么移除同步 API](yeow-doc-website/docs/cn/advanced/sync-api-removal.md)（cn 源 + en 镜像）：**决定**（API 层面移除全部同步入口——`*Sync` 方法、同步属性读写、`callBatch`；底层机制暂留；逃生门为手写 `$send`）、**按难度展开的等待环**、**试过的缓解手段与边界**、**第二类缘由**（封死运行时演进空间）、代价、逃生门与证据索引。同时登记进 cn/en sitemap（含模板镜像）与两侧侧边栏、进阶索引。
- **关键结论（更正了一处早期判断）**："自旋执行任务"**不是同步 API 的兜底**，而是"在事件处理过程中操作游戏"这件事本身的**前提**——事件派发发生在游戏线程上，此刻它不再运行每 tick 泵，因此若自旋期间不执行任务，handler 里发出的**任何**游戏操作（**包括纯异步 `await`**）都会互等。它带来的第二个收益才是兜住**交错死锁**：Paper 排空的是**全局三级池**，所以被阻塞插件"仍在池中"的任务会被自旋线程就地执行。
- **Folia 的 L 方案**（任务回收：把该插件"已投递、尚未开始执行"的任务抢回来自己执行，`PENDING → RUNNING` / `PENDING → RECLAIMED` 原子裁决）：只回收**本事件相关插件**的任务——收益是空间局部性、按插件名过滤成本低、保住并发；代价是**交错死锁回归**，而放弃 L 换不来解决，只会同时丢掉并发、多付一轮 `ownedHere` 过滤，且跨区域候选任务仍无法就地执行。
- **推论（写入文档）**：**交错死锁是"同步专属"现象**——全异步之后没有 JS 线程阻塞等待游戏任务，需要"就地执行"的只剩框架自身的控制帧（`event.complete` / `command.tabComplete`），而它们必然来自当前事件/补全的插件集合，**恰好落在 L 方案覆盖范围内**。因此移除同步 API 之后 L 方案重新够用，那张"平台权衡表"随之基本失去存在必要。
- 消除文档自相矛盾：`advanced/scheduler.md`（cn+en）的"少量调用同步 API 不会有问题""如果必须使用同步 API 就分片"已标注**不再成立**并指向新文档，「手动分片」示例改为异步 `await` + `postBatch`。顺带修正该文件两处事实错误：**同步任务默认 `normal`** 而非高优先级（`RuntimeCore.parsePriority(null)`）；事件字段赋值（`e.cancelled = true` 等）**没有**跨线程往返，异步模型下原样成立。

### 版本 0.7.0 → 0.8.0（开发线）

- 版本同构 **16 处**整体升到 **0.8.0**（由 `tests/consistency.mjs` 校验）：runtime parent / core / paper / folia 的 pom（含 `<quickjs.version>`）、`yeow-template`（自身版本 + `yeow-runtime` 依赖）、`yeow-api` 与 `create-yeow` 的 `package.json`、模板的 `yeow-api` 依赖范围、`quickjs-wrapper/CHANGELOG.md`、`build.js` / `dev-server.js` 的 jar 引用、模板资产三个 jar 的文件名。
- **桥 0.8.0**：桥源码在本线**未变**（无 API / 行为变更），构件按同一源码重新构建并重装到本地 m2（`wiki.yexin:yeow-quickjs:0.8.0`）；条目在 `quickjs-wrapper/CHANGELOG.md` 中如实记录。
- 模板资产重命名为 `yeow-runtime-0.8.0.jar` / `yeow-runtime-folia-0.8.0.jar` / `yeow-template-0.8.0.jar`，旧的 0.7.0 三个已删除——`consistency.mjs` 的"资产 jar 集合必须**恰好**等于三个版本一致的 jar"即守此约束（防止陈旧 jar 被提交）。
- 文档中的具体 jar 名同步（`README` / `CONTRIBUTING` / `getting-started` / `folia`，cn + en）、`AGENTS.md` 的"当前版本"同步。

---

## 2026-09-24 ~ 2026-09-27

> 0.7.0 破坏性开发（暂不发布）：消息协议统一 + 运行时跨版本兼容 + 测试套件多版本矩阵。

### 消息协议统一（0.7.0，破坏性，暂不发布）

- **统一上行帧** `$send(channel, t, p)`（`$_send(channel, t, json)`）；**统一下行帧** `$hm(t, p, r)`（桥层 `callHandleArgs` 多参投递，载体 `yeow.channel.DownMessage`）——线缆上不再有 `{t,p}` / `{"t","p","r"}` 信封嵌套；移除 `PluginThread.normalize` 过渡层，处理器直接接收 `(t, p)`，`log` 兜底与 `debug.payload` 回显复用解析前的原始 JSON 串。
- **quickjs-wrapper 0.7.0**：新增 `QuickJSContext.callHandleArgs(long, String...)` 与原生 `nativeCallHandleArgs`（多参下行，零参可用）；修复 `interrupt()` / `destroy()` 竞争（跨线程 use-after-free）、C 层转换递归深度上限（循环 / 超深对象不再爆栈）与孤立的 ArrayBuffer 探测异常。
- **版本全面 0.7.0**（runtime core/paper/folia、template、yeow-api、create-yeow、桥）；模板资产 jar 同步改名（`yeow-runtime-0.7.0.jar` / `yeow-runtime-folia-0.7.0.jar` / `yeow-template-0.7.0.jar`）并更新 `build.js` / `dev-server.js` 引用。
- **权限与调度**：`PermissionGate` 统一为 `channel:op` 节点并明确默认拒绝集；调度器去 gson 序列化（原始对象入队）。
- **性能（`debug.payload` 往返 p50，ms/op）**：同步 `empty` / `nested` / `array×100` = 0.003 / 0.018 / 0.027；异步 `empty` / `flat8` / `nested` ≈ 0.012 / 0.020 / 0.029。

### 运行时（跨版本兼容）

- **编译目标 Java 17**（class 61）：旧版 Paper（1.18–1.20）的重映射器可加载。
- **Folia in-flight 回收**：投递副本过原子守卫（`PENDING→RUNNING` 执行 / `PENDING→RECLAIMED` 抢回，只有 CAS 胜者执行，结果单次交付）；事件 / 补全触发即按插件抢回已投递任务并走正常执行路径——解开"JS 等已投递任务 / 事件等 JS"的 5s 闭环；in-flight 上限不再阻断可就地执行的任务。
- **任务 id 归 core**：全局单调递增 `int64` 改由 **core** 在提交时分配（`TaskIds.next()`）并随 `TaskScheduler` 提交签名下传；平台**只携带、不自行分配**。Folia 用它作为 **in-flight 表键**与回收次序基准（删除自身的 `NEXT_TASK_ID` / `inflightSeq`），Paper 同样携带；该 id 进入 `TaskMetric`（Profile 样本）与调度器日志，把"入队 → 执行 → 回收 → 完成"关联起来。
- **跨版本常量兼容**：命名空间键 → 旧版常量名回退（`minecraft:flame`→`FLAME`、`HASTE`→`FAST_DIGGING` 等别名表）+ `Registry` 反射兼容 shim（不假设 class/interface 形态）——1.18–1.20.4 的枚举 / 类差异不再抛错。
- **命令建议树**：`CommandBridge` / `FoliaCommandBridge` 在 register 与 unregisterAll 后显式 `syncCommands()`（沿用版本容错反射）——旧版（≤1.20.4）客户端 Tab 补全可见插件命令。
- **`GameRule` 按声明类型强转**（26.x 由 final class 变 abstract class，字符串强转会 `ClassCastException`）。
- **事件桥**：方块 / 爆炸事件补 `world` 字段；兄弟事件串扰修复（`EntitySpawnEvent` 家族共用 HandlerList → 入口按注册类型丢弃）；Folia `playerChat` 改用 `AsyncPlayerChatEvent`；异步事件跳到目标 region / 实体调度器；`player/entity.teleport` 走 `teleportAsync`。
- **方块 PDC**：非 tile entity 显式报错（不再静默写 world PDC / 静默失败）。
- **worker 重载**：清空 `messageCbId`，不再把消息投给已销毁上下文的旧回调。

### 测试套件（两层 + 多版本矩阵）

- **统一入口** `node tests/run.mjs <quickjs|full|full-folia>`：`quickjs` 不启动服务器（QuickJS 桥测试组件 + runtime `mvn test`）；`full` 实机 Paper；`full-folia` 复用同一套件、仅切换适配器。
- **上报走 HTTP**（不再日志哨兵）：插件 `GET /config`、`POST /ready`、`POST /report`、`POST /event`（协同事件 ack），端口写入 `plugins/<插件名>/e2e.json`；服务器日志仅用于诊断与 log 通道标记核验。
- **主进程驱动的逐用例协同**：套件端点 `POST /client-next`——**测试主进程**持有客户端用例顺序与假客户端，插件逐用例请求；客户端用例独立运行、单步失败就地记录、**单例失败不影响其它用例**；插件侧静态套件同样逐个隔离，保证"所有用例都跑到"。
- **版本协议单点**：`tests/lib/protocol.mjs` 从 minecraft-data 推导包名 / 载荷 / 语义 `caps`（`chatKind` / `chatSignature` / `positionField` / `hasPlayerInput` / `emptyItem` …），客户端编码、协同 `skip` 判定、插件（经 `/config`）三处共用；`clientVersion` 可与服务端补丁号不同（如 26.1.2 → 26.1）；空物品形态按该版本序列化器实测派生（1.18–1.21.4 → `{itemCount:0}`；1.21.8 / 26.x → `null`）。新增 `protocol-selftest.mjs`（纯 Node，纳入 `quickjs` 层）做语义事实对照。
- **假客户端协同**（minecraft-protocol）：定向消息、聊天广播、生命值、Tab 补全、自定义窗口开关 / 点击、移动、命令、潜行、丢弃、挖掘、进食、交互——同一行为两侧各断言一次。
- **多版本矩阵** `--mc-versions=<a,b>|matrix`：逐版本独立子进程与报告，服务器目录按版本隔离，`tests/e2e/matrix-report.mjs` 汇总"版本 × 平台 × 结果"与"失败项 × 版本"。
- **平台无关套件核心 + 适配器**：适配器只需 `start({ pluginPackages, onLine, onReady, onExit, options })`；`adapters/{minecraft,paper,folia}.mjs`。测试插件为标准 Yeow 项目（TypeScript）：`e2e-tests` 多模块（`src/suites/*`，`--suite` 过滤）+ 轻量 `minimal`。
- **基座保护与确定性**：串行运行锁、运行时 jar 稳定性等待、报告模型化（结构化节点 + 结束时一次性渲染）；世界**默认固定种子 + 关闭结构生成**（`E2E_RANDOM_SEED=1` 可关闭），实体生成统一按地形择地（`safeStand`），目标实体不受事件列表上限约束。

### 矩阵结果（实测）

> 统一口径：**通过 / 未通过**。

| 版本   | Paper               | Folia               |
| ------ | ------------------- | ------------------- |
| 1.18.2 | 通过 120 / 未通过 0 | —                   |
| 1.19.4 | 通过 117 / 未通过 1 | 通过 115 / 未通过 3 |
| 1.20.4 | 通过 117 / 未通过 1 | 通过 115 / 未通过 3 |
| 1.21.1 | 通过 120 / 未通过 0 | n/a（上游无构建）   |
| 1.21.4 | 通过 120 / 未通过 0 | 通过 118 / 未通过 2 |
| 1.21.8 | 通过 119 / 未通过 1 | 通过 117 / 未通过 3 |
| 26.1.2 | 通过 119 / 未通过 1 | —                   |

- **未通过分两类**：① **平台差异**（Folia：`scoreboard` 不支持创建目标、`player-teleport-event` 不派发）；② **协议限制**（1.19–1.20.4 的 `client-player-command` 因离线无签名会话不可测；1.21.8 / 26.x 的 `client-sneak-event` 为潜行判据差异）如实标注。
- 26.1.2 服务端需 **JDK 25+**，假客户端用 `26.1`（协议同 775）；1.21.1 上游无 Folia 构建。

### 文档

- 统一消息帧签名同步：`AGENTS.md` / `CONTRIBUTING.md` / `README.md` / `tests/README.md` / 消息规范（cn+en）。
- 新增同步调用「全局自锁」警告：同步 API 触发的事件须由同一条 JS 线程处理，否则自锁到 5s 超时；与调用位置无关、Paper / Folia 同等。
- 环境要求 Java 21+ → **Java 17+（必需）**；Folia 指南整篇重写。

---

## 2026-09-19

### 测试套件：平台信息 + 假玩家 e2e

- **平台信息**：`tests/lib/systeminfo.mjs`（`systeminformation`，缺失时回退 `node:os`）在测试开始时打印 CPU 型号/物理核、内存总量与规格（类型/频率）、OS 与 Node 版本
- **假玩家 e2e**：新增 `tests/package.json`（devDeps `minecraft-protocol` / `systeminformation`）；harness 在服务器加载后以**离线模式**连接 1.21.4 假玩家，`tests/e2e/plugins/players/` 订阅 `playerJoin`（camelCase 事件键）、经 `player.get` 取玩家名并回传 `joined`，harness 与假玩家用户名交叉校验；新增 `--clients/--client-prefix/--mc-version`
- harness 修正：服务器进程不再经 shell 启动（避免 kill 后 JVM 残留）、清理历史 runtime jar/remap 以避免同名插件歧义

### 测试插件改用 yeow-api + 构建链；修复 gzip 默认级别

- **测试插件改为标准 Yeow 项目**：`tests/e2e/plugins/e2e-tests/`（TypeScript，`yeow-api` 以相对路径声明在 `dependencies`），由 `create-yeow` 的 `build.js` 构建（`tests/e2e/build-plugin.mjs` 复制模板 `.yeow` 工具链并链接 `yeow-api`）；不再手写 `main.js`
- **修复 `util:gzip.compress` 默认级别**：未指定 `level` 时运行时回退 `-1`（`Deflater.DEFAULT_COMPRESSION`）却被校验拒绝，导致 `Gzip.compressSync()` 总是失败；校验放宽为 `-1..9`（`gzip.compress` 与 `gzip.compressor.create`）
- full e2e：通过 9 / 未通过 0（含假玩家 `playerJoin`/`player.get`）

- harness：默认不再流式打印服务器输出（失败/超时时打印尾部；`--server-log` 实时、`--outfile` 落盘）；运行时 jar 自动优先取本地最新构建（`yeow-runtime/jvm/paper/target`），避免误用模板中的旧 jar 导致断言失败

- **e2e 场景扩展**：`e2e-tests` 增加 `server`/`material`/`util`（异步）`/`fs`（目录操作）`/registerCommand` + `dispatchCommandSync`/`player.sendMessage`，新增客户端侧 `systemChat` 校验；断言成功附带 `info`
- **修复 full 结束延迟**：成功路径未显式退出，Node 等待假玩家 socket 等句柄，导致 `✓ paper e2e` 迟到约 30s；改为显式 `process.exit(0)`

## 2026-09-18

### 测试套件重写（两层：简易 / 全量）

- **统一入口**：新增顶层 `tests/` 与 `node tests/run.mjs <simple|full>`。`simple` 不启动服务器（QuickJS 桥测试组件 + `mvn -q test`）；`full` 启动真实 Paper，加载测试插件并校验断言。完整用法见 `tests/README.md`
- **QuickJS 桥测试组件**（`tests/quickjs/`）：零依赖 Runner，编译并以构建出的 wrapper 驱动用例，支持 `--filter`/`--json`/退出码；覆盖上下文生命周期、值映射、上行/下行、`bindGlobal`/`callHandle`、`drainJobs`/Promise、异常、线程亲和、不可捕获中断，以及保留的二进制编解码原语；另有 JS 语料层（`test()`/`testAsync()`/`assert`）
- **Paper 全量测试**（`tests/e2e/`）：harness 负责定位/缓存 Paper、部署运行时与测试插件、启动服务器、收集插件在 LOAD 阶段输出的 `[YEOW-E2E] {json}` 哨兵并汇总退出码；测试插件为纯 JS（无构建步骤），放入 `tests/e2e/plugins/<name>/` 即自动纳入。首批场景覆盖 `env`、`task`（同步/批量）、`debug.payload` 往返、`util`（UTF-8/gzip）、`fs`（plugin 级读写/删除）与默认权限拒绝；并含**通信层性能基准**（`tests/e2e/plugins/bench/`，基于 `debug.payload` 的固定小规模同步往返，回传 mean/p50/p99/max）
- 文档同步：`README.md` / `CONTRIBUTING.md` / `AGENTS.md` 增加测试说明
- **迭代同步要求**：实现变更须在同一次改动中同步更新对应测试组件（组件↔测试对应关系见 `AGENTS.md`）；提交前至少 `simple`，涉及协议/运行时行为再 `full`

### quickjs-wrapper 构建与许可

- **polyfill JS 资源化 + Node 代码生成**：`native/polyfill/js/*.js` 存放 JS 引导（如 `text_codec.js`），`scripts/gen-polyfill.mjs` 在构建前生成 `native/polyfill/js.generated.h`（C 字符串字面量）；`text_codec.c` 不再手工内联 JS
- **构建入口 `build.mjs`**：代码生成与构建编排归 `build.mjs`，由其调用 `zig build`（参数透传）；CI 与文档同步为 `node build.mjs jar`
- **许可改为 MIT**：`quickjs-wrapper` 由 Apache-2.0 改为 MIT（不再继承原 `com.whl` 实现的遗产）；仓库 `LICENSE` 与根 `README`、`quickjs-wrapper/README` 同步

### yeow-runtime 0.6.2（env.timestamp）

- `getEnv()` 的时间戳字段由 `now`（epoch 微秒）改为 **`timestamp`（epoch 毫秒，微秒精度）**；`EnvInfo` 类型与文档（`specifications/message`、`specifications/runtime`、`api/env`、`advanced/channels`、`api/README`、sitemap）同步
- 版本 0.6.1 → 0.6.2（runtime core/paper/folia、yeow-template、create-yeow、yeow-api、`wiki.yexin:yeow-quickjs`）；**暂不发布**（模板资产 jar 与安装文档待发布时同步）

## 2026-09-13

### yeow-runtime 0.6.1（强制终止鲁棒性）

- **强制终止鲁棒性**：`QuickJSContext` 恢复**线程亲和守卫**（除 `interrupt()` 外跨线程调用一律抛错，避免跨线程 `JS_FreeContext`/`JS_Call` 的 use-after-free / JVM 崩溃）；强杀路径区分「卡在 JS/原生长运算」与「阻塞在 Java 调用」；原生中断（**不可捕获**，JS `catch`/`finally` 吞不掉）无法终止时打印 `severe` 警告并**遗弃 + 隔离**该引擎——不再投递消息/事件（`postMessage`/`ping` 丢弃）、其 `$send` **立即触发不可捕获中止**（把 JS→Java 上行边界当作安全点：`catch`/`finally` 拦不住、无副作用）、需要重载则重建全新实体；**遗弃是临时的**：卡住的调用一旦返回或到达中断检查点，该线程即走正常路径自行销毁上下文并回收（仅**永不返回**的原生运算才永久泄漏）；其作为**平台通用行为**写入[运行时环境标准](yeow-doc-website/docs/cn/specifications/runtime/index.md)（新增「卸载与强制终止」节：两条强制要求——**顺序与受控终止**、**优先优雅卸载**——另附**示例流程**，插件与 Worker 同适用）；`runtime-warning` 的 `plugin.hung` 与 `advanced/lifecycle` 链接引用该节
- **版本 0.6.0 → 0.6.1**（runtime core/paper/folia、yeow-template、create-yeow、`wiki.yexin:yeow-quickjs`）；模板内置 jar 同步为 `yeow-runtime-0.6.1.jar` / `yeow-runtime-folia-0.6.1.jar` / `yeow-template-0.6.1.jar`
- 验证：桥 SmokeTest ALL PASS；`mvn test`（core 95 / paper 16 / folia 23）通过

## 2026-09-12

### quickjs-wrapper 重写（C + Zig）+ 统一权限门控 + 原生服务协议 v2 / 强制声明 + service OOP + 0.6.0

- **quickjs-wrapper 重写**：由 fork 自外部代码的 C++ 通用包装器改为 Yeow 专用 JNI 桥——原生层用 C 重写（`native/src/{bridge,context,convert}.c`），构建统一为 **Zig 0.16**（`build.zig`），单工具链交叉编译 linux/macos/windows × x86_64/arm64 六平台；移除 CMake / Gradle / MinGW 与 ESModule、字节码、二进制解析、内存诊断等未被 Yeow 使用的部分
- **Java API 精简**：包名 `com.whl.quickjs.wrapper` → **`wiki.yexin.quickjs`**；只保留 create/destroy、evaluate（带返回值）、setGlobalFunction（JS → Java 上行）、callGlobal / hasGlobalFunction（Java → JS 下行）、bindGlobal / callHandle（绑定句柄复用）、drainJobs（微任务泵）、interrupt；JNI 字符串改为标准 UTF-8（非 BMP 安全）；Java 层不再持有 JS 对象句柄
- **Maven 组重命名**：新构件 `wiki.yexin:yeow-quickjs:0.6.0`（替代 `com.whl.quickjs:quickjs-java-wrapper`）
- **版本 0.5.3 → 0.6.0**（runtime core/paper/folia、yeow-template、create-yeow）；模板内置 jar 同步为 `yeow-runtime-0.6.0.jar` / `yeow-runtime-folia-0.6.0.jar` / `yeow-template-0.6.0.jar`
- **原生 polyfill**：新增 `quickjs-wrapper/native/polyfill/`（C），随上下文创建注入原生全局 API 且不改动 QuickJS 源码；能力为 `performance.now()`（单调高精度毫秒，**零点为上下文创建时刻**）/ `performance.timeOrigin` 与原生 UTF-8 版 `TextEncoder` / `TextDecoder`（替换 polyfill.js 的"阈值 + util 通道"实现）；[环境能力](yeow-doc-website/docs/cn/environment.md)与[运行时环境标准](yeow-doc-website/docs/cn/specifications/runtime/index.md)同步
- **yeow-api 0.5.0 → 0.6.0**：`global.d.ts` 新增 `performance` 全局声明（`now()` / `timeOrigin`）；`createWorker` 新增权限覆盖与 `destroy()`；模板依赖范围同步为 `^0.6.0`（0.x caret 锁次版本）
- **JS↔Java 链路清理**（仅 JSON 路径，线程调度不变）：`$hm` 改为绑定句柄（`bindGlobal` / `callHandle`）免去每消息全局查找；微任务泵合并为单次 JNI `drainJobs()`；异步 `fs`/`assets`/`util`/`http`/`debug` 回调改用 `cbMessageRaw` 直接拼装结果 JSON（去掉「解析 → 再序列化」）；批量同步任务结果直接拼接数组（去掉逐个解析再整体序列化）；Java→JS 字符串对 ASCII/BMP 走 `NewStringUTF` 快路径；`MsgQueue` 移除未使用的信号量/唤醒钩子
- **原生服务强制声明**：`yeow.config.json` 必须声明 `native`——构建时（`build.js` / `yeow-assets.mjs`）申请了 `service:registerNative` 权限但清单为空、或声明的文件缺失 → **构建失败**；加载时解析 `yeow.json` 的 `native` 存为插件元数据（`NativeManifest`：serviceId + 打包路径 → SHA-256），申请原生权限但清单为空 → **拒绝加载**；`registerNativeService` 时 serviceId 未声明 / 二进制路径未声明 / 目录模式 / SHA-256 不符 → **拒绝并抛错**（声明 ≠ 可信，`native-service-allow-untrusted` 开关保留不变）
- **统一权限门控**（`PermissionGate`）：主插件与虚拟插件共用同一门控——节点 `channel:op`，模式 `*` / `channel:*` / `channel:x.*` / 精确；`task:*` 默认拥有，其余按默认策略；修复杂 `service:registerNative` 前缀误伤 `service:registerNativeTerminate`；主插件 task/timer/fs/assets/util/http/service/log/env 全部过门控（`worker`/`debug`/`lifecycle` 为运行时内部通道，豁免）
- **Worker 权限覆盖 + 彻底销毁**：`createWorker({ permissions: { allow?, deny? } })`——默认继承主插件权限，`allow` 为白名单、`deny` 优先级最高，`allow` 不能提权（主插件未声明的权限 allow 无效；`deny:['*']` 只允许标准 ES 代码）；新增 `worker.destroy()`（worker 通道 `destroy`）——卸载并移除注册、句柄作废（load/post/reload reject），同名可重建
- **原生服务协议 v2（破坏性）**：TCP 传输由 JSON line 改为**帧协议**（`[u32 headerLen][header JSON][u32 chunkLen][chunk]... [u32 0]`）——header 承载元数据，body 承载 raw 字节，支持原始二进制（去 base64）、大载荷与流式；`service.request` 改为返回 fetch 风格 `Response`（`json()` / `text()` / `bytes()` / `arrayBuffer()` / `base64()`，`body` 预留给未来可读流），请求体传 `Uint8Array` 即按原始二进制发送；事件仍为 JSON、分发语义不变。同步修复：出站帧加每连接写锁（消除并发交错损坏）、`shutdown` 改为完整帧（原缺换行）、header/body 大小上限校验
- **service API 改 OOP（破坏性）**：`yeow-api` service 模块由函数式改为对象式——`registerService` / `registerNativeService` 返回 `PluginService` / `NativeService` 句柄（失败抛错），新增 `getService(id)`（不存在抛错）与 `hasService(id)`（文档警告：检查与注册非原子，必须 `try-catch` 注册后降级）；`Service` 基类提供 `request` / `subscribe` / `unregister`，`PluginService` 额外 `token` / `publish`，`NativeService` 额外 `ready` / `onTerminate`；`ServiceReply` 供服务方携带响应头；移除函数式 `serviceRequest` / `serviceSubscribe` / `servicePublish`。运行时 `service` 通道新增 `info`（`{exists,kind}`）与 `unregister`（插件需属主 token / 原生需属主）；`request` / `response` 支持 app 级 `headers`（`contentType` 为 `content-type` 别名），`request` 支持超时（`service-request-timeout-ms`，默认 30s，`options.timeout` 可覆盖）——未找到 / 超时 / 内部错误 / 服务终止均 reject
- **移除实验性集成能力**：删除「插件适配器规范」（多语言 / 社区适配器）与「Java 插件集成」（其他 Java 插件 `requestService` / `subscribeService`）——同步清理相关代码（`RuntimeCore.registerPluginEntity(PluginEntity)` 便捷重载、`ServiceManager.requestJava` / `subscribeJava` 及 Java 回调字段）与文档 / 站点导航；未来可能并入主线
- **`/yeow load` 增强**：`/yeow load <path>` 路径找不到时依次回退 `plugins/Yeow/<path>` 与 `plugins/Yeow/<name>-<version>.yeow.zip`（按名加载，忽略大小写、精确匹配优先、多版本取最新）；解析逻辑放 `RuntimeCore.resolveLoadTarget`（平台无关，含单测）
- **插件包缓存阈值**：新增运行时配置 `assets.cache-max-bytes`（默认 30 MiB）——包大小超过阈值时不再缓存到内存，回退 `ZipFile` 直读（避免大包常驻）；`<= 0` 表示不限制
- **CI 重写**：quickjs-wrapper 的 GitHub Actions 改为 Zig 构建（`zig build jar`）+ 冒烟测试；标签（`v*`）触发自动发布（GitHub Release 附带 `yeow-quickjs.jar`）
- 文档：README / CONTRIBUTING / quickjs-wrapper README 同步；双语文档（worker API 与通道规范、permissions、native-service、service（OOP 句柄 + 三种使用场景）、changelog、sitemap）同步
- 验证：`zig build jar`（六平台）；SmokeTest 21 项通过；`mvn test`（core 82 / paper 16 / folia 23）通过；`tsc --noEmit`（yeow-api）通过；模板 jar 含 `wiki/yexin/quickjs` 类与六平台原生库

## 2026-09-06

### yeow-runtime 0.5.3（资源内存缓存 + __plugin 修复 + 原生开关 + 配置平滑升级）

- **资源读取性能**：新增 `core/PluginPackage.java`——插件加载时（`RuntimeCore.registerPlugin`）把 `.zip/.jar` 的 zip 部分一次性读入内存并预解析中央目录（仅 STORED/DEFLATED，本地头定位数据，线程安全），`assets` 通道（read/extract/extractDir）与原生二进制解压全部走内存，零重复 open/解析；`config.yml` 新增 `assets.cache-enabled`（默认 `true`，可选关闭回退 `ZipFile` 直读）；dev 模式仍走 `devAssetsDir` 文件；附带修复原生目录模式前缀匹配缺尾斜杠误含同名前缀目录
- **修复 `__plugin.version/author` 为空**：`registerPlugin` 解析了 `yeow.json` 的 version/author 却从未传入 `PluginThread`（`inject()` 写死空串）——构造新增 version/author/内存包参数并注入（含 JS 转义），`rebuildPluginEntity` 透传，Worker 经主插件继承版本/作者；`global.d.ts` 声明早已存在，行为与文档（spec README / environment）对齐
- **移除原生服务动态审批**：删除 `ApprovalStore`（`approve.json` + `/yeow approve <code>` 一次性码 + `pendingLoads`），改为运行时配置 `native-service-allow-untrusted`（默认 `true`）：允许时申请 `service:registerNative` 权限的插件正常加载并打印醒目不可信警告（含 SHA-256 是否固定）；`false` 时拒绝加载并指引改配置；`yeow.config.json` 的 `native` 声明与注册时 SHA-256 校验不变；在线安全性校验（比对官方维护的安全清单）能力已在规划中，届时命中清单的二进制免警告加载
- **配置平滑升级**：`YeowConfig` 加载时若发现已有配置缺失字段，自动与默认配置合并后写回（用户值保留，无缺失则不动文件）——新版本新增配置项无需手动补写
- **yeow-template 0.5.2 → 0.5.3**：依赖 runtime 0.5.3；`create-yeow 0.5.2 → 0.5.3`
- **模板**：内置三个 jar 同步至 0.5.3；`build.js` / `dev-server.js` 引用更新；`README`/`CONTRIBUTING`/`AGENTS`/`getting-started`/`folia` 同步
- **文档**：`permissions`/`api/service`/`package-service`/`native-service` 规范/`operations`（含配置样例）/`fs` 规范/`api/assets`（内存缓存说明）/`getting-started`/`advanced`/`overview`/`sitemap` 等双语同步；`docs/cn|en/changelog.md` 新增 0.5.3 条目
- 验证：`mvn -pl core test` 66项通过（含新增 `PluginPackageTest` 5项真实 JAR 逐字节对照 + `YeowConfigTest` 写回行为）；`mvn clean install`（core+paper+folia）与 template 通过

## 2026-08-26

### 文档：setMotd 持久化行为说明

- **`server.setMotd` 会写入 `server.properties` 的 `motd` 字段**（重启后仍生效，并覆盖服主手工配置）——api/server.md（cn/en）MOTD 节新增 WARNING 说明；需要动态 MOTD 且不落盘时改用 `serverPing` 事件回写（按次生效、不持久化）
- 同步：specifications/task/server.md（任务表注）、specifications/event/server-events.md（motd 回写条目标注「不落盘」并交叉引用）、api/event.md（cn/en 回写字段 TIP）、sitemap ×2 + 模板 sitemap（Server 行摘要）

### yeow-runtime 0.5.2（挂起自恢复 + 编码修复）

- **yeow-runtime 0.5.1 → 0.5.2**（Maven core/paper/folia）：新增挂起自恢复——`suspend-warn 30s` 仅告警，`auto-reload-hung 120s` 自动重载（默认启用，`auto-reload-enabled: true`，冷却 `300s`/`max-retries 3`，Worker/dev 模式跳过，二次校验防误触）+ `ProfileConfig:16`/`YeowConfig:101`/`RecoveryManager:31` / `Profiler:54` / `RuntimeCore:141` / `PluginHungDetector:51`；防 `pending` 去重与 `5s waitForExit` 强杀重建复用，已有 `generation` 隔离
- **yeow-template 0.5.1 → 0.5.2**：依赖 runtime 0.5.2；`yeow-template-0.5.2.jar`
- **修复**：`Paper/BudgetScaler.java:5` 注释 `GBK→UTF-8` 编码损坏（`鈥?` → `—`）
- **模板**：`create-yeow` 内置三个 jar 同步至 0.5.2；`build.js:117` / `dev-server.js:37` 引用更新；`README:59`/`CONTRIBUTING:83`/`AGENTS:8`/`getting-started:49`/`folia:175` 同步
- **文档**：`yeow-doc-website/docs/cn|en/changelog.md` 新增 0.5.2 条目
- 验证：`mvn -pl core test` 54项通过；`mvn -pl paper -am compile` 通过

## 2026-08-21

### yeow-runtime 0.5.1（Adventure 兼容修复 + 版本升版）

- **yeow-runtime 0.5.0 → 0.5.1**（Maven core/paper/folia）：运行时版本随 `plugin.yml` 提升——`yeow-runtime-0.5.1.jar` / `yeow-runtime-folia-0.5.1.jar`
- **yeow-template 0.5.0 → 0.5.1**：依赖 runtime 0.5.1；`yeow-template-0.5.1.jar`
- 模板：`create-yeow` 内置三个 jar 同步至 0.5.1；build.js / dev-server.js 引用更新
- 修复：EventBridge `TranslatableComponent.args()` 在 Paper 26.2 上 `NoSuchMethodError`（Adventure 4.20+ args 存储重构兼容）
- 文档：AGENTS.md / CONTRIBUTING.md / README.md / getting-started.md / folia.md 中 jar 版本号同步
- 文档站 changelog（cn + en）同步更新

## 2026-08-20

### 版本 0.5.0（破坏性重构后首次大版本）

- **yeow-api 0.4.4 → 0.5.0** / **create-yeow 0.4.4 → 0.5.0**：BossBar / Scoreboard OOP 重构 + 消除「必须传 uuid」摩擦（见上方 API 重构小节）——破坏性，不再向后兼容
- **yeow-runtime 0.2.0 → 0.5.0**（Maven core/paper/folia）：运行时版本随 `plugin.yml` 提升——`yeow-runtime-0.5.0.jar` / `yeow-runtime-folia-0.5.0.jar`
- **yeow-template 0.1.0 → 0.5.0**（依赖 runtime 0.5.0）：`yeow-template-0.5.0.jar`
- 模板：`create-yeow` 内置两个 jar 同步至 0.5.0；模板依赖 `yeow-api ^0.4.0` → `^0.5.0`（0.x caret 锁次版本，必同步）；build.js / dev-server.js 引用更新
- 关联包适配：`yeow-server` / `yeow-command` / `yeow-fflate` peer `yeow-api` 上调至 `^0.5.0`（自身版本不升）
- 文档：README / overview / getting-started / folia / env / specs 中 jar 名与运行时版本示例同步；AGENTS.md / CONTRIBUTING.md 构建与复制路径更新
- 验证：`tsc --noEmit`（yeow-api）；`mvn install`（core+paper+folia）与 yeow-template 编译通过；jar 已同步模板

### API 重构：BossBar / Scoreboard 改 OOP + 消除「必须传 uuid」摩擦

- **BossBar → 对象式**：`BossBar.create(title, options?)` 返回 `BossBar` 对象（内部承载句柄），方法直接调用（`setTitle`/`setProgress`/`setColor`/`setStyle`/`setVisible` + 属性糖 `bar.progress = 0.5`、`addPlayer(player)`、`removeAllPlayers`、`addFlag`/`removeFlag`、`destroy`，均含 Sync 变体）；事件比对用 `bar.toString()`。**移除 12 个函数式导出**（`createBossBar`/`setBossBar*`/`addBossBar*` 等）
- **Scoreboard → 对象式**：`Scoreboard.main()` / `Scoreboard.create(id)`，`Objective` / `Team` 句柄（`board.createObjective`/`getObjectives`/`createTeam`/`getTeam`/`getTeams`/`attach`；`obj.setDisplay`/`setScore`/`getScore`/`resetScore`/`delete`；`team.setPrefix`/`setSuffix`/`setColor`/`setFriendlyFire`/`setOption`/`add`/`remove`/`getEntries`/`delete`）。**移除 20 个函数式导出**（`createScoreboard`…`setPlayerBoard`）；board 参数不再反复穿透（对象自带上下文）；`setPlayerBoard(uuid, board)` → `board.attach(player)`；`createTeam` 创建后回查返回 Team 句柄
- **消除「必须传 uuid」摩擦**：新增统一目标类型 `PlayerTarget` / `LivingTarget` / `EntityTarget`（对象或字符串；`resolveUuid` 解析）——玩家/实体目标参数一律接受对象；同时**上移为实例方法并移除顶层 uuid 函数**：
  - 药水：`LivingEntity.addPotionEffect` / `removePotionEffect` / `clearPotionEffects` / `getActivePotionEffects`（+Sync）——**Player 经继承自动获得**；新增 `LivingEntity.get(uuid)`
  - 进度：`Player.grantAdvancement` / `revokeAdvancement` / `getAdvancementProgress` / `awardCriteria` / `revokeCriteria`（+Sync）
  - 音效：`Player.stopSound` / `stopAllSounds`（+Sync，与 `playSound` 对称）
  - `Inventory.open` / `closePlayer`、`BossBar.addPlayer` / `removePlayer`、`Scoreboard.attach` 接受 `Player | string`
- **协议不变**：任务节点 / 线缆字段 / Java 侧零改动——纯 yeow-api 封装层重构
- 破坏性：移除顶层函数式导出（BossBar 12 / Scoreboard 20 / potion 4 / advancement 5 / sound 2）——不兼容上一版本
- 文档同步：api/bossbar、api/scoreboard、api/potion、api/advancement、api/player（进度/音效节）、api/entity、api/inventory、advanced/folia
- 验证：`tsc --noEmit`（yeow-api）通过

### 值域附录结构调整：方块状态直接维护 + 新增参考实现部分

- **方块状态 `state` 格式归入第二节**（键小写、值保留类型数字/布尔/字符串、入宽出严），**键名整体移至版本变迁节**（很多键只适用特殊方块/物品，不承诺稳定）——但明确**常用键名（如 `axis`、`facing`、`waterlogged`、`level`）及对应值规范必须稳定**，键名参考清单见第四节
- **`playerInteract.action` / `playerResourcePackStatus.status` 纳入直接维护**（R5 大写枚举）：此前无规范条目
- **新增「三、参考实现（非规范、不强制）」部分**：`entityDamage.cause`（DamageCause）/ `playerTeleport.cause`（TeleportCause）/ `entityRegainHealth.reason`（RegainReason）——**不强制实现、不保证值稳定**，仅列常见参考值；原第二节中 DamageCause 移出直接维护清单
- 值域总表、sitemap ×2、specifications/README 摘要同步（DamageCause 移出"直接维护"表述）
- 纯文档变更，无代码/产物改动

### 方块状态 state 保留类型（数字/布尔）

- **`world.getBlock` 的 `state` 值保留类型**（破坏性：此前全部为字符串）：`true`/`false` → 布尔、纯数字字面量 → 数字、其余 → 字符串——两侧（Paper `WorldTasks` + Folia `FoliaTasks` getBlock）经 `stateValue` 推断类型输出（`waterlogged: false`、`level: 8`）
- **`setBlock` / `sendBlockChange` 入参保留类型**：`state` 值传数字/布尔/字符串均可，按字面量原样写入 `type[键=值,...]`（`getAsString()` 天然序列化布尔/数字字面量）
- **API 类型**：`yeow-api` `BlockState` 值类型 `string` → `string | number | boolean`（`Block.of` / `world.getBlock` / `matches` / `withState` 贯通）
- 文档：values.md（方块状态条目：保留类型、入宽出严）、specifications/task/world.md、specifications/task/player.md、api/block.md
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步

### 方块状态：新增常用键值规范表

- 在版本变迁节「方块状态（`state` 键名）」补**常用键值规范表**（正规、保证稳定）：布尔键（`waterlogged`/`lit`/`powered`/`open`/`snowy`/`hanging`/`enabled`/`attached`/`natural`）、`axis`（x/y/z）、`facing`（六向/四向）、`half`（top/bottom）、`face`（floor/wall/ceiling）、`type`（随方块）、整数键（`level`/`age`/`rotation` 及上限说明）、连接键（`north`/`south`/`east`/`west`/`up`/`down` 布尔/墙三态）
- 其余特殊方块专有键（`vault_state`/`trial_spawner_state` 等）仍按版本变迁、以 Wiki 为准
- 纯文档变更，无代码/产物改动

### 新增 Material.getMaxDurability

- **`Material.getMaxDurability(type)` / `getMaxDurabilitySync`**：查询材料最大耐久（工具/盔甲等的耐久上限；非耐用品返回 `0`；未知类型返回错误）；任务 `material.getMaxDurability`，Paper `MaterialTasks` + Folia `FoliaTasks` 两侧实现
- 文档：api/material.md、specifications/task/world.md；统计联动：server 模块 12→13、合计 224→225

### 文档整理：API 索引 / 统计核对 / 去日期 / 值域引用 / http-server 删例

- **API 索引重写**（api/README.md）并重订 ⭐ 常用标记：移除 `Service` / `Worker` / `Assets` / `Log` / `Text`，补入 `Block` / `Material` / `Inventory` / `PDC`；`Service` 标注「较进阶，多数插件用不到」
- **任务数量统计核对**：`world` 模块 48→49（遗漏 `world.isChunkGenerated`）；总量随 `getMaxDurability` 更新为 225；**事件统计核对无问题**（player 21 / entity 6+2 / block 6 / inventory 3 / server 3，含 permissionCheck 共 42）
- **删除 API 文档 7 处日期标注**（如「Tab 列表（2026-08-13）」、「基础操作（2026-08-13）」等）
- **API 文档 11 处补充值域引用**：material/potion/particle/item/entity/world/player/scoreboard/bossbar/inventory/event 在取值域位置引用 [值域附录](specifications/values.md) 对应章节
- **移除 api/http-server.md**「典型场景：从 `assets` 读取资源包等二进制文件并暴露下载 URL。」及下方示例（完整闭环小节同步去除「见上例」引用）
- 验证：`tsc --noEmit`（yeow-api）通过；`mvn package`（含测试）通过

### 开发模式热重载：允许重新加载权限

- **修改 `permissions` 后开发热重载即生效**（此前只重载代码、不更新权限）：构建脚本（build.js）把 `computedPermissions` 回写至 `yeow.config.json`；dev-server 随 `hot-reload` 消息带上权限，运行时 `RuntimeCore.handleHotReload` 在重载代码前用新权限集刷新插件（`PluginThread.updatePermissions`——权限集由 final 不可变改为 volatile 可替换）——强杀重建路径同样继承新权限
- 生产行为不变：仍需 `/yeow reload` 或重启服务器
- 文档：permissions.md（热重载说明更新）
- 产物：模板内置 `yeow-runtime-0.5.0.jar` 已重新构建并同步

## 2026-08-19

### fetch arrayBuffer + init.js 拆分为 polyfill.js（TextEncoder/TextDecoder）

- **新增 `response.arrayBuffer()`**（标准 `ArrayBuffer`）；`bytes` / `base64()` / `text()` / `json()` 不变
- **init.js 拆分为 `polyfill.js` + `init.js`**（Java 端顺序拼接、先执行 polyfill）：`polyfill.js` 承载纯 JS 全局——`TextEncoder` / `TextDecoder`（utf-8）与 `fetch`
- **TextEncoder/TextDecoder utf-8**：≤100 字节且 ≤50 字符载荷纯 JS 直转（零往返）；超阈值（字节 >100 或字符 >50）经 `util` 通道 `encode.utf8` / `decode.utf8`——非法序列替换 `U+FFFD`；其他编码抛 `RangeError`
- **fetch 复用 TextDecoder**：`text()` / `json()` 经 `TextDecoder` 解码（不再无条件走 util）
- 规范：`specifications/runtime/index.md` 新增 `TextEncoder` / `TextDecoder` 要求（实现要求存在、utf-8；内部实现不作要求）；fetch Response 增 `bytes()`（保留）+ `arrayBuffer()`（新增）
- 文档：api/http.md（fetch 节）、新增**环境能力**文档（`environment.md`：全局能力 / 线程与异步 / 与浏览器、Node 差异 / 性能建议，侧边栏 + sitemap ×2 登记）
- 验证：init.js/polyfill.js 冒烟测试（encode/decode 阈值、bytes/arrayBuffer）通过；`mvn package` 通过

### util：stringToBytes/bytesToString 命名约定 + TextEncoder/TextDecoder

- **命名约定改为“默认异步，同步加 `Sync` 后缀”**（破坏性）：`stringToBytes(text)` / `bytesToString(bytes)` 现在为**异步**（原 `*Async` 合并为其默认）；`stringToBytesSync` / `bytesToStringSync` 为同步（原无后缀版本）。`core.ts` 导出同步更新
- 调用方：`fs.ts` 同步解码/编码改用 `*Sync`；`yeow-fflate` 后端同步 UTF-8 直接改用运行时全局 `TextEncoder`/`TextDecoder`
- **`TextEncoder` / `TextDecoder` 全局类型加入 yeow-api `global.d.ts`**（含 `YeowResponse.bytes()` / `arrayBuffer()` 补全）
- 文档：api/util.md（节名 + 关系说明：**同步编解码优先 TextEncoder/TextDecoder，性能最好**；大规模非阻塞用异步 `stringToBytes`/`bytesToString`）
- 验证：`tsc --noEmit`（yeow-api + yeow-fflate）通过

### 游戏规则值域：出参驼峰 + 入参真正宽松（修复文档/实现不一致）

- **`world.getGameRules` 出参严格转驼峰**（R3 值域规范）：Bukkit `getGameRules()` 原生返回 `UPPER_SNAKE`（`DO_DAYLIGHT_CYCLE`/`KEEP_INVENTORY`）——此前执行器直接透传，与规范「出参 R3 驼峰、大小写不敏感」矛盾；现两侧（Paper `WorldTasks` + Folia `FoliaTasks`）经 `UPPER_SNAKE → camelCase` 转换输出（`doDaylightCycle`/`keepInventory`）
- **入参真正宽松（修复驼峰解析失败）**：此前 `getGameRule`/`setGameRule` 用 `rule.toUpperCase()` 匹配 Bukkit 字段（`KEEP_INVENTORY`）——驼峰 `keepInventory` 会变成 `KEEPINVENTORY`（缺下划线）→ 查不到返回 null，**规范声明的驼峰入参实际解析不了**。现改为「去下划线 + 小写」归一化映射，`keepInventory` / `KEEP_INVENTORY` / `Do_Daylight_Cycle` 均正确解析（两侧一致）
- 文档修正：api/world.md（原先错误标注「规则名使用大写下划线格式如 DO_DAYLIGHT_CYCLE」→ 改为 R3 驼峰、入宽出严）
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步

## 2026-08-18

### 新增 world.isChunkGenerated

- **`World#isChunkGenerated(x, z)`**：查询区块是否已生成（未加载/未生成返回 `false`）；任务 `world.isChunkGenerated`，两侧（Paper `WorldTasks` + Folia `FoliaTasks`，含 Folia 区块坐标路由）均有实现；API 层含 `isChunkGeneratedSync`
- 文档：specifications/task/world.md、api/world.md
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步

### 移除 Player#setBorder（玩家侧客户端边界）

- **移除 `Player.prototype.setBorder` / `setBorderSync`** 及任务 `player.setBorder`（Paper `PlayerTasks` + Folia `FoliaTasks`）——客户端个性化边界不再提供（破坏性：此前可用）
- 保留**服务端**世界边界 `world.setBorder*`（`setBorderCenter`/`Size`/`Damage`/`Warning`/`Moving`，对全体玩家生效）
- 文档同步：api/player.md、specifications/task/player.md、api/world.md、specifications/task/world.md（交叉引用更新为"已移除"）
- 验证：`tsc --noEmit`（yeow-api）通过；`mvn package` 通过

### assets 通道：移除权限拦截 + dest 强制限定插件目录

- **assets 通道不再做权限拦截**：移除 `assets:extract` / `assets:extractDir` 权限节点（`DEFAULT_DENIED_NODES` 一并移除，Worker 委托同样跳过 assets 权限检查）——只读打包资源、或解压到本插件数据目录，无需声明权限
- **解压目标强制限定在插件数据目录 `plugins/<插件名>/` 内**：新增 `assetsTarget` 解析（`resolvePath` 越界检查 + 运行时目录保护），所有 `extract` / `extractDir` 目标统一走它，越界返回错误
- **`extract` 必须指定 `dest`**（缺省返回 `extract requires dest`）；`extractDir` 的 `dest` 仍可选（默认 `assets/<path>`）——`dest` 均基于插件数据目录计算
- API 层（`assets.ts`）：`extract(path, dest)` / `extractSync(path, dest)` 的 `dest` 改为必填
- 文档同步：api/assets.md、specifications/message/assets.md、permissions.md、specifications/README.md（权限模型）、runtime/index.md（敏感节点表）、package-author.md、distribution.md、README.md
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步

## 2026-08-17

### 版本升级（0.4.2 / 0.1.3）

- **yeow-api 0.4.1 → 0.4.2** / **create-yeow 0.4.1 → 0.4.2** / **yeow-server 0.1.2 → 0.1.3**
- 内容：新增 `Player#sendBlockChange`（Block | string，与 `world.setBlock` 同语义）+ 整体通读一致性修复（Folia 事件桥字段补齐、`inventory.removeItem` 返回统一、`fs.delete` 递归删除、assets extract 相对路径、http body null、`newGameMode` 小写等）+ http.request/fetch 响应体 Uint8Array 化与按需解码、body 二进制化（见下方小节）
- 模板依赖：`yeow-api ^0.4.0`（caret 自动覆盖 0.4.2）；yeow-server peer `^0.4.0` 不变
- 运行时：模板内置 `yeow-runtime-0.2.0.jar` 已同步（sendBlockChange、Folia 桥字段、fs.delete 递归、assets extract 相对路径、http body null、newGameMode 小写、http timeout/{err}、请求/响应体二进制、fetch base64）

### 版本升级（0.4.3）

- **yeow-api 0.4.2 → 0.4.3** / **create-yeow 0.4.2 → 0.4.3**（yeow-server 自 0.1.2 起无内容变更，版本保持 0.1.3）
- 内容：http.request/fetch 响应体 Uint8Array 化与按需解码、body 二进制化、`responseEncoding`、`requestSync` 移除、`$_send` 闭包化、`debug:payload` 载荷回显（见下方小节）——0.4.2 已发布版本不含上述内容（其 http.ts 仍为旧实现）
- 模板依赖：`yeow-api ^0.4.0`（caret 自动覆盖 0.4.3）；yeow-server peer `^0.4.0` 不变
- 运行时：模板内置 `yeow-runtime-0.2.0.jar` 已同步（http timeout/{err}、请求/响应体二进制、fetch base64、`$_send` 闭包、debug:payload）

### 版本升级（0.4.4）

- **yeow-api 0.4.3 → 0.4.4** / **create-yeow 0.4.3 → 0.4.4**（yeow-server 自 0.1.2 起无内容变更）
- 内容：`Player extends LivingEntity extends Entity`（实体继承体系，`setVelocity` 等可用）+ 运行时修复（`getItemInMainHand` 的 attributeModifiers NPE、并发事件字段回写失效）+ dev-server 移除代理能力（见下方小节）——0.4.3 已发布版本不含上述内容（其 player.ts 仍为独立类、dev-server 仍含 --proxy）
- 模板依赖：`yeow-api ^0.4.0`（caret 自动覆盖 0.4.4）；yeow-server peer `^0.4.0` 不变
- 运行时：模板内置 `yeow-runtime-0.2.0.jar` 已同步（attributeModifiers NPE 修复、并发事件字段回写、dev-server 去代理）

### http.request 响应体 Uint8Array 化 + fetch 按需解码

- **`request` 响应体默认 `Uint8Array`**（原始字节）：`responseEncoding: 'utf8'` → 字符串、`'base64'` → base64 字符串；也可在收到后自行解码（`bytesToString` / `TextDecoder`）；新增 **`timeout` 选项**（毫秒，连接与读取；缺省运行时默认 5s/10s）——破坏性：旧 `body` 为字符串
- **`body` 请求体与 `fs.writeFile` 同语义**（`request` 与全局 `fetch` 均支持）：`string | Uint8Array`——`Uint8Array` 直接二进制（base64 承载）；字符串按 `encoding` 解释（缺省 UTF-8 文本；`'base64'` 视为 base64 二进制，解码后按字节写出）。响应体形态单独由 **`responseEncoding`** 控制（缺省 `Uint8Array`；`'utf8'` / `'base64'` 字符串）——`encoding` 只管请求体，无双作用。协议 `request` / `requestAsync` 的 `encoding`（请求体）与 `responseType`（响应）字段本就分离，无需改动
- **删除 `requestSync`**（破坏性）：API 层移除，api 文档不再提及；`http:request` 消息节点本体保留（协议同步语义不变，供适配器/内部使用）
- **全局 `fetch`**：响应底层始终以 **base64 缓存**原始字节（`responseType: 'base64'`），`text()` / `json()` 触发 UTF-8 解码（util 通道 `decode.utf8`，非法序列替换 U+FFFD），新增 `base64()` / `bytes()`；`fetch(url, { timeout })` 支持超时
- 协议：`http:request` / `requestAsync` 支持可选 `timeout` 字段；失败统一返回 `{ "err": ... }`（此前为 `{ "error": ... }`——顺带修复 yeow-api 旧异步请求错误被静默当成成功的潜在 bug）
- 文档同步：api/http.md（重写）、specifications/message/http.md（encoding/timeout/错误键）、runtime/index.md（fetch init 与 Response 结构）、advanced/events.md 与 EventSlowDetector 提示语、sitemap ×2（http 摘要 + 消息通道表补 util 页）、文档站侧边栏消息通道区补 Util
- 验证：`tsc --noEmit`（yeow-api）通过；init.js fetch 冒烟测试通过

### $_send 闭包化：外部仅可用 $send

- **`$_send` 从全局对象移除**：init.js 以闭包持有底层桥后立即 `delete globalThis.$_send`（属性不可删除的异常宿主回退为覆盖抛错桩）——插件代码（含依赖包）直接调用 `$_send` 得到 `ReferenceError`，只能使用封装后的 `$send`（自动 JSON 转换）
- 与规范一致：specifications/README 本就规定 `$send` 为插件唯一可依赖入口、`$_send` 属内部实现——本次为运行时实现落地该边界（Java 注入方式不变：仍于 `evaluate(init.js)` 前注入全局属性，由 init.js 接管移除）
- 文档同步：advanced/channels.md（注入表/封装层/示例）、specifications/runtime/index.md（$send 节补充实现边界）、specifications/message/worker.md（worker 通道经 `$send`）
- 验证：init.js 冒烟测试（含 `$_send` 移除断言）通过；`mvn package` 通过

### 新增 debug:payload（载荷回显）

- **`debug` 通道新增 `payload` 节点**：JS 可发送任意 JSON 载荷，插件线程解析后回复原载荷——用于基准测试 / 往返延迟测量；支持同步返回与 `cb` 异步回投两种形态；Worker 线程同样支持（本地处理）
- 文档：specifications/message/debug.md
- 验证：`mvn package`（含测试）通过

### dev-server：移除代理能力

- **删除 `--proxy=<url>` 参数**：dev-server 的 Paper 下载不再支持代理——`download()` 去掉 agent 参数、`ensurePaper` 不再构造 `HttpsProxyAgent`；模板 devDependencies 移除 `https-proxy-agent` 依赖
- 文档同步：cli.md（参数表）、sitemap ×2（CLI 摘要）

### 修复 getItemInMainHand NPE（attributeModifiers 为 null）

- **`serializeItem` 属性修饰序列化判空修复**：`ItemMeta.getAttributeModifiers()` 在物品无属性修饰时可能返回 `null`，此前 `!im.getAttributeModifiers().isEmpty()` 直接调用触发 NPE（`getItemInMainHand` 等）——改为捕获返回值并判空，两侧（Paper `InventoryTasks` + Folia `FoliaTasks`）一并修复
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步

### 修复并发事件模式字段回写失效（deathMessage 等）

- **根因**：Paper `dispatchConcurrent`（并发事件，**默认开启**）此前只聚合回写 `cancelled`/`motd`/`icon`/`maxPlayers`/`numPlayers`，**从不调用 `applyMods`**——`deathMessage`、`joinMessage`、聊天 `message`/`format` 等通用字段回写（`e.deathMessage = {...}` 等）全部静默失效（JS 侧正常收集与 release，Java 侧丢弃，非异步问题）
- **修复**：`dispatchConcurrent` 在聚合循环中对每个插件结果调用 `applyMods`（仅排除上述聚合专用字段），与串行路径 `dispatchSerial` 语义一致；`cancelled` 仍按"任一取消即取消"、serverPing 字段仍按聚合语义处理
- Folia 无此问题（其分发本就直接 `applyMods`）
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步

### Player 继承 LivingEntity / Entity

- **`Player extends LivingEntity extends Entity`**：Player 纳入实体继承体系——`Entity` 通用能力（`velocity`（`setVelocity`）、`fireTicks`、`getBoundingBox`、`getPassengers`、`teleport` 等）与 `LivingEntity` 能力（`health`、`maxHealth`、`damage`、`setTarget` 等）在 Player 上直接可用（此前 Player 为独立类，无 `setVelocity` 等）
- 构造不再重复声明 `uuid`（由 Entity 基类持有）；Player 自有的 `health`/`world`/`location`/`teleport` 等覆盖基类同名成员（玩家侧任务优先），未覆盖的实体/活体成员走实体任务
- 文档：api/player.md（类型关系说明）
- 验证：`tsc --noEmit`（yeow-api）通过

## 2026-08-16

### yeow-fflate 0.3.1：ZipReader（list / stat / 单文件读取）

- **新增 `ZipReader`**：构造时只解析 ZIP 中央目录（含 Zip64），`list()` / `stat(name)` / `has(name)` 提供条目元数据（name、compression、size、originalSize、crc、mtime、attrs），`read(name, options?)` / `readSync` 只解压目标文件；`readRaw` / `readRawSync` 直接返回条目的原始压缩字节（raw deflate / 存储字节，不解压）
- **编码语义与 fs 一致**：单文件读取默认 `Uint8Array`；`'utf8'` / `'base64'` 返回字符串；不存在条目返回 null
- 实现：`src/async.ts` 复用 core 的中央目录解析工具，Base64 输出用纯 JS 编码器（无 btoa/Buffer 依赖）；`verify.mjs` 新增 10 项检查，总计 **47 项 ALL PASS**
- 版本：**yeow-fflate 0.3.0 → 0.3.1**（peer `yeow-api ^0.4.0` 不变）

### 版本升级（0.4.1 / 0.1.2）

- **yeow-api 0.4.0 → 0.4.1** / **create-yeow 0.4.0 → 0.4.1** / **yeow-server 0.1.1 → 0.1.2**
- 内容：yeow-api（事件坐标 Location 化/物品统一/`post` 导出/批量错误对齐/`respond` body+encoding/`isOnlineAsync` 等）+ create-yeow（模板同步）+ yeow-server（mount/mountAssets index.html、响应体与 fs 同语义）
- 模板依赖：`yeow-api ^0.4.0`（caret 自动覆盖 0.4.1）；yeow-server peer `^0.4.0` 不变
- 运行时：模板内置 `yeow-runtime-0.2.0.jar` 已同步（含 fs.list 条目名、respond encoding）

### 新增 player.sendBlockChange（客户端假方块）

- **`Player#sendBlockChange(loc, block)`**：向玩家发送假方块变化（仅客户端视觉，不改变真实世界）；`block` 为 [Block](api/block.md) 对象或字符串，与 `world.setBlock` 同语义（`blockType` 宽松匹配、`state` 键值对构建规范方块数据）；`world` 省略时默认玩家所在世界
- 任务集（Paper `PlayerTasks` + Folia `FoliaTasks`）：`player.sendBlockChange`；API 层含 `sendBlockChangeSync`
- 文档同步：specifications/task/player.md、api/player.md

### 一致性修复（整体通读审查）

- **Folia 事件桥补齐字段**（与 Paper 对齐）：`entityDeath` 补 `entityName`、`inventoryOpen` 补 `title`、`inventoryClick` 补 `hotbarKey`/`clickedItem`/`cursorItem`、`playerDeath.deathMessage` 改 Message 对象（`{key,args,text}`）；`eventData` 字段提取异常不再逸出监听器（告警 + 丢弃本次分发，与 Paper 一致）
- **`inventory.removeItem` 返回统一为未移除数量 `int`**（0 = 全部移除；Folia 此前返回 `true`，规范同步修正）
- **事件 `playerGameModeChange.newGameMode` 统一小写**（`creative` 等，与值域附录 R2 及 `player.getGamemode` 一致；破坏性：此前为大写枚举名）
- **`fs.delete` 实现递归删除**（对齐规范：此前非空目录抛错）
- **`assets.extract` / `extractDir` 返回相对服务器根目录路径**（对齐规范与 api/assets.md：此前返回绝对路径）
- **http `request` / `requestAsync` 显式 `body: null` 不再报错**（按规范默认 null 处理）
- 规范修正：message/index 通道列表补 `worker`；runtime/index 通道总览与每通道 cb 语义表补 `worker` + `util`、定时器回调实参（`r: true`）、`_getCurrentCbStack` 返回调用链节点对象、`__yeowEventHandlers` 归属 yeow-api `event.ts`；event/index 订阅引用指向 task/event-system 规范
- 文档修正：api/README Block 描述移除已删除的 isLiquid 语义、补 Util 页；sitemap ×2 补 Util 行与 util 通道；yeow-fflate 版本行（0.3.0 → 0.3.1）
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步

### http-server respond：body + encoding（移除 bodyBase64）

- **`respond` 响应体与 `fs.writeFile` 同语义**：`body` 支持 `Uint8Array`（直接二进制）或字符串——字符串默认 UTF-8 文本，`encoding: 'base64'` 时视为 base64 编码的二进制数据（解码后按字节原样写出）；**`bodyBase64` 字段移除**
- 协议层（`PluginThread` respond）：`{ body, encoding }`——`'utf8'`（默认）/ `'base64'`；`respond` 返回协议不再有 `bodyBase64`
- API 层（yeow-api `http.ts`）：`RespondOptions.body: string | Uint8Array` + `encoding?: 'utf8' | 'base64'`——`Uint8Array` 自动转 base64 承载，插件无需手动中转
- yeow-server：`mount`/`mountAssets` 响应改 `{ body, encoding: 'base64' }`；二进制示例改 `assetsRead(path)`（Uint8Array）
- 文档同步：specifications/message/http.md（respond 协议）、api/http-server.md（响应选项/二进制节）、yeow-server README、sitemap ×2
- 验证：`tsc --noEmit`（yeow-api + yeow-server）通过

### yeow-server：mount / mountAssets 目录请求尝试 index.html

- **两个静态挂载（`mount` / `mountAssets`，共享同一实现）新增目录索引**：目录请求自动尝试 `index.html`——`/` → `index.html`、`/a/` → `a/index.html`；普通路径 `/a` 先按文件读，失败（不存在/是目录）再试 `a/index.html`；**候选全部失败时 `next()` 继续后续层**
- 挂载根（如 `mount('web/')` 请求 `/`）此前直接跳过，现同样尝试 `index.html`；Content-Type 按**实际命中的文件**推断（`index.html` → `text/html`）
- 文档同步：yeow-server README、api/http-server.md（mount/mountAssets 两节）
- 验证：`tsc --noEmit` 通过

### fs.list 返回条目名（不再泄漏绝对路径）

- `fs.list` / `fs.listSync` 返回**目录条目名**（不含路径前缀，与 Node `fs.readdir` 一致）——此前返回绝对路径（`Path::toString`），泄漏服务器文件系统布局且平台相关（Windows 盘符等）
- 规范同步：specifications/message/fs.md（返回示例与说明）、api/fs.md（补充语义说明）
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步；`mvn test` 通过

## 2026-08-15

### 值域附录结构调整：平台枚举直接维护 + 版本变迁域规则化

- **附录重构为三节**：格式规则（R1-R5 + 方向规则 + 值域总表）→ 直接维护清单 → 版本变迁域（规则+链接）；进度/配方键并入 R1；PDC 键规则由 pdc 任务规范承载
- **平台专有枚举全部直接维护为规范清单**（经 paper-api 1.21.4 javap 逐一核实）：ChatColor 16 色（+6 格式码）、DisplaySlot 19（含 16 个 `SIDEBAR_TEAM_*`）、TeamOption 3 / OptionStatus 4（`FOR_OTHER_TEAMS`/`FOR_OWN_TEAM`）、BarColor 7 / BarStyle 5 / BarFlag 3、ClickType 14、ItemFlag 10、DamageCause 33、InventoryType 31、环境 4、世界类型 4（1.21 无 CUSTOMIZED）
- **修正 scoreboard 规范错误值**：`HIDE_FOR_*` / `PUSH_*` 为旧版/错误命名，1.21 实际枚举为 `ALWAYS` / `NEVER` / `FOR_OTHER_TEAMS` / `FOR_OWN_TEAM`（collisionRule 推挤语义即 `FOR_*`）
- **版本变迁域规则化**（不维护清单、不保证稳定）：方块/物品/实体/生物群系/音效/粒子/附魔/药水/属性/伤害类型/游戏规则/翻译键——R1-R4 规则 + 权威链接 + 运行时动态枚举
- 删除决策过程/迁移记录等非规范内容（迁移历史已入 changelog）

### 值域格式统一（R1-R5 框架）：药水/粒子/属性键化 + 附录补全

- **统一格式规则框架**（值域附录 `specifications/values.md` 重写）：所有取值字段按优先级归入五类规范格式——**R1 注册键**（有原版注册表对应：方块/物品/实体/生物群系/音效/粒子/附魔/药水/属性/伤害类型）、**R2 小写规范串**（游戏模式/难度）、**R3 原版命名**（游戏规则驼峰）、**R4 翻译键**（`Message.key`，以原版 lang 文件为准）、**R5 平台专有枚举**（无原版一一对应：DamageCause/ClickType/InventoryType/计分板/BossBar/ItemFlag/环境/世界类型等，保留大写并显式标注）；**入宽出严**：入参兼容旧格式（大小写不敏感），出参一律规范格式
- **药水效果键化**（Paper + Folia）：`entity.addPotionEffect`/`removePotionEffect`/`meta.potionEffects` 入参接受 minecraft 注册键（`minecraft:speed`）+ 旧枚举名兼容；`entity.getActivePotionEffects` 与 `meta.potionEffects` **出参改为注册键**（原小写枚举名 `speed`）
- **粒子键化**：`world.spawnParticle.particle` 入参接受 minecraft 注册键（`minecraft:flame`）+ 旧枚举名兼容（`Particle implements Keyed`，经 `Registry.PARTICLE_TYPE` 解析）
- **属性入参键化**：`meta.attributeModifiers[].attribute` 入参接受 minecraft 注册键（`minecraft:attack_damage`）+ 旧枚举名兼容——**出入格式不对称消除**（出参本已是键）
- **deathType 补全为注册键**：`playerDeath.deathType` 由裸键（`lava`）改为完整注册键（`minecraft:lava`）；**Folia 事件桥补上缺失的 deathType 字段**（此前与 Paper 不一致）
- **附录补全**：新增 `Message.key`（翻译键，R4，以原版为准 + 资源包扩展说明）、伤害类型（完整键 + 链接）、药水/粒子/属性迁移记录；小集合（游戏模式/难度/环境/世界类型/游戏规则/BossBar/计分板/ItemFlag/伤害原因/点击动作）全部列举，大集合（方块/物品/实体/生物群系/音效/粒子/附魔/药水/属性/伤害类型）规则 + 权威链接
- 文档同步：task 规范（entity 药水参数/inventory-gui meta/world 粒子）、事件规范（player-events deathType）、api 文档（potion/item/particle/entity 示例）
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步；验证：`mvn test`（93 项）通过

### 协议/API 一致性修订（P1-P4）：实体类型键化、枚举小写、物品/坐标统一

**P1 协议层（Paper + Folia 两侧同步）**
- **EntityType 改用 minecraft 注册键**：`entity.getType` 返回 `minecraft:zombie`（原 Bukkit 枚举名 `ZOMBIE`）；`world.spawnEntity` 的 `type` 入参接受 minecraft 键（兼容旧式枚举名回退）——材料/方块/生物群系（minecraft 键）与实体类型的命名空间约定统一；事件载荷 `entityType` / `projectileType`（entityDamage/entityDeath/entitySpawn/entityExplode/projectileLaunch/projectileHit）同步键化
- **枚举大小写统一（小写）**：`player.getGamemode` 返回小写 `creative`（原大写 `CREATIVE`）——与 `world.getDifficulty` 一致；入参大小写不敏感不变
- **移除 `material.isLiquid`**（近似语义，Bukkit 1.13 起无 isLiquid，旧实现为水/熔岩枚举判断）：协议节点（Paper+Folia）+ `Material.isLiquid/isLiquidSync` + `Block.isLiquid/isLiquidSync` 全部移除——液体判断改用 `world.getBlock` 的 `state` 或方块类型比对

**P2 API 层**
- `core.ts` 导出 `post`（此前只导出 `call/callBatch/postBatch`，与 call 不对称）
- 批量错误对齐：`callBatch` 顶层 `{err}` 改为与 `call/post` 一致的带 type/task/Java 堆栈上下文 Error；**单任务失败仍为数组内 `{err}` 元素**（批量保留部分结果，契约显式化，文档已注明）
- Sync 补齐：`world.setBorderDamageSync` / `setBorderWarningSync` / `setBorderMovingSync`

**P3 state 对象化（确认现状）**
- `world.getBlock` 的 `state` 在 Paper 与 Folia 两侧**均已对象化**（BlockData 字符串解析为键值对象，与 `setBlock` 入参对称）——审计确认，无需改动；文档与 API 类型（`BlockState`）已一致

**P4 事件/物品统一（yeow-api）**
- **事件坐标统一 `Location`**：entitySpawn/entityExplode/blockBreak/blockPlace/blockFade/blockGrow/blockSpread/blockExplode 的平铺 `x/y/z/world` → `location: Location`（与 playerMove/teleport 的 from/to 同形）；playerInteract.block、projectileHit.hitBlock → `{ location, type }`——原始 `x/y/z` 字段仍保留在事件对象上（运行时兼容旧代码读取）
- **物品表示统一 ItemStack**：`playerDropItem` / `playerPickupItem` / `playerItemConsume` 的 `itemType+amount` → `item: ItemStack`；`inventoryClick.clickedItem/cursorItem` 类型改为 ItemStack；`world.dropItem` 参数改为 `item: ItemStack | string`（字符串兼容旧式，运行时 `item` 对象优先、`itemType` 回退）
- **命名收敛**：`player.getOnline()` → `isOnlineAsync()`（与 isOpAsync/isFlyingAsync/isSneakingAsync 一致；`online` 同步 getter 不变）

**其他**
- 文本管线保持各平台独立（Paper TextUtil / Folia FoliaTextUtil，依赖 Paper Adventure）——不做下沉
- `entity.setTarget` 保留（意图式语义可接受）；Folia 并发模型（region/GLOBAL 路由）保持现状
- 文档/规范同步：task 规范（entity/world/player）、事件规范（entity-events）、api 文档（entity/world/player/event/material/block）、sitemap
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步；验证：`mvn test`（93 项）+ `tsc --noEmit` 通过

### dev 模式栈追踪修复：未处理 rejection 也能还原完整异步链（P1-P6）

- **链段展开提前到打标时**（此前只在报错路径展开）：`mark` 每次把 hop 调用点挂到 rejection reason 后立即重建 `stack` 字符串——**未处理 rejection / job 抛错经 native wrapper 逃逸时（快照的是错误当前的 stack），异常消息已携带完整链**，dev-server 不再只显示一个裸帧
- **`_finalStack` 门控修复**：此前 `__yeowStackNode` 未设置时跳过展开——纯 rejection（非同步抛错）的链节点从未进入输出；现改为节点或链任一存在即重建（`__yeowRawStack` 只快照一次，重建幂等不嵌套累积）
- **全 hop 打标**：无 rejection handler 的透传 `.then()` 也记录调用点（此前只记录带 handler 的 hop 与 onFulfilled 抛错）——`p.then(A).then(B).catch(C)` 三个链接点全记录（连续相同合并 ×N）
- **链段存储有界**：先合并再截取——每错误对象最多保存 **50 个合并片段**（保留栈帧起始 40 段固定 + 结尾 **10 段滑动窗口**持续更新，窗口最旧段丢弃计入省略数，存储不随 hop 数无界增长）；输出构建时再合并并 **6+6 截取**（首 6 + 省略标记 + 尾 6，省略计数含存储层丢弃数）
- **onRejected 抛错打标**：`.catch` 处理器自身抛出的新错误同样挂链（与 onFulfilled 对称；此前裸栈）
- **多消费者修复**：移除 `promise[_chainMark]` 单次守卫——同一 promise 上多个 `.then()` 全部记录调用点
- **透传语义修正**（关键）：无 handler 的 rejection 透传改为**重抛** reason（等价规范内建 Thrower）——修复此前"return reason 把 rejection 吞成 fulfillment、下游 catch 永不触发"的语义 bug（曾导致 `.then(A).then(B).catch(C)` 中 C 不执行、p2 以错误对象为值 resolve）
- **P6 生命周期钩子注册点**：yeow-api `onInit/onLoad/onUnload` 在注册时捕获用户调用栈挂到回调（`__yeowNode`，仅 `$dev` 捕获）；init.js 分发钩子时优先使用它作为栈上下文（旧版 yeow-api 副本无该属性时退回分发点上下文）——钩子内 `.then()` 链与钩子抛错都能定位到注册处
- 边界不变（文档声明）：`await` 续体与原生 `Promise.prototype.finally` 为引擎内部实现，不产生 hop 节点；非 Error 的 rejection reason 不加工栈
- 验证：Node 逻辑级 harness 25 项断言（dev 22：存储上限 50 / 起始保留 / 窗口滑动 / 合并 ×N / 输出 6+6 与省略计数 / P1-P5 / P6 / $cb 回归；prod 3：零拦截）ALL PASS；`mvn test`（93 项）通过
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步；yeow-api 未单独升版

### init.js 修复：interval 实参 / GC 冲刷 / fetch 悬挂 / 双份日志

- **`setInterval` 回调收到多余实参**：Java 定时器投递 `r=true`，interval 回调被以 `true` 作为第一个参数调用（与标准语义不符；setTimeout 因外层包装不受影响）——注册时改用 `() => fn()` 包装丢弃载荷实参
- **`$send` 非 JSON 返回防御**：`$_send` 返回非 JSON（如错误文本）时此前 `JSON.parse` 抛 SyntaxError 掩盖真实结果——解析失败改为原样返回
- **GC 队列冲刷加固**（InstanceId 句柄回收上报）：
  - `$hm` 改用 `finally` 冲刷——消息分发异常（用户回调抛错）不再跳过 `_flushGC`（此前延迟到下一次消息、插件随后卸载/重载即永久丢失）
  - `_flushGC` 改为**发送成功后才清空**（原地 `length = 0`，`__yeowGcQueue` 引用不变）——桥调用失败时保留 id 待下次重试（此前 `splice` 先取后发，失败即丢失）
- **`reportError` 双份日志**：debug 通道上报后 Java 侧已打印 `JS Error`，原代码又经 `console.error` 走 log 通道重复打印——`console.error` 改为仅 debug 通道失败时兜底
- **fetch 悬挂修复**：`$_send` 抛错（如插件卸载中 io 线程池已关闭）或同步返回 `{err}` 时，Java 不会投递回调——注销回调并 reject，防 `_cbs` 泄漏与 Promise 永久悬挂
- **`$hm` 对非法 JSON 返回 `null`**（原返回字符串 `'null'`，语义混乱；Java 侧忽略返回值，无行为影响）
- 删除未使用的 `_captureStack` 死代码
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步

### dir 通道并入 env（pluginDir 字段）+ log 通道等级支持

- **删除 `dir` 通道**（PluginThread / WorkerThread 的分支、`getDataDirPublic`、`inject()` 中被 lambda 捕获的局部变量）——其功能并入 **`env` 通道新增 `pluginDir` 字段**：返回插件数据目录路径（`plugins/<pluginName>`，与原 dir 通道返回一致；Worker 中为主插件目录，语义不变）；`yeow-api` 的 `EnvInfo` 接口同步新增 `pluginDir: string`
- 文档同步：specifications/message/index.md（通道列表 + env 章节）、specifications/runtime/index.md（cb 语义表 + 通道表 + env 章节 + 权限列表）、specifications/README.md、advanced/channels.md、api/env.md
- **log 通道支持等级**：Java 侧（PluginThread + WorkerThread）按 `level` 字段输出——`INFO` → `log.info`、`WARN` → `log.warning`、`ERROR` → `log.severe`（此前一律 `log.info`，`console.warn/error` 全部以 INFO 级别落日志；与 log.md 规范对齐）
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步

### 事件处理器抛错不再悬挂事件桥（event.complete finally 释放）

- **此前**：事件 handler 同步抛错时 `event.complete` 被跳过（`$send` 在 handler 调用之后）→ 事件桥等待 complete 直到 5s 超时，每次抛错都卡住该事件并产生 `event.timeout` 噪音
- **修复**（yeow-api `event.ts`）：非 manualRelease 模式改用 `try/finally` 释放事件（mods 合并逻辑不变）；manualRelease 模式处理器抛错时立即 `release()`（complete 幂等，重复调用无副作用）；`$send` 加保护避免桥故障掩盖原始错误——错误照常经 `$hm` 重抛上报，事件即时释放
- yeow-api 未单独升版（随现有版本一并发布）；运行时修复随模板内置 jar 同步

### 移除 dedupe 插件：yeow-api 多副本可安全共存

- **删除构建期 dedupe 插件**（`makeDedupePlugin`）：不再把 `import 'yeow-api'` 统一重写到主项目实例——安装完全交给包管理器按语义化版本规则进行，peer 范围不重叠（如主项目 `^0.3.0`，依赖包 `^0.4.0`）时依赖包自带独立 yeow-api 副本，bundle 内多副本共存
- **yeow-api 全局注册表改为共享**（读已有、绝不覆盖）：
  - 生命周期钩子（`onInit` / `onLoad` / `onUnload`）注册到共享全局数组（`__yeowInitCbs` / `__yeowLoadCbs` / `__yeowUnloadCbs`）——多副本的回调进入同一注册表，运行时一次 INIT/LOAD/DISABLE 分发**全部执行**，修复了旧 dedupe 依赖的覆盖式赋值在无 dedupe 时会导致 `onLoad` 丢失的问题
  - 句柄 GC 队列（`__yeowGcQueue`）改为复用运行时创建的全局数组——多副本句柄回收进入同一条 `gc-collect` 上报通道；顺带修复：此前 `instance-id` 新建数组覆盖全局，与 init.js `_flushGC` 冲刷的数组不一致，`gc-collect` 实际从未上报（BossBar/Inventory 句柄回收失效）
  - 事件处理器注册表（`__yeowEventHandlers`）本就是共享模式，无需改动
- **安全前提**：yeow-api 对底层协议是纯封装（消息协议 1.0.0 之后不会出现破坏性变更），多副本只是重复封装同一协议，无全局状态分裂
- 模板：`.yeow/yeow-assets.mjs` 删除 `makeDedupePlugin`（含 yeow-command/yeow-server 的 onResolve 一并移除），`.yeow/build.js` 移除两处引用
- 文档：package-author.md「构建时的自动处理」改为「yeow-api 多副本共存（无去重）」说明，peerDependencies 表格与版本策略同步更新；sitemap.md 构建自动处理描述更新
- 关联独立包：`yeow-command` / `yeow-server` 无全局状态，多副本天然安全（不影响）

### fs API：二进制优先（Node 风格编码）+ 移除 Base64 专用 API

- **readFile 默认返回 `Uint8Array`**：`fs.readFile(path)` / `fs.readFileSync(path)` 返回原始字节（底层 `readBase64` 承载，JS 侧 `Uint8Array.fromBase64` 解码）；显式 `'utf8'` / `'base64'`（或 `{ encoding }`）才返回字符串——utf8 走文本节点，base64 直接返回协议 Base64 串。**兼容性破坏**：原先默认返回字符串的 `readFile` 调用需加 `'utf8'`（类似 Node `fs.readFile`）
- **writeFile / appendFile 统一数据形态**：`data: string | Uint8Array`——字符串默认按 UTF-8 写入；`{ encoding: 'base64' }`（或 `'base64'`）时把字符串视为 Base64 编码的二进制数据解码后写入；`Uint8Array` 始终写原始字节（encoding 选项忽略）
- **新增 fs 协议节点 `appendBase64`**：二进制追加（Base64 解码 + `CREATE,APPEND`，含运行时目录写保护与 server/outer 权限模型）——API 层 `appendFile(bytes)` / `appendFile(str, 'base64')` 走此节点
- **移除 Base64 专用 API（破坏性）**：`readFileBase64` / `readFileBase64Sync` / `writeFileBase64` / `writeFileBase64Sync` 从 yeow-api 公共导出移除——二进制直接用 `readFile` / `writeFile`（Uint8Array）；显式 Base64 字符串用 `readFile(path, 'base64')` / `writeFile(path, str, 'base64')`
- **读流编码固定于创建时**：`createReadStream(path, { encoding?: 'utf8' | 'base64' })`——缺省返回 `ReadStream<Uint8Array>`，指定编码返回 `ReadStream<string>`；**运行时不支持修改**（无 setEncoding）。UTF-8 模式跨块保留不完整的多字节序列（chunk 边界字符不截断），EOF 时冲刷（非法序列替换为 U+FFFD）；base64 模式逐块返回 Base64 字符串
- **写流与 writeFile 同语义**：`createWriteStream(path, { flags?, encoding? })`——字符串 chunk 默认 UTF-8、`base64` 先解码后写字节；`Uint8Array` chunk 原始字节；`WriteStream.encoding` 只读（创建时固定）
- 权限：`appendBase64` 纳入 fs 节点权限模型（`fs:plugin.appendBase64` 免声明；`fs:server.appendBase64` / `fs:outer.appendBase64` 需声明，整组/通道通配照常覆盖）；`FsPermissionTest` 补充用例
- 实现：`yeow-api/src/fs.ts` 重写（移除 4 个 Base64 API；新增 `FsEncoding` / `FsData` / `ReadFileOptions` / `WriteFileOptions` 类型；UTF-8 流式解码器）；core `PluginThread.handleFs` 新增 `appendBase64`；模板内置 `yeow-runtime-0.2.0.jar` 已重新构建并同步
- 文档：api/fs.md（重写编码语义与流示例）、specifications/message/fs.md（`appendBase64` + 运行时目录保护清单）、api/http-server.md 示例更新
- 关联包：`yeow-server` 静态挂载改用 `fs.readFile(filePath, 'base64')`（原 `fs.readFileBase64` 已移除）

### assets.read 合并：默认 Uint8Array + 显式编码（与 fs.readFile 同语义）

- **移除 `assets.readBase64` / `assets.readBase64Sync`（破坏性）**：assets 只保留 `read` / `readSync`（`extract` / `extractDir` 系列不变）
- **`assets.read` 默认返回 `Uint8Array`**：`'utf8'` 返回文本、`'base64'` 返回 Base64 字符串——选项形式与 `fs.readFile` 一致（`'utf8' | 'base64'` 或 `{ encoding }`）
- 协议层不变：`assets:read`（UTF-8 文本）与 `assets:readBase64`（二进制 Base64 承载）节点继续保留；yeow-api 顶层别名只保留 `assetsRead` / `assetsReadSync`
- 关联：`yeow-server` 的 `mountAssets` 与 api/http-server.md、api/assets.md 示例改用 `assetsRead(path, 'base64')` / `assets.read(path, 'utf8')`

### 版本升级（0.4.0）

- **yeow-api 0.3.10 → 0.4.0** / **create-yeow 0.3.10 → 0.4.0** / **yeow-command 0.1.0 → 0.1.1** / **yeow-server 0.1.0 → 0.1.1** / **yeow-fflate 0.2.1 → 0.3.0**（独立包 peer 依赖范围同步 `yeow-api ^0.4.0`）
- 内容：fs 二进制优先 + Node 风格编码、移除 fs Base64 专用 API、assets.read 合并、`appendBase64` 协议节点、读/写流编码创建时固定
- 破坏性变更：`fs.readFile` 默认返回 `Uint8Array`；`readFileBase64` / `writeFileBase64` 移除；`assets.readBase64` 移除（改用 `assets.read(path, 'base64')`）
- 模板依赖：`yeow-api ^0.4.0`
- 运行时：模板内置 `yeow-runtime-0.2.0.jar` 已同步（含 `appendBase64`）

### 流式 API：文件流 + 分块 gzip；util 上限可配置；http 回调修复

- **util 上限配置化**：`config.yml` 新增 `util` 段（`max-input-bytes` / `max-output-bytes`，默认均 **256 MiB**，按原始字节计）——替代原先硬编码的 64 MiB base64 / 256 MiB 输出
- **流式文件读写**（fs 通道，`plugin/server/outer` 三段均可用）：`createReadStream` / `createWriteStream`——有状态句柄（`openRead/openWrite → read/write ×n → end/close`），运行时缓冲 256 KiB 降低跨线程往返开销；**背压 = 显式响应**（每操作 await 结果后才发起下一块）；`ReadStream` 支持 `for await`
- **Gzip 命名空间**（util.ts 重构）：`Gzip.compress/compressSync/decompress/decompressSync`（迁移原顶层方法）+ `Gzip.createCompressor()` / `Gzip.createDecompressor()`（**分块输入压缩/解压**，管道式 `write×n → finish`；非 syncFlush，拼接输出与一次性压缩字节级一致）；**旧顶层导出已移除**（破坏性变更：`gzipCompress` 等 → `Gzip.*`）
- **流句柄生命周期**：per-plugin 注册表，卸载/热重载自动关闭（gzip 压缩/解压 + 文件读写）
- **http server 回调丢失修复**：`getRequestBody().readAllBytes()` 对无 Content-Length 的 keep-alive 请求（如普通 GET）永久阻塞（未定义长度流等 EOF）→ 回调永不投递且 io 线程被占死；改为仅当 `Content-Length > 0` 或 chunked 时读 body，处理异常加日志
- **util 通道输入校验修复**：`encode.utf8` 的 `data` 是明文文本（非 base64 承载）——输入上限校验曾对所有操作统一按 base64 解码，导致 `stringToBytes` 对含非 base64 字符的文本报错（`Illegal base64 character`）；改为文本按 UTF-8 字节数校验、二进制操作按 base64 解码校验
- **HTTP 服务器权限文档**：`http:listen` / `http:respond` 均默认拒绝——漏声明 `http:respond` 时服务器可启动、回调可达但响应被拒 → 请求挂起超时（假阳性排查结论）；api/http-server.md 与 permissions.md 补充节点表与症状说明
- **流选项扩展**：`createReadStream(path, { start?, end? })`——字节偏移区间（start 含、end 含，如日志尾部/分片读取）；`createWriteStream(path, { flags? })`——`w` 覆盖（默认）/ `a` 追加 / `wx` 排他创建（已存在报错）；`FileStreamsTest` 新增 5 用例（全文件/偏移区间/越界/覆盖+追加/排他创建）
- **fs.stat**：`fs.stat(path)` / `fs.statSync(path)`（三段 + 顶层导出）——`{ isFile, isDirectory, size, mtimeMs, ctimeMs }`（`Files.readAttributes` 一次取全；路径不存在报错）
- **Gzip 原始 deflate（raw）选项**：`Gzip.compress/decompress`（含 Sync）与 `createCompressor/createDecompressor` 新增 `{ raw?: boolean }`——true 时操作**原始 deflate 流**（无 GZIP 头/尾/CRC，对应 `Deflater`/`Inflater` nowrap；raw 无完整性校验，截断静默结束）；`level` 数字简写兼容（`Gzip.compress(data, 6)` 仍可用）；`UtilCodecTest` 新增 5 用例（raw 往返/各级别/无 GZIP 头且与 gzip 互不兼容/输出上限/流式 raw 与一次性一致）
- 实现：core `yeow/util/{GzipCompressor,GzipDecompressor,FileStreams}.java`（可单测）+ `PluginThread` 流操作；`UtilCodecTest` 新增 4 用例（分块往返/单块与一次性一致/空输入/穿插空块）
- 文档：api/util.md（重写）、api/fs.md（流式节）、specifications/message/{util,fs}.md、operations.md；站点侧边栏加入 Util 页

### yeow-utils 拆分为 yeow-command + yeow-server（独立 npm 包）

- **`yeow-utils` 拆分并迁移至 `packages/`**：`yeow-command`（重载式命令构建器：Command/CommandSchema/Completer）与 `yeow-server`（HTTP 服务器：createServer/中间件/静态挂载）——各自独立 package.json / tsconfig / README.md，**从本仓库 Git 追踪移除**（`/packages/` 已入 .gitignore，与 `yeow-fflate` 同处）
- **主仓库策略**：`packages/` 下为**独立 npm 包**（yeow-fflate / yeow-command / yeow-server），各自独立仓库管理，**不并入本仓库**——本仓库只追踪运行时 / yeow-api / create-yeow / 文档等核心组件；组件清单（README/CONTRIBUTING/LICENSE）不再列举这些独立包
- **模板不预装**：模板项目仅依赖 `yeow-api`——需要命令构建器 / HTTP 服务器时自行 `npm install yeow-command` / `yeow-server`（构建脚本的依赖统一解析已支持这两个包）
- **导入变更（破坏性）**：`import { Command, CommandSchema } from 'yeow-command'`、`import { createServer } from 'yeow-server'`——`yeow-utils` 不再发布
- 文档：api/http-server.md 与 api/command.md 顶部引用 [yeow-server](https://www.npmjs.com/package/yeow-server) / [yeow-command](https://www.npmjs.com/package/yeow-command) npm 链接；示例导入同步

### 版本升级（0.3.10 / 0.1.30）

- **yeow-api 0.3.9 → 0.3.10** / **create-yeow 0.3.9 → 0.3.10** / **yeow-command 0.1.0** / **yeow-server 0.1.0**（原 `yeow-utils` 0.1.30 由拆分替代，不再发布）
- 内容：流式文件读写（start/end 偏移、flags、fs.stat）+ 分块 gzip（Gzip 命名空间 + **raw 原始 deflate 选项**）、util 上限配置化、http 回调修复、`encode.utf8` 输入校验修复、http 权限文档（listen/respond）、旧 gzip 导出移除（破坏性：用 `Gzip.*`）
- 运行时内容更新：模板内置 `yeow-runtime-0.2.0.jar`（含 util 通道、调度器/事件桥/Profile 修复、流句柄、util 校验修复、fs.stat、raw deflate）
- 模板依赖：仅 `yeow-api ^0.3.0`（caret 自动覆盖；`yeow-command`/`yeow-server` 为独立 npm 包，按需自行安装）

---

## 2026-08-14

### 三项修复：dev-server 中文乱码 / 事件 player 零往返构造 / 日志前缀对齐拆分前

- **dev-server 中文乱码**：`a63e07a` 给主路径（stdio inherit）强加 `-Dstdout.encoding=UTF-8`——JVM 向 GBK 控制台（中文 Windows）写入 UTF-8 字节导致乱码。修复：主路径移除该参数（不设时 JVM 自动匹配控制台编码，`-Dfile.encoding=UTF-8` 保留、仅影响文件 I/O）；headless 路径（管道 + readline 按 UTF-8 解码）保留 UTF-8 强制不变
- **事件 player 零往返**：`adaptEvent` 不再 `Player.getSync(uuid)`（同步调度往返）——直接 `new Player(uuid)` 构造；`name` 首次访问时惰性同步获取并缓存（仅一次往返；不读 `name` 的 handler 完全零开销）
- **日志前缀对齐拆分前**：console.log / JS 警告经 `host.logger()` 输出——拆分后该 logger 为插件 logger，多出 `[Yeow]` 前缀。改回根 logger（`Bukkit.getLogger()`，paper + folia 一致）：输出恢复 `[12:42:00 INFO]: [yeow-tools] xxx`
- 产物：模板内置 `yeow-runtime-0.2.0.jar` 更新；**yeow-api 0.3.2 → 0.3.3** / **create-yeow 0.3.2 → 0.3.3**（模板依赖 `^0.3.0` caret 自动覆盖）

### PlayerDeath 幽灵触发：**根因已定位并修复**（原标记 TODO[ghost] 解除）

> **现场证据**（过滤日志）：`Dropped invalid playerDeath dispatch: {"_cancellable":true}`——载荷只有 `_cancellable`，即 `eventData()` 内 `(PlayerDeathEvent)ev` **强转失败**（switch 只执行了开头的 `_cancellable` 填充），异常被 `catch(Exception ignored)` 静默吞掉后残废载荷照常投递给 JS。

- **根因（两层）**：
  1. **平台侧（分发串扰）**：`dispatch("playerDeath", ev)` 收到的 `ev` 是**纯 `EntityDeathEvent`（怪物死亡）**——该 Folia 系 build 的事件分发把纯 EntityDeathEvent 投递给注册为 PlayerDeathEvent 的监听器（FoliaEventBridge 中早有此现象的注释记载）；因 PlayerDeathEvent 是 EVENTS 表中唯一"注册类有父类也在表中"的事件，故**仅 PlayerDeath 受影响**
  2. **运行时侧（吞异常）**：Paper `eventData()` 的 `catch(Exception ignored)` 吞掉强转失败后，残废载荷 `{"_cancellable":true}` 照常进入投递 → JS handler 收到无 `player` 的数据（"玩家并未死亡却触发"、`e.player` 不存在）。**cbId 随机化当然无效——载荷本身就是残废的，与回调跨代无关**
- **修复**（Paper + Folia 两侧一致）：
  1. **死亡事件合并监听器**（Paper 侧新增，对齐 Folia）：`playerDeath`/`entityDeath` 合并注册为一个 `EntityDeathEvent` 监听器，按 `instanceof PlayerDeathEvent` 分流；两个 et 都记入 reg 防重复注册（双投递）
  2. **dispatch 类型守卫**：`et` 与事件实际类型必须匹配，不匹配即丢弃并告警（兜底）
  3. **eventData 不再静默吞异常**：提取失败改为告警 + 返回 null（dispatch 丢弃），杜绝残废载荷再次投递
- 有效性过滤保留为纵深防御

### 任务内触发事件 → 5s 死锁（Paper 调度器，社区报告）

> 报告场景：插件在命令执行器里 `await player.teleport(...)`（Yeow 游戏任务）→ 传送同步触发 PlayerTeleportEvent → 事件桥投递 JS → **事件超时约 5s，主线程阻塞、服务器卡顿**。handler 与执行器均无同步调用，非"经典事件重入"。

- **机制（确认）**：事件自旋期间 JS 回复的 `event.complete`（cb 为空 → `submitGameSync`）进入**优先级池**；池只有调度线程 `yeow-sched` 能泵，而 yeow-sched 正阻塞在 `waitMain`（`fut.get`）等待主线程执行中的传送任务；主线程自旋期间 `drainDuringWait` 只排空 `mainQueue`，不碰池 → **循环等待**直至事件 5s 超时。事件在"Yeow 游戏任务执行过程中"被触发即命中（serverPing 由 Paper 自身触发、playerDeath 由原版逻辑触发，故正常）
- **修复（Paper）**：`drainDuringWait` 在排空 `mainQueue` 之外**同时代行泵职责**——按优先级顺序（high→normal→low）排空三个优先级池并就地执行（`executeNow`，与 `executeOne` 相同完成语义：指标 + future/callback 完成）；`poll` 原子性保证与调度线程无竞态，FIFO 顺序不变。覆盖全部自旋调用点（事件串行/并发、权限检查、tabComplete），且同步修复"handler 内同步 call（如 `Player.getSync`）同样会入池等待"的同类死锁
- Folia 侧不受影响（`SpinPump` 自旋期间直接 `drainForPlugins` 泵池，无独立泵线程阻塞点），无需改动

### Paper 调度器恢复拆分前线程模型（setBlock 吞吐 2x 回归）

> 报告：循环 setBlock 吞吐量约为拆分前的一半。拆分提交 `c44f1f4` 把 Paper 从"主线程 tick 内就地执行"改成"yeow-sched 泵线程 + mainQueue + fut.get 往返"，每任务多两次线程切换 + future park/unpark + 两次队列 hop，且主线程 idleSpin 只看 mainQueue、看不见池——热循环提交→执行延迟从"同一 tick 内"变成"跨线程两跳"（拆分前 init.js/yeow-api 字节级无差异，回归纯在 Java 调度侧）。

- **恢复**（Paper 平台特异，线程模型本就平台差异化——Folia 保持 region 线程模型不变）：
  - 移除 yeow-sched 泵线程：`mainTickPump` 每 tick 直接消费三级池（tier 比例分配 → 贪婪 → 空闲自旋盯三池 + mainQueue），与拆分前 `tick()` 一致
  - `mainQueue`/`waitMain` 仅保留为兜底路径（`executeOne` 非主线程分支，正常情况下不触发）
  - 顺带消除"任务内触发事件"死锁的整个类别：主线程是唯一消费方，事件自旋（`drainDuringWait`）与每 tick 都直接排空池——`event.complete` 不再依赖任何中间泵
  - 指标（TickMetric/预算缩放/LOW 积压告警）移入 `mainTickPump`

### 新增 util 通道（gzip + UTF-8 ↔ 字节转换，0.3.4）

- **协议**（`$_send('util', ...)`，纯计算无权限检查，无流式接口）：
  - `gzip.compress`（`level` 0-9）/ `gzip.decompress`——字节经 **base64 承载**（QuickJS 引擎原生 `Uint8Array.toBase64/fromBase64`，ES2023+）
  - `encode.utf8`（字符串 → 字节）/ `decode.utf8`（字节 → 字符串）——**encode/decode 语义 = buffer ↔ 字符串**，base64 只是承载形式
- **API**（`yeow-api/src/util.ts`，**不暴露 base64**）：`gzipCompress(Sync)` / `gzipDecompress(Sync)`（输入 `Uint8Array | string`，输出 `Uint8Array`）、`stringToBytes(Async)` / `bytesToString(Async)`
- **安全**：输入上限 64 MiB（base64 字符数）；解压输出上限 256 MiB（防压缩炸弹）
- 实现：core `yeow/util/UtilCodec.java`（纯静态可单测）+ `PluginThread.handleUtil`（同步/异步双模式，照 fs 通道骨架）；`UtilCodecTest` 7 用例（往返/级别/空/坏魔数/输出上限/UTF-8 边界）
- 文档：api/util.md、specifications/message/util.md；版本 **yeow-api 0.3.3 → 0.3.4** / **create-yeow 0.3.3 → 0.3.4**（模板依赖 `^0.3.0` caret 覆盖）

### Profiler：虚拟插件（Worker）默认不告警心跳超时

- `heartbeat.timeout` 检测跳过虚拟插件（Worker）——Worker 通常承载计算密集型任务，长时间占用 JS 线程不响应心跳属预期行为
- 实现：`WindowMetrics` 新增 `virtualPlugins` 集合（WindowCollector 在记录 ping 时按 `PluginEntity.isVirtual()` 标记）；`HeartbeatTimeoutDetector` 跳过；`DetectorTest` 增补用例（虚拟插件无 pong/慢响应均不告警，真实插件仍告警）
- 文档：runtime-warning.md heartbeat.timeout 节补充说明

### CommandBuilder 重载匹配校验 enum 值（yeow-utils 0.1.25）

- `match` 此前只数 token 数、不校验 enum 值——`action+name`（2 token）重载并列时先注册者胜：`/proj info test` 会被先注册的 `paste <name>` 吃掉
- 修复：enum 节点校验 token 是否在声明值内，不匹配即该重载不匹配（补全过滤同样受益）

### path 模块兼容 Windows 反斜杠路径（yeow-api 0.3.5）

- `basename`/`dirname` 原为 POSIX 实现（仅 `/`）——Windows 上 fs 通道返回 `\` 路径时 `basename` 返回整串（如 `proj list` 显示完整路径）
- 修复：按 `/` 与 `\` 双分隔符切分（`extname` 基于 basename 自动受益）；`join` 保持 `/` 连接（Windows API 同样接受正斜杠）

---

## 2026-08-13

### 回调系统跨代串扰修复（PlayerDeath 幽灵触发的根因）

- **根因**：回调 ID 每上下文从 `cb_1` 顺序递增——热重载/重载创建新上下文后 ID 与旧代完全重叠；旧代消息（旧定时器投递、reload 时 in-flight 的事件分发、迟到的异步结果）经共享队列落入新上下文后，`_cbs[旧ID]` 命中"同序号、不同用途"的新回调 → **事件 handler 被错误数据调用**（典型症状：playerDeath handler 收到 entityDeath（怪物死亡）数据或定时器 `true` → "玩家并未死亡却触发"、`e.player` 不存在；该问题自首版即存在）
- **修复**：`_cbSeq` 改用**每上下文随机基址**——新旧代回调 ID 不撞号，旧代消息在新上下文查无此回调被静默丢弃；一次修复覆盖全部通道（事件/定时器/命令/服务/Worker/异步任务）
- 规范：specifications/runtime/index.md 回调系统节补充"跨代唯一性"契约说明

### yeow-utils Command API 支持 Permission 对象（0.1.24）

- `Command.create(name, { permission })` 的 `permission` 从 `string` 扩展为 `string | Permission | PermissionOptions`（`{ node, default? }` 对象 / `registerPermission` 返回值）——与 yeow-api `registerCommand` 语义一致，声明权限节点 + 默认值（如 `{ node: 'myplugin.home', default: 'all' }`）
- 透传至 `registerCommand`（内部经 `permissionPayload` 归一化），执行时检查逻辑不变（`permissionCheck` 优先，回退 Bukkit）

### 版本升级（0.3.2 / 0.1.23）

- **yeow-api 0.3.1 → 0.3.2** / **yeow-utils 0.1.22 → 0.1.23** / **create-yeow 0.3.1 → 0.3.2**
- create-yeow 内容变更：模板内置 `yeow-runtime-0.2.0.jar` 更新（含 timer 通道三项修复）；yeow-api/yeow-utils 为发布节奏一致升版（源码无变更）
- 模板依赖范围 `^0.3.0` / `^0.1.21` caret 自动覆盖，无需改动

### Timer 通道修复（三项）

- **clear 协议**：`clearTimeout`/`clearInterval` 现在经 timer 通道发送 `{type:'clear', cb}` 通知 Java **取消定时任务**（此前只做本地回调注销——`setInterval` 的 `scheduleAtFixedRate` 会永久空转，长生命周期插件反复 create/clear 定时器会累积僵尸周期任务；`timerFutures` 列表也随之无界增长）。一次性 timeout 触发后自动释放登记
- **延迟下限**：Java 侧防御 `timeout ≥ 0`、`interval ≥ 1`（`scheduleAtFixedRate` 的 period 必须 >0——`setInterval(fn, 0)` 此前抛 `IllegalArgumentException` 被静默吞掉，JS 回调却已注册 → 悬挂）
- **代际隔离**：reload 时递增 generation，timer 任务投递前校验代际——热重载窗口内在途的旧 timer 消息不再进入新生代队列（旧 cbId 与新上下文 `cb_N` 撞号时曾会幽灵调用新插件回调）
- 规范同步：specifications/message/timer.md 补 `clear` 操作与延迟下限；runtime/index.md 定时器实现说明更新

### 事件回写字段扩展（常用稳定字段）+ Folia 对齐 Paper

- **可回写字段扩充**（此前仅 `cancelled` / `deathMessage` / serverPing 四字段）：新增 `joinMessage`（加入消息）、`quitMessage`、`message` / `format`（聊天）、`message`（命令改写）、`to`（playerMove/playerTeleport 目标位置，`{x,y,z,yaw?,pitch?,world?}`）、`respawnLocation`、`newFoodLevel`、`damage`、`amount`（回血）、`target`（实体目标 UUID/null）、`clickedItem` / `cursorItem`（点击/光标物品 `{type, amount?}`）——偏门/无 setter 字段（from/cause/deathType/经验/等级/潜行/飞行等）保持只读
- **Folia 对齐 Paper**：Folia 事件桥从"仅应用 cancelled"升级为与 Paper `applyMods` 一致的完整回写实现（含 serverPing 的 motd/maxPlayers/numPlayers/icon + PNG 图标加载）
- 回写值格式：位置类 `{x,y,z,yaw?,pitch?,world?}`（world 缺省用事件当前世界）、物品类 `{type, amount?}`、`deathMessage` 支持 Message 对象/字符串
- 文档：api/event.md 回写字段表、specifications 事件规范逐事件标注"可回写"、event-system.md mods 契约、advanced/events.md 同步

### 事件回写机制扩展（三种方式）与死亡消息回写

- **事件回写支持"修改事件参数"**：自动模式下 `e.xxx = ...` 直接赋值事件字段即收集为回写 mods（此前只有 `cancelled` 有收集机制，其余字段必须 return）——与返回值合并，直接赋值优先；`cancelled` 语义不变（仅可取消事件暴露）
- **`playerDeath.deathMessage` 允许回写**（此前只读）：`e.deathMessage = { text: '...' }` 或 `{ key, args }`（可翻译组件）/ 字符串均可——Paper `applyMods` 与 Folia 事件桥同步支持（`TextUtil.parseMessage` 复用）
- 回写约束不变：返回 **Promise 视为无修改立即释放**（不等待其完成），`await` 之后的修改一律无效；异步决定结果请用手动模式 `complete(mods)`——api/event.md、advanced/events.md 已重写回写章节（三种方式 + 支持回写字段清单）
- **命令补全器与事件对齐**：自动模式返回 Promise **不再等待**（此前 await 结果后回传）——视为无补全立即释放（空补全）；异步补全请使用手动模式 `complete(res)`（api/command.md 已更新）

### Folia 调度器加固（调度评估后的 P0/P1 修复）

- **排队超时幽灵执行封堵（G1）**：同步任务在池中排队超过 JS 侧 `task-sync-timeout`（10s）后调用方已放弃——取件路径（`pollAny`/`pollForSpin`）即时剔除 + 周期扫描兜底（`sweepStaleQueued`，与在途扫描同拍），补 `{err: "task queue timed out"}` 绝不执行任务体（异步任务无调用方超时语义，不受影响）
- **LOW 饿死保护（G2）**：严格 H→N→L 取件下，HIGH/NORMAL 洪泛会无限饿死 LOW（Paper 有 0.5/0.3/0.2 比例保护，Folia 无）——新增轻量轮转：LOW 池非空且超 1s 未取过 LOW 时强制取一个，不引入每插件配额
- **卸载清理补齐（G3）**：`purgePluginTasks` 现在同时取消该插件**在途投递**（cancel + 补 err + 回收 in-flight）——插件卸载/热重载后其世界副作用不再落地（此前只清池，已投递任务 ≤5s 内仍会执行）

### 版本升级（0.3.0 发布）

- **yeow-api 0.2.117 → 0.3.0** / **create-yeow 0.2.127 → 0.3.0** / **yeow-utils 0.1.20 → 0.1.21**（peer 依赖同步 `^0.3.0`）
- 破坏性变更：GUI 术语整体弃用并入 Inventory（`GUI.create` → `Inventory.create`、`guiId` → `inventoryId`）；PDC 裸 key 默认命名空间由 `yeow` 改为**插件名**（历史数据需 `yeow:key` 显式迁移）
- 模板依赖范围同步：`yeow-api ^0.3.0`、`yeow-utils ^0.1.21`

### API 覆盖扩充（Entity / WorldBorder / Tab / 批量任务 / Inventory 内容物）

- **Entity 基础补齐**：`getVelocity`/`setVelocity`（速度向量）、`getFireTicks`/`setFireTicks`（着火）、`getTicksLived`/`setTicksLived`、`isOnGround`、`damage(amount, damager?)`；yeow-api 的 `Entity`/`LivingEntity` 类补齐对应属性与方法
- **`entity.setTarget`**（AI 目标）：实体目标（`targetUuid` → `Mob.setTarget`）或位置目标（`world`+`x`+`y`+`z` → `Pathfinder.moveTo`，可带 `speed`）——**不保证必然生效**（取决于实体类型/寻路能力，可移植性取舍，不引入 attribute 任务族）
- **玩家**：`setItemInMainHand`/`setItemInOffHand`（完整 ItemStack 含 meta）、`sendTabHeader`（Tab 栏 header/footer，MiniMessage）、`setPlayerListName`、`setBorder`（客户端世界边界，null 重置）
- **世界**：`getSeed`/`getEnvironment`/`getWorldType`/`getGameRules` + **WorldBorder 全套**（`getBorder`/`setBorderCenter`/`setBorderSize`/`setBorderDamage`/`setBorderWarning`/`setBorderMoving`）
- **Inventory**：`getContents`/`setContents`（全槽位快照读写）
- **批量任务提交**（core 内部，无调度器改动）：task 通道支持 `tasks` 数组——`callBatch`（同步结果数组）/ `postBatch`（异步 Promise 结果数组），逐个独立执行无原子性，单个失败对应项为 `{err}`；协议见 specifications/message/task.md
- 任务总量：Paper 224 / Folia 224

### Folia：任务 / 事件 / 权限与 Paper 全对齐

- **任务覆盖全对齐**：Folia 200 个任务 case 覆盖 Paper 全部 198 个——补全 inventory 家族、GUI / BossBar / Scoreboard / Recipe / Advancement 五大块、区块快照（`chunk.getSnapshot`）、世界音效/粒子等；修复 `chunk.` 前缀区块坐标路由（此前会被当作世界坐标 >>4 错路由）
- **事件覆盖全对齐**：41 个 Bukkit 事件 + `permissionCheck` 生态钩子（补全 playerMove、blockPlace、entityDamage、serverPing 等 33 个）；javap 确认此 Folia build 的事件继承链差异并适配（PlayerTeleportEvent extends PlayerMoveEvent、ProjectileLaunchEvent extends EntitySpawnEvent、BlockSpreadEvent extends BlockFormEvent extends BlockGrowEvent、EntityExplodeEvent 与 BlockExplodeEvent 为独立类）
- **权限系统对齐 Paper**：新增 `FoliaPermissionRegistry`（权限节点幂等注册 + default 记录）；`permissionCheck` 生态钩子接线（命令执行检查 + `player.hasPermission`），事件携带 `permission: {node, default}` 对象；修复 Paper 同款 `_eventId` 缺失隐藏 bug（此前 permissionCheck handler 的返回永远超时 5s 不生效）

### Folia：实机验证修复（Yeow-Test/folia 双区域基准）

- **实体解析修复**：Folia 的 `Bukkit.getEntity(uuid)` 不含在线玩家——实体/玩家目标解析回退 `getPlayer(UUID)`（此前玩家在线却报 "entity not found"）
- **全局状态写入自动路由**：`world.setTime / setStorm / setThundering / setDifficulty / setSpawnLocation / setGameRule` 在 Folia 上只能在全局 region 线程修改（AsyncCatcher 拦截）——运行时自动将这些任务路由到全局线程，插件无感知
- **Scoreboard 限制**：Folia 不支持创建计分板对象（`registerNewObjective`/`registerNewTeam` 全部重载抛 `UnsupportedOperationException`）——`createObjective`/`createTeam` 返回明确错误 `{err: "Folia does not support creating new objectives/teams"}`（已存在对象则更新 displayName）；仅支持读取与修改已存在对象（`setScore`、`setTeamPrefix` 等可用）

### Folia：调度器 v1 打磨与看门狗（已提交）

- **v1 打磨**（`195c51e`）：事件取件回归纯 L（只取本插件任务，天然分流）；`runCycleOn` 的 world 目标免全局线程跳转；GLOBAL 任务在全局线程就地执行（消除双跳）；预算尽重启改每 tick 定时任务（等待 ≈ 窗口剩余 ~30ms，毛刺从 ~50-80ms 降至 ~31-57ms）
- **看门狗 + 投递超时**（`8c717ff`）：cycle 启动投递被 region 调度器静默丢弃时强制重启（1s 活性阈值 + 防重启风暴）；在途投递超时由每任务定时器合并为周期任务粗粒度扫描（5s 兜底补 err 并回收 in-flight，防区域停摆时调度器永久停摆）

### PDC / ItemStack API 扩展

- **PDC**：  - `pdcGet`/`pdcSet` 自动 JSON 序列化/反序列化——任意对象/数字/布尔直接存取，无需手写 `JSON.stringify`（`getRaw`/`setRaw` 保留底层字符串读写）
  - 新增 `pdcGetAll`：一次取回本插件命名空间全部键值
  - **裸 key 默认命名空间由 `yeow` 改为插件名**——不同插件的裸 key（如 `score`）互不冲突；历史数据需用 `yeow:key` 显式访问迁移
  - `Player` / `Block`（需 location）新增实例方法：`setPdc` / `getPdc` / `hasPdc` / `removePdc` / `keysPdc` / `getAllPdc`
- **ItemStack**：
  - meta 扩展：`damage`（耐久损伤）、`color`（`#RRGGBB` 或 rgb——皮革盔甲染色/自定义药水颜色）、`potionEffects`（自定义药水效果）、`skullOwner`（玩家名 / UUID / base64 纹理头颅）、`attributeModifiers`（属性修饰符）；不支持的字段静默忽略（跨版本兼容）
  - 新增工具：`ItemStack.create` / `clone` / `equals`
  - `inventory.setItem` 现在接受**完整 ItemStack（含 meta）**（旧参数 `itemType`/`amount` 弃用；传 null 清空槽位）；`inventory.getItem` / `player.getItemInMainHand` 读回含 meta
  - 
### Inventory 统一重构

- **统一 Inventory 容器抽象**：玩家物品栏（`player.inventory`）、**容器方块**（`block.getInventory()`——Chest / Furnace / Hopper / Barrel / Dispenser / Dropper / BrewingStand 等，新增能力）、自定义 Inventory（原 GUI，`Inventory.create`）三种持有者共用同一套方法（`getItem` / `setItem` / `setItems` / `addItem` / `removeItem` / `clear` / `fill` / `getSize` / `getType`）
- **弃用 "GUI" 术语**：任务族统一为 `inventory.*`（原 `gui.*` 并入，三寻址：`uuid` / `world+x+y+z` / `id`）；事件字段 `guiId` → **`inventoryId`**；`GUI` 类 → `Inventory` 类（`GUI.create` → `Inventory.create`，方法名不变）；API 文档 `gui.md` 并入 `inventory.md`
- `addItem` 返回**未放入数量**（玩家溢出掉落，返回 0）；`inventory.getType` 返回 `PLAYER` / `CUSTOM` / 方块实体类型名

### 文档

- **新增"事件重入死锁"专节**（advanced/events.md）：事件处理中同步操作（含属性读写）触发新事件 → 嵌套自旋死锁至 5s 超时，**Paper 与 Folia 均存在**；警告除非逻辑非常简单否则事件内用异步 API；getting-started 同步引用
- 已知差异整理（folia.md）：Scoreboard 创建限制、全局状态路由、TPS 返回 null；文档站侧边栏补 "Folia 支持" 条目
- 域名迁移：`docs.yexin.wiki` → `yexin.wiki`（含运行时告警框的 HELP_URL）
- API / 规范文档全面同步（PDC / ItemStack / Inventory / 事件字段 / 任务规范）

### 运行时修复：8 项审计确认 Bug（`477052b`）

- **挂死插件强杀路径修复**：QuickJS 上下文**不再跨线程 destroy**（wrapper 的 `checkSameThread` 守卫使跨线程 destroy 恒为空操作、上下文从未释放；去掉守卫则 use-after-free）——改由 JS 线程自身销毁；热重载强杀后**重建全新实体**（新线程/新队列/新上下文），旧实体遗弃，杜绝"旧线程从共享队列偷消息"双线程并发；插件/Worker 的 JS 线程改 daemon（挂死不阻塞关服）
- **BudgetScaler 动态扩容真正生效**：调度器此前始终读固定 `tick-budget-ms`，扩容（×1.3~×3）只计算未应用——`drainRound`/`mainTickPump` 改读扩容后预算
- **同步任务超时"幽灵执行"修复**：超时后任务仍留在主线程队列稍后执行（调用方已报错、副作用仍发生）——Paper 超时按引用移除未执行任务；Folia 投递闭包返回取消动作（捕获 `ScheduledTask`），超时回收先 `cancel()` 再补 err
- **block 级 PDC 写入不持久化修复**（Paper + Folia）：`TileState` 快照写 PDC 后不调 `update()` 不写回世界——补 `update()`
- **assets.extractDir zip-slip 防护**：entry 相对路径含 `../` 不得逃逸目标目录；extract 路径补运行时目录写保护（`plugins/Yeow/runtime`）
- **fs 读操作副作用修复**：`readFile`/`exists`/`list` 等不再静默创建父目录
- **HTTP 未响应请求泄漏修复**：JS 侧 30s 不 `respond` 的连接自动 503 关闭（周期清扫）
- **init.js 回调注册泄漏修复**：一次性回调改为调用前注销（handler 同步抛错不再泄漏注册项）
- dev 模式 `assets.read` 路径逃逸防护；EventBridge/checkPermission 投递失败时 pend 注册表清理

### quickjs-wrapper 3.9.0：`QuickJSContext.interrupt()`（原生中断）

- **跨线程安全强制中止 JS 执行**：经 `JS_SetInterruptHandler` 在**执行线程自身**周期性检查中断标志，返回非 0 即中止当前 `evaluate`/`call`（一次性语义，自清标志）——让挂死死循环的插件线程"杀得掉"且上下文由其自身销毁（配合上方强杀路径修复）；四平台原生库经 CI 构建发布（主仓库 `v3.9.0`）

### 任务执行器审计修复：30 项（`bb4ddcd`）

- **Folia 与 Paper 行为对齐**（此前按家族复制实现时的契约漂移）：
  - 缺失实体语义：`entity.get`/`player.get`/`player.isOnline` 返回 `null`/`false`（此前 Folia dispatch 层一律报错）
  - 执行体实体解析回退玩家表（Folia `getEntity` 不含在线玩家）；`pdcHolder` 玩家回退——**Folia 玩家 PDC 全家族恢复**；`world.getBlock` 补 `x/y/z/world` 字段；`server.getMaterials` 改对象数组（此前与 getItems 相同）；`entity.teleport` 保留 yaw/pitch；`getCustomName` 空串；药水 `ambient` 默认 true + `icon` 参数；`getActivePotionEffects` 返回小写全字段结构；手持物品读回完整 meta；`world.spawnItem` 接受 item 对象；`server.getTps` 显式返回 null 字段（此前 Gson 丢弃成 `{}`）
  - inventory `close`/`destroy` 查看者关闭改按玩家 region 调度（此前 GLOBAL 线程跨 region 违规）；BossBar/自定义 Inventory 接入 InstanceRegistry（JS GC 自动回收）；`advancement.*` 强制 GLOBAL 路由（全局注册表 AsyncCatcher 约束）
- **Paper 侧**：`hasPermission` 兼容字符串与 `{node}` 对象（此前字符串形式报错）；`sendTitle` 走 MiniMessage 组件管道；`stopSound` 注册表解析 + 未知音效报错（此前静默 `stopAllSounds` 误停全部）；`setGamemode`/难度大小写不敏感；`removeItem` 返回未移除数量（此前恒 true）；setGameRule 按 JSON 类型显式转换；setBlock 未知材质明确报错；ItemStack 序列化往返补齐（color/potionEffects/skullOwner/attributeModifiers/hideTooltip/itemFlags 读回）
- **yeow-api**：事件 `player` 字段适配补全（inventoryClick/advancementDone/toggleSneak/toggleFlight/resourcePackStatus 此前漏包成 Player 对象）；异步 completer 真正等待 Promise 结果（此前立即返回空补全）；`call()` 错误携带 type/task/Java 堆栈；`setBorder` 补 centerX/centerZ；`removeItem` 类型改 `number`
- 批量任务错误对象形状统一（`{err, type, task}`）

### 文档结构优化

- **拆分**：`getting-started.md` 拆出 [权限与原生服务可信性](permissions.md)（安全主题）与 [运行时运维](operations.md)（`/yeow` 命令 + config.yml）；`package-author.md` 拆出 [封装 Service 的依赖包](package-service.md)（三种类型）
- **瘦身去重**：`specifications/README.md` 的任务执行器/事件/命令细节改为链接（与 task/index.md、event/index.md 重复）；`cli.md` 性能分析节并入 runtime-warning.md
- 入口更新：README/overview 文档地图、站点侧边栏、sitemap 同步三个新页面

## 2026-08-12

### Folia：调度器脚手架 + 运行时拆分收尾（`396e536`）

- **Folia 平台运行时雏形**：非阻塞调度器 + 区域驻留（调度循环借宿 region 线程）、让出/抢占迁移（热点跟随）、空闲 park 阻塞等待、物理时间预算（50ms 窗口）、in-flight 上限（默认 100）+ 5s 投递超时兜底、严格 H→N→L 取件 + 提交时自动降级
- **三函数契约**：调度器对任务类型零认知——`ownedHere` / `getScheduler` / `execute` 家族共享实现，目标 key 解析收敛于 `TargetKey`（新增任务类型只需实现对应分支）
- 事件桥懒注册 + 多 handler eventId 精确匹配；SpinPump 统一事件/补全自旋样板
- 关键修复：事件多 handler 越界与 latch 错位、finishCycle 丢失唤醒、迁移机制持续负载下失效、in-flight 泄漏（region 无 retired 回调）、过期驻留权不清理、runDelayed 毫秒/tick 单位错误（1.5s 停顿）、B 路径抢占缺失、config.yml 首次落盘失效
- 配置分层：Folia 专用参数移入 `folia:` section；文档新增 advanced/folia.md（环境约束/调度模型/迁移机制）

## 2026-08-11

### 运行时架构：core / paper 双模块拆分（`c44f1f4`）

- `yeow-runtime` 拆分为 `jvm/core`（平台无关引擎：QuickJS、消息桥、插件生命周期、权限、Service、Profile）+ `jvm/paper`（Paper 平台实现）——`PlatformHost` 平台桥接口成为唯一耦合面，为 Folia 等新平台铺路

### 协议层：instance id 不透明句柄（`82d8cb0`）

- JS 句柄（GUI/BossBar/Inventory）id 改为**不透明句柄**（每上下文随机种子，无业务前缀）——修复跨插件 id 冲突；版本 yeow-api 0.2.117 / create-yeow 0.2.127

### 调度修复（`8b0fb44` 等）

- 命令补全与 `permissionCheck` 自旋改用 `scheduler.drainAll()`——补全结果任务不再被 tick 预算饿死
- `permissionCheck` 超时对齐事件配置（默认 5s）

## 2026-08-10

### 调度器：事件自旋无预算排空（`c3cbcdb` / `ab3071a`）

- 事件派发等待期间排空调度器队列**不再受 tick 预算限制**——高负载下事件 `event.complete` 不再被饿死（此前会触发 5s 超时）
- `drainAll` 重构为单循环一轮一任务（HIGH→NORMAL→LOW）——新鲜高优先级任务不被低优先级积压饿死

## 2026-08-09

### 权限系统

- **`permissionCheck` 事件**（`4d3c5b3`）：`player.hasPermission` 任务与 Yeow 命令执行检查会触发该事件，handler 返回 `{allowed}` 决定结果——**覆盖 Bukkit 权限系统**，无处理时回退；仅限 Yeow 生态（不拦截其他 Java 插件）；多 handler 以最后返回者为准
- **`registerPermission({node, default: 'all'|'op'|'none'})` API**（`c2bd859`）；命令注册接受权限对象，`permissionCheck` 事件携带 `permission: {node, default}`；节点仍注册进 Bukkit（permissions.yml / LuckPerms 可管理）
- 命令权限默认值由 `none` 改为 **`op`**（`62e76ae`）

### CommandSender 类型重构（`b8b68e5`）

- **破坏性变更**：命令执行器的 `sender` 现在是**真正的 `Player` 对象**（`isPlayer: true` 时）或字符串 `'CONSOLE'`——`p.sender === 'CONSOLE'` 判断后即可直接用 `p.sender` 的 Player 方法（`sendMessage` 等）

### Java 插件集成 API（`8cc848d`）

- 其他 Java 插件可调用 Yeow 插件注册的服务：`requestService`（请求-响应）、`subscribeService`（订阅事件）——`depend: [Yeow]` + `Bukkit.getPluginManager().getPlugin("Yeow")` 即可；文档新增 `specifications/java-api.md`

### dev-server AI / headless 模式（`34b3980` 等）

- `--eula`（自动接受 EULA）/ `--timeout` / `--wait` / `--outfile` / `--keep`（PID 输出、加载检测、自动退出）——供 AI 代理自动化验证；`--eula` 自动接受修复、UTF-8 输出编码、退出流程加固

### 文档与模板

- `advanced.md` 拆分为 `advanced/`（7 篇：架构/调度器/事件/生命周期/通道/服务/运维）
- about.md
- 模板命令注册示例：`sender` 先判 CONSOLE 再收窄为 Player

## 2026-08-08

### 文本与 Message 对象

- **Message 对象（可翻译组件）**（`ae9878f` 等）：`sendMessage` / `sendActionBar` / `broadcast` 支持 `{key, args}` 或 `{text}` 载荷——key 本地化 + text 纯文本兜底同时传递；`playerDeath.deathMessage` 直接为 Message 对象（跨版本读取修复：Paper `deathMessage()` Component 优先，回退 `getDeathMessage()`）；`playerAdvancementDone` 新增 `title` / `description` Message 字段
- **文本转义规则**（`7352ac0` 等）：`\n` 等字面反斜杠序列在文本管线中保留（不再被误转成换行）——只有真实控制字符 / MiniMessage 标签才生效；`\\n` 保持字面量；文档新增 Text & MiniMessage 章节

### Worker API（虚拟插件）（`1ea380c` 等）

- `createWorker` 创建独立线程 + 独立 QuickJS 上下文的执行单元：`load` / `unload` / `reload`、双向 `postMessage`；共享主插件数据目录与权限；**不能销毁只能卸载**（句柄保留可重新 load）；禁嵌套 Worker
- 接入全链路：调度器（独立队列统计/purge）、事件/命令/Service 以注册名登记、Profile 标记虚拟插件、`/yeow` 管理命令不覆盖
- 构建：`yeow.config.json` 的 `dev.worker` 声明 Worker 打包（先打包 Worker 再打包主插件）；dev 热重载 + source-map 错误按 origin 定位

### HTTP / yeow-utils

- **http 响应支持 `bodyBase64`**（`a449efc`）：二进制响应（资源包等）无需 base64 中转
- **createServer**（yeow-utils）：对象返回值自动 JSON 序列化（`738b1fa`）；洋葱模型中间件 `use`/`next` + 静态文件 `mount(dir, prefix)`（路径穿越防护 + MIME 推断）（`4336069`）；`mountAssets` 直接从 zip 服务打包资源（`dd1599c`）；类型化二进制响应（`8b380b9`）
- **破坏性修复**：异步 fs/assets/http 回调现在投递**对象**而非 JSON 字符串（`8ad0958`）——与同步调用 `JSON.parse` 语义一致

### 其他 API

- `Player.performCommand`：以玩家身份执行命令（`ab39d73`）
- `sendResourcePack` 的 `prompt` 接受 Message 对象（`eace762`）
- **`env` 通道 + `getEnv()`**（`796b636` / `85b000a`）：cpus / memory / arch / minecraftVersion / Yeow 版本 / epoch 微秒时间戳（移除原 `now` 通道）

### 文档站与 AI 工作流

- **站点地图**（`sitemap.md`，AI / Vibe-Coding 友好：全部页面标题 + 摘要 + URL）（`7e638cd`）
- **docs.zip**：构建时产出全量 Markdown 压缩包（`/v1/docs.zip`），模板内置 sitemap.md + AGENTS.md 供 AI 代理查阅（`b02c807`）
- **AI 代理启动指南**（`/ai-agent`）+ 强烈推荐 TypeScript（AI 辅助编码场景）（`69264cf` / `a3307ea`）
- ItemStack 文档章节（纯数据快照语义）+ 侧边栏分组（`f9e4d48`）












