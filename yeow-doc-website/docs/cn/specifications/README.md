# 平台规范

> **本目录面向谁？** 面向希望**实现 Yeow 兼容运行时**的开发者（例如为其他平台编写运行时桥接）。描述了插件 JS 代码与运行时之间的**协议层**：包结构、加载流程、消息通道格式、task 类型、事件数据、Native Service 通信。

> **普通插件开发者无需阅读本目录。** 日常开发请使用 [API 参考](../api/README.md) —— yeow-api 已封装全部底层协议。
>
> **三档规范**：本目录条目按核心 / 标准 / 扩展分档，见 [三档规范](tiers.md)。所有 Yeow 运行时必须完整实现核心；标准应当尽可能实现；扩展可选。

---

## 目录结构

| 子目录                                    | 内容                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------- |
| [message](message/index.md)               | 非调度器通道（timer / fs / http / assets / service / debug 等）的消息格式 |
| [task](task/index.md)                     | 调度器任务类型清单（`player.get`、`world.setBlock` 等的请求/响应格式）    |
| [event](event/index.md)                   | 事件订阅机制与各类事件的数据字段                                          |
| [native-service](native-service/index.md) | Native Service 子进程协议（TCP 帧协议：header JSON + raw body）                                |
| [runtime](runtime/index.md)               | 运行时机制（JS 环境、回调系统、全局变量、事件循环）                       |
| [tiers.md](tiers.md)                      | **三档规范**：核心（MUST）/ 标准（SHOULD）/ 扩展（MAY）的定义、判定标准、硬规则与支持度模型 |
| [core.md](core.md)                        | **核心规范清单**（生成物）：核心任务/事件/值域/文本/格式的全量清单——新平台实现与验收的最小目标 |
| [capability-matrix.md](capability-matrix.md) | **能力矩阵**（生成物）：Paper / Folia / NeoForge 的任务与事件实现覆盖，按档位汇总 |
| [values.md](values.md)                    | **值域附录（三档）**：格式规则 R1-R5、核心/标准/扩展固定枚举、版本变迁域；核心值域不含平台专有枚举 |
| [v1-pre](v1-pre/index.md)               | V1 前的候选池与规划（**不实现**）：取消语义修订、载荷中立化、候补任务/事件、能力矩阵 |

---

## 协议概览

**JS → 运行时**：规范规定 `$send(channel, t, p)`——`payload` 为**纯 JS 对象**（运行时负责序列化传输）。`$_send`、底层通信格式（不限于 JSON）与消息循环均属**内部实现**，实现方可自行决策（见[内部实现边界](#内部实现边界)）。

**运行时 → JS**：回调投递格式（如 `$hm(t="cb", p="<callbackId>",r=<data>)`）由实现方定义，由 JS 端引导脚本分发。

**生命周期消息**：`INIT` / `LOAD` / `DISABLE` / `RELOAD`，由引导脚本处理。

详细格式见各子目录。

---

## 内部实现边界

Yeow 平台规范只约定**契约层面**的行为，以下内容**不属于规范约束**，实现方可自行决策：

- **`$_send`**：底层 JS→运行时的原始桥接函数，属于内部实现——规范只保证 `$send(channel, t, p)`（接收纯 JS 对象）的语义
- **通信格式**：JS 与运行时之间的传输格式**不限于 JSON**（如可采用二进制、结构化克隆等），实现方自决；规范中的示例均以 JSON 呈现
- **消息循环**：JS 侧的消息分发/事件循环机制属于内部实现（如阻塞等待、轮询、事件驱动），规范只要求语义正确（消息最终被处理、回调被投递、生命周期被触发）

> 插件代码**只能依赖** `$send` 及其返回值语义，不得依赖 `$_send`、消息循环时序或具体传输格式。

## Yeow 插件包结构

Yeow 插件是一个 **ZIP 压缩包**（部署到 Paper 系 时为 `.jar`，部署到插件目录时为 `.yeow.zip`，本质都是 ZIP），运行时只需按 ZIP 读取，**不依赖 Java 环境**。

```
my-plugin.jar / my-plugin.yeow.zip (ZIP)
├── yeow.json              ← 插件元信息 + 权限声明（必需）
├── .yeow/
│   ├── main.js            ← esbuild 打包的插件代码（IIFE 格式，生产构建）
│   └── dev.json           ← 开发模式信息（仅 dev 构建，见下）
├── assets/                ← 打包资源（按命名空间 id 分目录）
└── plugin.yml             ← 宿主平台元信息（Paper 系需要；`.yeow.zip` 与纯平台实现可忽略）
```

> **`.yeow.zip` 与 JAR 的行为完全一致**：运行时按同一套逻辑注册（读 `yeow.json` → 权限 → 代码 → 启动）。放入运行时数据目录（Paper 系官方实现为 `plugins/Yeow/`）会被自动扫描加载，也可通过 `/yeow load <path|name>` 手动加载（路径找不到时在 `plugins/Yeow/` 下按名匹配 `<name>-<version>.yeow.zip`）。同一插件名只允许一个实例，重复加载拒绝并警告。

### `yeow.json` — 插件元信息

```json
{
    "name": "my-plugin",
    "version": "1.0.0",
    "author": "",
    "description": "A Yeow plugin",
    "api": "1.18",
    "java": 21,
    "permissions": ["fs:server.*", "http:requestAsync", "service:registerNative"]
}
```

| 字段                  | 说明                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `name`                | 插件名（运行时注入 `__plugin.name`，同一插件名只允许一个实例）                           |
| `version`             | 版本（注入 `__plugin.version`）                                                          |
| `author`              | 作者（注入 `__plugin.author`）                                                           |
| `api` / `java`        | 宿主平台要求的 API/Java 版本（其他平台可忽略）                                           |
| `permissions`  | 开发者声明的权限（敏感节点，见下文[权限模型](#权限模型)）     |
| `computedPermissions` | 构建时计算的最终生效权限（合并 + 通配归一化）；运行时读取此字段（v0 阶段不兼容旧格式包） |
| `native` | 原生服务可信性声明（**强制**；仅单文件模式）：构建时合并主项目 + 依赖包并按各自命名空间计算 SHA-256，写入 `[{ "serviceId": "...", "files": [{ "<打包后路径>": "<sha256>" }, ...], "source": "..." }]` |

### `.yeow/main.js` — 插件代码

esbuild 打包的 **IIFE**（`"use strict"; (() => {...})()`），`bundle: true`，`target: esnext`。运行时不解析模块——直接 evaluate 整个文件即可。插件代码执行时注册回调（`onInit`/`onLoad`/`onUnload`、`_registerCallback` 等），不执行游戏操作。

### `.yeow/dev.json` — 开发模式（可选）

```json
{
    "name": "my-plugin",
    "codeFile": "/abs/path/to/dist/.dev/main.js",
    "assetsDir": "/abs/path/to/dist/.dev/.assets"
}
```

仅开发构建存在。运行时若检测到 dev.json，应：
- 从 `codeFile`（文件系统绝对路径）读取插件代码，而非 JAR 内 `.yeow/main.js`
- `assets` 资源从 `assetsDir`（文件系统目录）读取，而非 JAR 内

### `assets/` — 打包资源

构建时对每个依赖项（主项目与满足条件的 npm 包）的 `assets/` 目录分配一个**唯一命名空间 id**（8 位十六进制，非内容哈希），内容**原样**复制到 `assets/<id>/` 下——**文件不哈希改名**，`assets/` 内部（含跨目录）的相对引用永远有效。

JS 侧通过 `getAssetsPath()` 获取带命名空间的路径（如 `"assets/a1b2c3d4/icon.png"`）。运行时按该路径在 JAR 的 `assets/` 下查找即可，**不要**对路径做二次变换。

---

## 加载流程

运行时加载一个 Yeow 包的标准流程：

```
1. 读取 yeow.json          → 插件元信息（name/version/author）与权限声明
2. 同名检查                → 插件名已存在 → 拒绝加载并警告（任何加载途径）
3. 读取插件代码：
     有 .yeow/dev.json → 从 dev.json.codeFile 读（开发模式）
     否则              → 从 .yeow/main.js 读（生产）
4. 创建 JS 上下文（独立，插件间隔离）
5. 注入全局函数（见下文"JS 运行时注入"）
6. evaluate(引导脚本)      → 定义 $send、_registerCallback、console、$hm 等
7. evaluate(插件代码)      → 注册 onInit/onLoad/onUnload、命令、事件
8. 调用 `$hm("INIT", null, null)` → 触发 onInit 回调（不入队，先于一切消息）
9. 启动消息循环
10. 投递 `$hm("LOAD", null, null)` → 触发 onLoad 回调（此时游戏操作可用）
```

**加载来源**（行为一致，均走上述流程）：

- 模板 JAR 注册（宿主平台插件机制，如 Paper 系 `depend`）
- 数据目录自动扫描（`plugins/Yeow/*.yeow.zip`，启动时）
- 管理命令：`load <path|url>`（临时）、`install <url>`（下载并保存为标准格式到数据目录）、`update <url>`（替换同名旧包，旧包移入 `.backup/`）

> **`.yeow.zip` 优先**：管理命令以 `.yeow.zip` 为主要对象。同一插件名同时存在模板 JAR 与 `.yeow.zip` 时会产生冲突警告（重复加载被拒绝），需手动移除其一。

**加载消息**：插件加载成功时打印加载消息，内容含插件名、版本与**权限声明**。

## 权限模型

敏感消息节点**默认拒绝**，插件必须在 `yeow.json` 的 `computedPermissions` 中声明：

| 节点（可省略）           | 覆盖消息操作                                                              |
| ------------------------ | ------------------------------------------------------------------------- |
| `fs:server.*`            | fs 通道 `server` 前缀节点（服务器根目录，如 `fs:server.readFile`）；`fs:plugin.*` 节点（插件数据目录）**免声明，默认允许** |
| `fs:outer.*`             | fs 通道 `outer` 前缀节点（任意路径，如 `fs:outer.readFile`）              |
| `http:*`                 | http 通道全部操作（`request`/`requestAsync`/`listen`/`respond`/`close`）  |
| `service:registerNative` | service 通道的 `registerNative`（spawn 子进程）                           |

> `assets` 通道不设权限拦截：只读打包资源或解压到本插件数据目录内（目标强制限定）。

规则：

- **节点概念**：权限只按**消息节点**（`channel:node`）考虑。节点名中的段（如 `fs:plugin.readFile` 的 `plugin`、`task:player.get` 的 `player`）是业务/访问范围命名，**不是层级**，不参与权限匹配
- **节点匹配**：精确节点（`fs:server.readFile`）；**整组通配** `fs:server.*` 命中该前缀全部节点；**通道通配** `fs:*` 命中 fs 通道全部节点——构建时 `fs:*` 在 `computedPermissions` 中**自动展开**为 `fs:outer.*, fs:server.*`（语义等价）
- **默认允许**：上述默认拒绝节点之外的节点（如 `service:request`、`service:register`、`service:info`、`service:unregister`、`assets:read`、`fs:plugin.readFile`）无需声明
- **拒绝行为**：未声明调用返回错误 `Permission denied: <node>`。同步调用直接返回错误 JSON；异步调用（含 `cb`）通过回调投递 `{"err":"Permission denied: <node>"}`，JS 侧表现为 Promise reject
- **其他通道**（`task`/`timer`/`log`/`env`/`debug`/`lifecycle`）不受权限模型约束
- 权限在插件加载时读取并**固定**（运行时不可变更），加载消息中打印声明内容——打印时 `fs:*` 会**展开为 `fs:outer.*, fs:server.*`**（仅展示，便于服主理解影响范围；权限校验仍按原值 `fs:*`）

**`computedPermissions` 语义**：插件作者与依赖包在各自的 `yeow.config.json` 的 `permissions` 中声明；构建时合并（去重 + 通配归一化，`X:*` 覆盖 `X:...`、`X:段.*` 覆盖 `X:段.<op>`；`fs:*` 展开为 `fs:outer.*, fs:server.*`）写入 `yeow.json` 的 `computedPermissions`。运行时读取该字段。运行时只校验通配/节点匹配，无需理解节点命名段含义。

**生命周期消息语义**：

| 消息      | 触发时机                 | JS 端处理                                                             |
| --------- | ------------------------ | --------------------------------------------------------------------- |
| `INIT`    | 上下文就绪后、消息循环前 | 执行 `__yeowInitCbs`（此时调度器未启动，不可同步游戏操作）            |
| `LOAD`    | 调度器就绪后             | 执行 `__yeowLoadCbs`（可同步游戏操作）                                |
| `DISABLE` | 插件被禁用               | 执行 `__yeowUnloadCbs` → 收到 `unloadDone` 后关闭线程                 |
| `RELOAD`  | 热重载                   | 执行 `__yeowUnloadCbs` → 收到 `unloadDone` 后销毁旧上下文、加载新代码 |

---

## 运行时架构

一个合格的运行时包含以下组件：

```
┌────────────────────────────────────────────────────┐
│                    运行时 Runtime                    │
│                                                    │
│  ┌──────────────┐   ┌──────────────────────────┐  │
│  │ Plugin 1     │   │ Plugin 2                 │  │
│  │ JS 上下文    │   │ JS 上下文                │  │
│  │ + 消息循环    │   │ + 消息循环               │  │
│  └──────┬───────┘   └──────┬───────────────────┘  │
│         │                  │                      │
│  ┌──────┴──────────────────┴───────────────────┐  │
│  │ 调度器（可选但推荐）                          │  │
│  │ 三级队列 HIGH/NORMAL/LOW + 时间片预算         │  │
│  └──────┬──────────────────────────────────────┘  │
│         │                                         │
│  ┌──────┴──────────────────────────────────────┐  │
│  │ 执行器（task type → 宿主平台操作）            │  │
│  │ 事件桥（事件订阅/触发/完成）                  │  │
│  │ 命令桥（命令注册/执行/补全）                  │  │
│  │ 通道实现（fs/http/assets/service/timer...）   │  │
│  └─────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────┘
```

**线程模型**（推荐）：

| 线程                 | 职责                                                      |
| -------------------- | --------------------------------------------------------- |
| 主线程               | 调度器 tick（游戏任务串行执行）、事件/命令桥              |
| JS 线程（每插件）    | 插件代码 + 消息循环，直接处理 fs/http/assets 等非游戏操作 |
| 定时器线程（每插件） | setTimeout/setInterval 到期投递回调                       |
| IO 线程              | 异步 fs/http 操作                                         |

**关键原则**：JS 逻辑与游戏操作分离——插件代码不阻塞游戏主线程；游戏任务经调度器串行化，避免竞态。

---

## JS 运行时注入

在 evaluate 插件代码之前，运行时必须在 `globalThis` 注入以下内容（详见 [runtime 环境标准](runtime/index.md)）：

### 原生层注入（运行时的语言宿主实现）

| 全局                 | 签名                                                      | 说明                                                                             |
| -------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `__plugin`           | `{ name, version, author }`                               | 来自 yeow.json，只读                                                             |
| `$dev`               | `boolean`                                                 | 开发模式标记                                                                     |

> 原生层只需保证引导脚本能实现 `$send` 语义；底层桥接函数（如 `$_send`）属于**内部实现**，不在此列。

### 引导脚本层（运行时内置 JS 引导脚本）

运行时需内置一份引导脚本（`init.js` 的等价物），evaluate 插件代码**之前**执行，定义：

| 全局                                                            | 说明                                              |
| --------------------------------------------------------------- | ------------------------------------------------- |
| `$send(channel, t, p)`                                       | JS→运行时入口，接收**纯 JS 对象**（底层序列化由实现自决） |
| `_registerCallback(fn, opts?)` / `_unregisterCallback(id)`      | 回调注册表（核心异步原语，格式 `cb_N`）           |
| `console.log/warn/error/info`                                   | 日志，自动添加 `[插件名]` 前缀                    |
| `setTimeout` / `setInterval` / `clearTimeout` / `clearInterval` | 定时器（经 `timer` 通道）                         |
| `fetch(url, opts?)`                                             | HTTP 客户端（经 `http` 通道）                     |
| `_getCurrentCbStack()`                                          | 开发模式栈追踪辅助                                |
| `report(type, payload)`                                         | JS 侧统一上报（经 `debug` 通道）：`jserror` / `warning` |

**消息循环**（内部实现，语义要求）：

```
循环:
  1. 从运行时拉取下一条消息（可阻塞等待——消息驱动，无消息时不消耗 CPU）
  2. 调用消息分发器处理（回调 / 生命周期）
  3. 清空微任务队列（Promise.then / FinalizationRegistry 回调）
  4. 若 __yeowGcQueue 非空 → 发送 lifecycle gc-collect
  5. 队列中仍有消息 → 继续处理；无消息 → 回到阻塞等待
```

---

## 任务执行器 / 事件监听 / 命令执行器

三大执行组件的**完整契约**（请求/响应格式、执行规则、同步异步语义、事件完成、命令补全）见各自专篇：

- [任务执行器与 task 通道](task/index.md) — 请求格式、优先级、同步 vs 异步、错误格式、225 个任务类型的逐条约定
- [事件监听](event/index.md) — 订阅/触发/完成、`eventId` 匹配、可取消事件、41 个事件的数据字段
- [命令执行器与补全](task/command.md) — 注册/执行/补全、sender 适配（Player / CONSOLE）、超时策略

## Native Service

插件可携带原生程序（Go/Rust/C++ 等）并通过 `service` 通道调用。详见 [Native Service 规范](native-service/index.md)。要点：

- 二进制放在 `assets/`（经 `getAssetsPath()` 注入命名空间），**仅单文件**（目录模式已移除；二进制需自包含）
- **强制在 `yeow.config.json` 声明 `native`**（serviceId + 文件）：构建时按命名空间计算 SHA-256，加载时存为插件元数据；未声明/哈希不符 → 拒绝
- `registerNativeService` 按平台（os + arch）提取并 spawn 子进程
- 子进程通过 TCP 帧协议（header JSON + raw body）与运行时通信（ready / request / response / publish）

---

## 合格运行时检查清单

以下清单是**协议层**通用要求（全属核心档）；游戏任务、事件、值域与文本的档位义务见 [三档规范](tiers.md)。实现一个 Yeow 兼容运行时需要处理：

- [ ] **包结构解析**：读 ZIP（yeow.json、.yeow/main.js、assets/；可选 dev.json），JAR 与 `.yeow.zip` 同构
- [ ] **同名唯一**：插件名冲突时拒绝加载并警告（自动扫描 / 命令 / 宿主机制途径一致）
- [ ] **权限模型**：解析 yeow.json `computedPermissions`；统一门控所有消息节点（`task:*` 默认拥有；`fs:server.*`、`fs:outer.*`、`http:*`、`service:registerNative` 默认拒绝；`fs:plugin.*` 免声明；`assets` 默认允许，解压目标限定在插件数据目录内）；Worker 可叠加 `allow`/`deny`（deny 优先、不可提权）；未声明调用返回 `Permission denied: <node>`
- [ ] **加载消息**：插件加载成功时输出加载消息（含插件名、版本、权限声明）
- [ ] **JS 引擎**：ES2025+（Sec-Uint8Array），支持 `Promise`/`WeakRef`/`FinalizationRegistry`/`Uint8Array`
- [ ] **原生注入**：`__plugin`、`$dev`（底层桥接如 `$_send` 为内部实现，不属规范约束）
- [ ] **引导脚本**：`$send`、`_registerCallback`/`_unregisterCallback`、`console`、定时器、`fetch`、`$hm`
- [ ] **消息循环**：拉消息 → `$hm` 分发 → 微任务 → GC 队列刷新
- [ ] **生命周期**：INIT / LOAD / DISABLE / RELOAD，`unloadDone` 确认
- [ ] **回调系统**：`cb_N` 注册表、persistent 语义、`$hm(t="cb", "p","r")` 投递
- [ ] **调度器**（推荐）：三级优先级、时间片预算、可选自动降级/空闲自旋
- [ ] **任务执行器**：`task` type → 宿主平台操作，同步/异步语义
- [ ] **事件桥**：subscribe/unsubscribe、事件数据提取（仅基本类型）、event.complete 应用
- [ ] **命令桥**：register/execute/tabComplete
- [ ] **通道实现**：timer / fs / http / assets / service / log / env / dir / debug / lifecycle
- [ ] **资源访问**：按 `assets/<命名空间id>/` 读取 JAR 内资源
- [ ] **错误处理**：JS 异常捕获、`debug` 通道上报
- [ ] **健康检测**（推荐）：`debug` ping-pong 心跳、回调超时告警
- [ ] **热重载**（开发环境）：RELOAD → unloadDone → 新上下文 → 新代码；生产卸载采用相同逻辑（5s 强制终止）
