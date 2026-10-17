# 更新日志

> 从 2026-08-08 开始记录。**简短版本**：每日条目一览（相邻日期合并为「日期区间」）。详细版本见仓库根目录 `changelog.md`。

---

## 2026-10-17

> 测试套件：多版本矩阵并行 + 假客户端载荷。**审计修复**：运行时缺陷、跨语言一致性校验与仓库级 CI、工具链健壮性（详见仓库根 `changelog.md`）。

- **移除同步 API（0.8.0，破坏性）**：API 层不再有任何同步入口——删除 **127 个 `*Sync` 名字 / 140 处声明**、**81 个访问器**（仅留 `Player.inventory`、`BossBar.handle`）、`callBatch` 与 `call` 导出；补齐异步 API（`world` 的时间/天气/雷暴/难度/出生点共 10 项、`Player.getName()`、`isOp()`/`isFlying()` 等去掉 `Async` 后缀）；新增只读快照 `player.snap()` / `entity.snap()` / `world.snap()`；控制面可等待（`registerCommand`/`registerPermission` 返回 `Promise`、`eventWatch` 返回带 `ready` 的订阅句柄）；`http.listen` 改 `Promise`
- **JS 侧成为纯消息通道（验收不变量）**：任何公开 API 都不读取 `$send` 的返回值——`getEnv()` 改为本地读取（运行时注入 `__env`）、`service` 的注册/查询改 `cb` 回投、`worker`/`http` 发送不再取返回值；`consistency` 静态守护「`$send` 只能作为语句出现」。因此把 `$send` 换成异步网络发送不改变任何 API 语义
- **`eventOn` 更名 `eventWatch`**：订阅用 `eventWatch`（只读、不等待），拦截用 `eventIntercept`——名字直说语义
- **权限检查抽离为独立通道**：`permissionCheck` 不是事件（无事件对象/不可取消/无观察者），已从事件体系移出——
  协议改为 `permission.subscribeCheck` / `permission.unsubscribeCheck` / `permission.complete`（`_checkId`），
  运行时新增 `PermissionBridge`（Paper）/ `FoliaPermissionBridge`，API 为 `onPermissionCheck(handler)`（**默认允许 async**）
- **事件注册拆成两种语义**：`eventWatch` = **订阅**（只读、运行时**不等待**，默认用法）；`eventIntercept` = **拦截**（可修改/取消、桥等待 `event.complete`）；协议 `event.subscribe` 增加 `mode: "watch"`；`permissionCheck` 强制走拦截
- **`getEnv()` 去掉 `timestamp`**（静态快照不混时间字段；需要时间用 `Date.now()`/`performance.now()`），`env` 通道与 `__env` 同步移除
- **验证**：Paper `139/0`（新增 async 权限检查断言）；Folia `133/6`（6 项均为已知项：`scoreboard`、`player-teleport-event` 平台差异 + 4 个依赖 `/yeow` 管理命令的探针）；12 行矩阵 Paper `135/0`（1.18.2/1.21.1/1.21.4）、`132/1`（1.19.4/1.20.4）、`134/1`（1.21.8/26.1.2），Folia `126/7`–`129/6`
- **文档**：`api/event`（订阅 vs 拦截）、`api/player|entity|world|env`（字段改方法、快照）、`advanced/{scheduler,folia,events}`（同步章节改为历史 + 内部机制）、`specifications/{event,runtime}`（`mode` 字段 / `__env` / 纯消息通道）；`advanced/sync-api-removal` 状态改为**已落地**

- **矩阵并行**：`--matrix-jobs=<N>` 逐 (平台, 版本) 行并行（构建集中在一次串行 `--build-only`，各行以 `--no-build` + 独立端口启动；运行锁按 (平台, 版本) 粒度）——整张矩阵 12 行 **2.1 分钟**

- **假客户端**：聊天 / 命令载荷按版本协议构造；`chat_message.acknowledged` 为 3 字节 buffer；适配器始终写入 `server-port`

- **矩阵结果**（实测，统一口径 **通过 / 未通过**）：Paper — 1.18.2 `138/0`；1.19.4 / 1.20.4 `135/1`；1.21.1 `138/0`；1.21.4 `138/0`；1.21.8 `137/1`；26.1.2 `137/1`。Folia — 1.19.4 / 1.20.4 `129/7`；1.21.4 `132/6`；1.21.8 `131/7`。未通过项：Folia 平台差异（`scoreboard`、`player-teleport-event`）、`entity-target-event`（1.19.4 / 1.20.4）、`client-sneak-event`（1.21.8 / 26.1.2）、不可测项 `client-player-command`

- **运行时缺陷修复**：Worker 的 `lifecycle:gc-collect` 曾把句柄回收帧当卸载信号（Worker 一旦有 JS 句柄被 GC 即静默失效）；热重载后 HTTP 挂起清扫失效（从不 `respond` 的请求永不超时）；卸载插件会误删其它插件的**同名命令**；并发 Tab 补全的等待键互相覆盖（先到者超时、后到者拿到别人的结果）；重载路径在非主线程调用宿主结构；`mainTickPump` 缺顶层保护（一次异常即让全部游戏任务停摆）

- **测试与 CI**：新增跨语言一致性校验（事件键 / 任务类型 / 可回写字段 / 版本同构 / 模板 sitemap，挂在 `quickjs` 层）与仓库级 CI（consistency / typescript / java / e2e-paper）；新增控制台指令通道、重载探针、HTTP 清扫探针、跨插件同名命令注销探针；`console.*` 与 `log.*` 两条日志路径分别核验；e2e 运行时 jar 解析收紧（此前"回退模板 assets"会拿到空骨架 jar）

- **工具链**：下载原子落盘 + 流错误 + 超时；套件超时前置、停止兜底（不再产生孤儿 JVM）；模板构建用本地 typescript；dev-server 退出码如实、Paper 下载迁 Fill API v3、排除 JBR、`dev.memory`/`java` 配置落地

- **文档口径**：Java 编译目标统一为 17（`yeow-tools` 为 21）；`changelog` 重复段合并；`numPlayers` 平台说明修正；`yeow-api` 事件接口只读字段标 `readonly`

- **新增[进阶 · 为什么移除同步 API](advanced/sync-api-removal.md)**（cn + en）：记录"API 层面移除全部同步入口"的决定与缘由——自旋执行任务的基础机制（它**不是**同步 API 的兜底，而是"事件处理期间操作游戏"的前提，异步同样依赖）、交错死锁为何能被兜住、事件重入为何难以处理、Folia 任务回收的 L 方案收益与代价、试过的手段与边界（含"100ms 看门狗"被否决）、第二类缘由（封死 V8 / 调试 / 运行时可替换这条演进路径）、代价与逃生门

- **同步 API 决策落地为文档一致性**：`advanced/scheduler.md`（cn + en）中"少量调用同步 API 不会有问题""如果必须使用同步 API 就分片"已标注不再成立并指向新页面，「手动分片」章节删除（全异步 API 下 `await` 本身就让出，不需要手动 `setTimeout(0)` 让出）；顺带修正两处事实错误（同步任务默认 `normal` 而非高优先级；事件字段赋值没有跨线程往返）

- **版本 0.7.0 → 0.8.0（开发线）**：版本同构 15 处整体升级（runtime pom ×4 / `yeow-template` ×2 / `yeow-api` / `create-yeow` / 模板依赖范围 / 桥 CHANGELOG / 构建脚本引用 / 三个资产 jar 名）；桥源码未变、按同一源码重建并重装；模板资产重命名为 `yeow-runtime-0.8.0.jar` / `yeow-runtime-folia-0.8.0.jar` / `yeow-template-0.8.0.jar`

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
