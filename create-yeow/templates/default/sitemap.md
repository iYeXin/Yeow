# 站点地图（Sitemap）

> 面向 **Vibe Coding / AI 查阅**：本站全部页面的标题 + 摘要 + 绝对 URL。站点根 `https://cn.yexin.wiki/yeow/v1`。
> Markdown 源位于仓库 `yeow-doc-website/docs/cn/`；本地预览：`yeow-doc-website` 下 `npm run dev`。

## 指南（根）

| 页面                    | URL                                                   | 摘要                                                                                                                                                |
| ----------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 概览                    | `https://cn.yexin.wiki/yeow/v1/overview`              | 项目总览：用 TypeScript 写 Paper 插件（QuickJS 引擎，每插件独立线程）。按角色（初学者/开发者/服主/平台实现者）的文档入口导引 + 关键概念速览         |
| AI 辅助启动指南         | `https://cn.yexin.wiki/yeow/v1/ai-agent`              | 面向 AI 代理 / Vibe Coding：Yeow 项目简介、启动命令（`--ts`）、下一步、文档查阅策略（站点地图/docs.zip/Harness 用法）                               |
| 快速开始                | `https://cn.yexin.wiki/yeow/v1/getting-started`       | 从零开始：`npm create yeow` 建项目 → `npm run dev` 开发（热重载）→ `npm run build` 构建 → 部署方式。含插件示例（/back 传送）、异步/同步约定         |
| 环境能力                | `https://cn.yexin.wiki/yeow/v1/environment`           | 运行时环境速览：全局能力（$send/fetch/TextEncoder/TextDecoder/performance/定时器）、线程与异步模型、与浏览器/Node 环境的差异、性能建议                          |
| CLI 参考                | `https://cn.yexin.wiki/yeow/v1/cli`                   | create-yeow 脚手架与 dev-server 的命令行用法：交互式/非交互创建、开发服务器参数（-y/--stop）、构建脚本、调试体验（source-map 错误定位与异步调用链） |
| 测试工具                | `https://cn.yexin.wiki/yeow/v1/testing`               | 测试工具与流程：CLI（手动模拟与快速反馈）、SDK（程序化测试代码）、HTTP API（外部接入）；服务器夹具、运行时测试桥、插件测试钩子与 AI 辅助开发 |
| 构建与分发              | `https://cn.yexin.wiki/yeow/v1/distribution`          | 两种产物：标准 Paper JAR（plugins/）与平台无关 .yeow.zip（plugins/Yeow/ 自动扫描或 /yeow install）；分发建议与 Modrinth 发布                        |
| 权限与原生服务可信性    | `https://cn.yexin.wiki/yeow/v1/permissions`           | 统一门控的敏感权限声明（默认拒绝表/通配规则/computedPermissions）、原生服务强制 SHA-256 声明（构建/加载/注册三层）与不可信警告开关                                              |
| 运行时运维              | `https://cn.yexin.wiki/yeow/v1/operations`            | 服主视角：/yeow 管理命令全集、运行时配置（config.yml 含 Folia 节）、部署形态速查                                                                    |
| 运行时警告              | `https://cn.yexin.wiki/yeow/v1/runtime-warning`       | 预警引擎：heartbeat.timeout / event.slow / plugin.hung / budget.congested 等告警的触发条件、含义与解决方案；配置阈值；动态扩容机制                  |
| 进阶知识                | `https://cn.yexin.wiki/yeow/v1/advanced`              | 进阶索引：架构/调度器/事件/生命周期/通道/服务/Folia/关于；告警与运维指向根级文档                                                                    |
| 进阶 · 架构与线程模型   | `https://cn.yexin.wiki/yeow/v1/advanced/architecture` | 包结构、启动流程、线程模型、插件实体抽象、Worker（虚拟插件）、定时器资源管理、平台无关性、开发模式错误回显                                          |
| 进阶 · 调度器与任务     | `https://cn.yexin.wiki/yeow/v1/advanced/scheduler`    | 三级优先级调度器（时间片预算/自动降级/空闲自旋）、任务配置（TaskOptions）、全异步 API（`await` 自带让出）、调度器设计（队列/降级算法/空队自旋）             |
| 进阶 · 为什么移除同步 API | `https://cn.yexin.wiki/yeow/v1/advanced/sync-api-removal` | 决定与缘由：① 自旋执行任务解决了什么（事件期间操作游戏、交错死锁）与救不了什么（事件重入，含权限自等）；Folia 的任务回收与 L 方案的收益与代价（交错死锁回归、放弃 L 又要丢并发并多付 `ownedHere` 过滤成本）；② 它如何封死运行时演进空间（V8／调试路径、运行时可替换）；试过的手段与边界、「100ms 看门狗」被否决的原因、代价、规范入口与证据索引 |
| 进阶 · 事件与回调       | `https://cn.yexin.wiki/yeow/v1/advanced/events`       | 事件桥（EventBridge）：并发/串行、事件数据、处理器操作与模式选择、事件重入死锁                                                                      |
| 进阶 · 生命周期与热重载 | `https://cn.yexin.wiki/yeow/v1/advanced/lifecycle`    | onInit/onLoad/onUnload、统一回调系统、热重载（强杀机制：原生中断 + 实体重建）、生产 /yeow reload/unload                                             |
| 进阶 · 环境能力与通道   | `https://cn.yexin.wiki/yeow/v1/advanced/channels`     | $send 封装（底层桥 $_send 为内部实现，闭包持有不外露）、各消息通道说明（运行时配置指向 /operations）                                                |
| 进阶 · 服务机制         | `https://cn.yexin.wiki/yeow/v1/advanced/service`      | Plugin Service（插件间通信）与 Native Service（原生扩展）的机制（API 用法见 /api/service）                                                          |
| 进阶 · Folia 支持       | `https://cn.yexin.wiki/yeow/v1/advanced/folia`        | Folia 深度适配：区域驻留调度器、热点迁移、预算控制、非阻塞投递、任务路由（TargetKey）                                                              |
| 关于 Yeow               | `https://cn.yexin.wiki/yeow/v1/advanced/about`        | 关于 Yeow                                                                                                                                           |
| 编写依赖包              | `https://cn.yexin.wiki/yeow/v1/package-author`        | 将共享逻辑与资源封装为 npm 依赖包：assets 命名空间、依赖项识别、构建自动处理（多副本共存/权限合并/native 清单）                                     |
| 封装 Service 的依赖包   | `https://cn.yexin.wiki/yeow/v1/package-service`       | 依赖包中封装 Service 的三种类型：SDK 调用封装 / JS 服务（全局唯一+降级）/ 原生服务（子进程），与"JS 门面 + 原生引擎"组合模式                        |
| 路线图                  | `https://cn.yexin.wiki/yeow/v1/todo`                  | v1 方向性规划：API/事件覆盖、调试工具、Folia 支持；Worker API 已实现                                                                                |
| 索引（README）          | `https://cn.yexin.wiki/yeow/v1/`                      | 文档首页：快速上手命令、为什么用 Yeow（工程化/线程分离/平台无关/原生扩展）、对比表、文档与工具链索引                                                |
| 更新日志                | `https://cn.yexin.wiki/yeow/v1/changelog`             | 按日期的更新记录（2026-08-08 起）                                                                                                                   |

## API 参考（/v1/api/）

| 页面        | URL                                             | 摘要                                                                                                                                                                             |
| ----------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API 索引    | `https://cn.yexin.wiki/yeow/v1/api/`            | 全部 API 模块的分组索引                                                                                                                                                          |
| 跨平台兼容与三档规范 | `https://cn.yexin.wiki/yeow/v1/api/compatibility` | 插件开发者视角的三档规范：Core 即写即跑、Standard 允许近似、Extension 必须 `supports()` 探测；值域/文本/事件字段的跨平台避坑、已知近似与常见问题 |
| Player      | `https://cn.yexin.wiki/yeow/v1/api/player`      | 玩家：属性（血量/饥饿/经验/飞行等）、位置、消息（Message 对象）、Title/ActionBar、音效、资源包、传送、权限、`performCommand`、手持物品（ItemStack 快照）                         |
| Server      | `https://cn.yexin.wiki/yeow/v1/api/server`      | 服务器级：广播、MOTD（setMotd 全局默认，⚠ 写入 server.properties 持久化）、serverPing 事件回写（按次覆盖 motd/icon/人数，不持久化）、版本、TPS、最大玩家数                                                                  |
| Env         | `https://cn.yexin.wiki/yeow/v1/api/env`         | 运行时环境信息（**纯本地读取**，静态快照）：CPU 核心数、内存、系统架构、Minecraft 版本、Yeow 运行时信息、插件数据目录（**不含时间戳**；需要时间用 `Date.now()`/`performance.now()`） |
| Permission  | `https://cn.yexin.wiki/yeow/v1/api/permission`  | 权限：`registerPermission`（default: all/op/none）、命令权限、检查流程、`onPermissionCheck` Yeow 生态权限检查器（请求/响应，独立于事件；优先级/触发范围/无限循环提醒）、Paper 兼容（permissions.yml/LuckPerms） |
| World       | `https://cn.yexin.wiki/yeow/v1/api/world`       | 世界：时间/天气/难度/规则、方块（getBlock/setBlock，Block 对象）、区块、光照、生物群系、实体查询、掉落/闪电/爆炸/生成                                                            |
| Chunk       | `https://cn.yexin.wiki/yeow/v1/api/chunk`       | 区块快照（进阶性能工具）：3D 完整快照与 2D 顶部快照（short[] base64 零拷贝视图 + 方块索引映射）                                                                                  |
| Location    | `https://cn.yexin.wiki/yeow/v1/api/location`    | 坐标与朝向：x/y/z/yaw/pitch/world                                                                                                                                                |
| Block       | `https://cn.yexin.wiki/yeow/v1/api/block`       | 统一方块概念：数据描述符（type/state）+ 可选 location；静态数据语义（快照）；材料级判断委托 Material；breakNaturally 需 location                                                 |
| Material    | `https://cn.yexin.wiki/yeow/v1/api/material`    | 材料注册表查询（getMaterials/getBlocks/getItems）+ 材料级静态判断对象（isSolid/isAir，不依赖坐标/状态）                                                                          |
| Entity      | `https://cn.yexin.wiki/yeow/v1/api/entity`      | 实体：类型/名称/位置、发光/无敌/静默/重力、乘客/载具、碰撞盒、生命值；LivingEntity                                                                                               |
| Potion      | `https://cn.yexin.wiki/yeow/v1/api/potion`      | 药水效果：添加/移除/清除/查询（类型、时长、等级）                                                                                                                                |
| Particle    | `https://cn.yexin.wiki/yeow/v1/api/particle`    | 粒子生成：类型、位置、数量、偏移、颜色/方块/物品粒子                                                                                                                             |
| Inventory   | `https://cn.yexin.wiki/yeow/v1/api/inventory`   | 统一容器：玩家物品栏 / 容器方块（Chest 等）/ 自定义 Inventory（对象式 API，点击关闭事件携带 inventoryId）                                                                        |
| BossBar     | `https://cn.yexin.wiki/yeow/v1/api/bossbar`     | 血条：标题/进度/颜色/样式/可见性、玩家绑定、Flag                                                                                                                                 |
| Scoreboard  | `https://cn.yexin.wiki/yeow/v1/api/scoreboard`  | 计分板：Board、目标（显示槽位/分数）、队伍（前后缀/颜色/选项/成员）                                                                                                              |
| Advancement | `https://cn.yexin.wiki/yeow/v1/api/advancement` | 进度：授予/撤销、进度查询、判据授予/撤销                                                                                                                                         |
| Recipe      | `https://cn.yexin.wiki/yeow/v1/api/recipe`      | 配方：有序/无序合成、熔炉/高炉/烟熏/营火；添加/移除/按产物查询                                                                                                                   |
| Event       | `https://cn.yexin.wiki/yeow/v1/api/event`       | 事件 API：`event.on`（默认，等待处理）/`event.manual`（异步决定）/`event.subscribe`（只读、不阻塞）/`eventOff`，回写机制、全事件字段表、消息（Message 对象）                                                                                   |
| Command     | `https://cn.yexin.wiki/yeow/v1/api/command`     | 命令注册 + Tab 补全（含 yeow-command 重载式命令 Command.create 与模式化参数）                                                                                                    |
| ItemStack   | `https://cn.yexin.wiki/yeow/v1/api/item`        | 物品纯数据描述符：type/amount/meta（显示名/附魔/耐久/染色/药水/头颅/属性修饰符）；构造工具（create/clone/equals）；值语义（快照，不绑定真实物品）                                |
| Service     | `https://cn.yexin.wiki/yeow/v1/api/service`     | 插件间服务（OOP Service 对象：registerService/getService/hasService/request/subscribe/publish/unregister）与原生服务（registerNativeService，spawn 子进程 + TCP 通信）                                                              |
| HTTP        | `https://cn.yexin.wiki/yeow/v1/api/http`        | 底层 HTTP 客户端：`request`（异步，请求/响应体二进制与 fs 同语义、encoding/timeout 可选）、全局 `fetch`（text/json 按需解码 + base64/bytes）                                     |
| HTTP Server | `https://cn.yexin.wiki/yeow/v1/api/http-server` | 高层 `createServer`（yeow-server）：洋葱中间件、路由、mount/mountAssets 静态挂载、二进制响应（Uint8Array/encoding）、返回对象自动 JSON、资源包下载闭环                           |
| Worker      | `https://cn.yexin.wiki/yeow/v1/api/worker`      | 虚拟插件（独立线程）：createWorker（仅注册，可声明 permissions.allow/deny）/load/unload/destroy/reload、双向 postMessage、Worker 侧 onMessage/postMessage；默认继承主插件权限（allow 不可提权）、禁嵌套、/yeow 不覆盖                      |
| FS          | `https://cn.yexin.wiki/yeow/v1/api/fs`          | 文件系统：plugin/server/outer 三级（路径安全）、读写/追加/二进制、目录操作、systemPaths、path 工具                                                                               |
| Assets      | `https://cn.yexin.wiki/yeow/v1/api/assets`      | 打包资源：`getAssetsPath`（yeow-dev，构建期注入命名空间）+ 读取/解压（单文件与目录）                                                                                             |
| PDC         | `https://cn.yexin.wiki/yeow/v1/api/pdc`         | 持久数据容器：JSON 自动序列化、全量读取、插件命名空间（跨插件不冲突）、Player/Block 实例方法                                                                                     |
| Util        | `https://cn.yexin.wiki/yeow/v1/api/util`        | 数据工具：gzip 压缩/解压、UTF-8 ↔ 字节转换（含分块流式 Gzip）                                                                                                                    |
| Log         | `https://cn.yexin.wiki/yeow/v1/api/log`         | 日志：`log`/`Logger`/`console`（自动插件名前缀）                                                                                                                                 |
| Text        | `https://cn.yexin.wiki/yeow/v1/api/text`        | 文本与 MiniMessage：标记语法、转义规则（真实换行 vs 字面 `\n`）、Message 对象（可翻译组件 {key,args,text}）                                                                      |

## 平台规范（/v1/specifications/）

| 页面           | URL                                                            | 摘要                                                                                                                                                                                                                                                                             |
| -------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 规范总览       | `https://cn.yexin.wiki/yeow/v1/specifications/`                | 协议层总纲：包结构（yeow.json/.yeow/main.js/assets）、加载流程、权限模型、运行时架构、任务执行器、事件/命令桥、Native Service、合格运行时检查清单                                                                                                                                |
| 三档规范       | `https://cn.yexin.wiki/yeow/v1/specifications/tiers`         | 核心（MUST）/ 标准（SHOULD）/ 扩展（MAY）三档定义、判定标准、硬规则与支持度模型 |
| 核心规范清单   | `https://cn.yexin.wiki/yeow/v1/specifications/core`          | 核心档全量清单（任务/事件/值域/文本/格式）——新平台实现与验收的最小目标 |
| 能力矩阵       | `https://cn.yexin.wiki/yeow/v1/specifications/capability-matrix` | 参考运行时能力矩阵（Paper/Folia/NeoForge × 档位），从实现源码生成 |
| 值域附录       | `https://cn.yexin.wiki/yeow/v1/specifications/values`          | 值域三档化：格式规则 R1-R5、核心/标准/扩展固定枚举、版本变迁域；核心值域不含 Paper 专有枚举 |
| V1 前规划     | `https://cn.yexin.wiki/yeow/v1/specifications/v1-pre/` | V1 冻结前的候选池（**不实现**）：事件取消语义分层、载荷中立化、候补事件/任务、能力矩阵元数据；明确 V1 前不新增条目 |
| 运行时环境标准 | `https://cn.yexin.wiki/yeow/v1/specifications/runtime/`        | JS 环境：语言标准（ES2025+SecU8）、回调系统（cb 语义）、事件循环、卸载与强制终止（含示例流程）、通道总览与权限、全局变量（$send/$dev/fetch/timers/performance）                                                                                                                                                            |
| 原生服务       | `https://cn.yexin.wiki/yeow/v1/specifications/native-service/` | 原生子进程协议：平台选择（仅单文件）、强制 SHA-256 声明、提取、TCP 帧协议（header JSON + raw body，ready/request/response/publish）                                                                                                                                                                                                  |

### 消息通道（/v1/specifications/message/）

| 页面      | URL                                                              | 摘要                                                                                                                                |
| --------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 通道总览  | `https://cn.yexin.wiki/yeow/v1/specifications/message/`          | 全部通道索引（task/timer/fs/http/assets/lifecycle/log/env/debug/service/util/worker）+ 通用通道说明                                 |
| Task      | `https://cn.yexin.wiki/yeow/v1/specifications/message/task`      | task 通道：游戏任务请求/响应格式、同步 vs 异步（cb）、错误格式                                                                      |
| Timer     | `https://cn.yexin.wiki/yeow/v1/specifications/message/timer`     | 定时器通道：timeout/interval 消息格式                                                                                               |
| FS        | `https://cn.yexin.wiki/yeow/v1/specifications/message/fs`        | fs 通道：plugin/server/outer 三级、各操作（读写/删除/列出/base64/systemPaths）请求格式与路径规则                                    |
| HTTP      | `https://cn.yexin.wiki/yeow/v1/specifications/message/http`      | http 通道：listen/respond（body + encoding 二进制）/close/request/requestAsync 消息格式                                             |
| Assets    | `https://cn.yexin.wiki/yeow/v1/specifications/message/assets`    | assets 通道：read/readBase64/extract/extractDir 消息格式（命名空间路径）                                                            |
| Service   | `https://cn.yexin.wiki/yeow/v1/specifications/message/service`   | service 通道：注册（plugin/native）、查询/卸载、请求、订阅/发布、原生 terminate 回调                                                           |
| Log       | `https://cn.yexin.wiki/yeow/v1/specifications/message/log`       | log 通道：日志消息格式                                                                                                              |
| Lifecycle | `https://cn.yexin.wiki/yeow/v1/specifications/message/lifecycle` | lifecycle 通道：unloadDone 确认、gc-collect 资源回收                                                                                |
| Debug     | `https://cn.yexin.wiki/yeow/v1/specifications/message/debug`     | debug 通道：report 上报（jserror / warning）、ping-pong 心跳                                                                                    |
| Util      | `https://cn.yexin.wiki/yeow/v1/specifications/message/util`      | util 通道：gzip 压缩/解压（一次性与流式分块）、UTF-8 ↔ 字节转换（encode.utf8/decode.utf8）                                          |
| Worker    | `https://cn.yexin.wiki/yeow/v1/specifications/message/worker`    | worker 通道：create（仅注册，可带 permissions）/load/unload/destroy/post/reload/postToMain 消息格式、生命周期、origin 错误字段、约束（禁嵌套/共享数据与资源/权限可收紧） |

### 任务类型（/v1/specifications/task/）

| 页面         | URL                                                               | 摘要                                                                                                                        |
| ------------ | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 任务总览     | `https://cn.yexin.wiki/yeow/v1/specifications/task/`              | 全部 task 类型索引与请求/返回约定                                                                                           |
| Player       | `https://cn.yexin.wiki/yeow/v1/specifications/task/player`        | player.* 任务：属性/位置/消息（Message 对象格式）/Title/音效/资源包/传送/权限/手持物品                                      |
| Server       | `https://cn.yexin.wiki/yeow/v1/specifications/task/server`        | server.* 任务：广播（Message）、MOTD、版本、TPS、最大玩家数；Material 查询                                                  |
| World        | `https://cn.yexin.wiki/yeow/v1/specifications/task/world`         | world.* 任务：时间/天气/方块（BlockData 状态）/区块/光照/生物群系/实体/爆炸/生成；block.breakNaturally、material.* 静态判断 |
| Entity       | `https://cn.yexin.wiki/yeow/v1/specifications/task/entity`        | entity.* 任务：类型/名称/属性/位置/碰撞盒/生命值/药水效果                                                                   |
| Scoreboard   | `https://cn.yexin.wiki/yeow/v1/specifications/task/scoreboard`    | scoreboard.* 任务：Board/Objective/Score/Team 全操作                                                                        |
| Recipe       | `https://cn.yexin.wiki/yeow/v1/specifications/task/recipe`        | recipe.* 任务：配方定义（shaped/shapeless/熔炉系）与添加/移除                                                               |
| PDC          | `https://cn.yexin.wiki/yeow/v1/specifications/task/pdc`           | pdc.* 任务：实体/方块持久键值数据                                                                                           |
| Inventory    | `https://cn.yexin.wiki/yeow/v1/specifications/task/inventory-gui` | inventory.* 任务（统一三寻址：玩家/容器方块/自定义）：内容操作、生命周期、ItemStack 完整格式                                |
| Command      | `https://cn.yexin.wiki/yeow/v1/specifications/task/command`       | command.* 任务：注册/执行/补全（回调协议）                                                                                  |
| Event System | `https://cn.yexin.wiki/yeow/v1/specifications/task/event-system`  | event.* 任务：subscribe/unsubscribe/complete（eventId 匹配）；并发/串行模式                                                 |
| Advancement  | `https://cn.yexin.wiki/yeow/v1/specifications/task/advancement`   | advancement.* 任务：授予/撤销/进度查询/判据                                                                                 |
| BossBar      | `https://cn.yexin.wiki/yeow/v1/specifications/task/bossbar`       | bossbar.* 任务：创建/销毁/标题/进度/样式/玩家                                                                               |

### 事件（/v1/specifications/event/）

| 页面           | URL                                                                   | 摘要                                                                                                                             |
| -------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 事件总览       | `https://cn.yexin.wiki/yeow/v1/specifications/event/`                 | 全部事件类型索引                                                                                                                 |
| Player 事件    | `https://cn.yexin.wiki/yeow/v1/specifications/event/player-events`    | 玩家事件字段：加入/退出/聊天/移动/交互/死亡（Message 对象）/重生/掉落/拾取/桶/经验/等级/游戏模式/进度/潜行/飞行/传送/进食/资源包 |
| Entity 事件    | `https://cn.yexin.wiki/yeow/v1/specifications/event/entity-events`    | 实体事件字段：伤害/死亡/生成/爆炸/回血/目标/弹射物                                                                               |
| Block 事件     | `https://cn.yexin.wiki/yeow/v1/specifications/event/block-events`     | 方块事件字段：破坏/放置/消退/生长/蔓延/爆炸                                                                                      |
| Inventory 事件 | `https://cn.yexin.wiki/yeow/v1/specifications/event/inventory-events` | 背包事件字段：打开/关闭/点击（槽位/按键/动作）                                                                                   |
| Server 事件    | `https://cn.yexin.wiki/yeow/v1/specifications/event/server-events`    | 服务器事件：serverPing（回写 motd/icon/maxPlayers/numPlayers）、serverCommand、资源包状态                                        |

## 侧边栏导航结构

```
顶部导航：指南 · API · 进阶 · 分发 · 包开发 · 规范 · 路线图 · 下载运行时（外链 Hangar）
开始：概览 · 快速开始 · 环境能力 · AI 启动指南 · CLI 参考 · 构建与分发 · 权限与原生服务可信性 · 运行时运维 · 运行时警告 · 更新日志 · 路线图 · 站点地图
API 参考：API 索引 → 玩家与服务器(Player/Server/Env/Permission) · 世界与方块(World/Chunk/Location/Block/Material) · 实体(Entity/Potion/Particle) · 交互界面(Inventory/BossBar/Scoreboard/Advancement/Recipe) · 事件与命令(Event/Command) · 物品(ItemStack) · 服务与网络(Service/HTTP/HTTP Server) · 多线程(Worker) · 文件与数据(FS/Assets/PDC/Util) · 文本(Text) · Log
进阶（默认折叠）：进阶索引 · 架构与线程模型 · 调度器与任务 · Folia 支持 · 事件与回调 · 生命周期与热重载 · 环境能力与通道 · 服务机制 · 关于 Yeow
依赖包开发：编写依赖包 · 封装 Service 的依赖包
平台规范（默认折叠）：规范总览 · 三档规范 · 核心规范清单 · 能力矩阵 · 值域附录 → 消息通道(12) · 任务类型(13) · 事件(6) · 环境(2)
```
