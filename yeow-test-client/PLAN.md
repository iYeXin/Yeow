# @yeow/test-client 实施计划

## 目标

为 Yeow 开发者提供内置的**无头虚拟客户端模拟**：

1. 以真实 Minecraft 协议连接服务器，能独立使用，不限于 Yeow 插件测试。
2. 提供 CLI、HTTP API、TS SDK 三种控制面，共享同一套行为定义。
3. 维护版本无关的上层玩家行为抽象；版本差异收敛在协议 Profile / Driver 层。
4. 保留底层包操作逃生舱。
5. Yeow 运行时提供开发/测试适配（后续阶段）。
6. 现有 e2e 测试最终复用该客户端。

## 已确定决策

- 包名：`@yeow/test-client`，Yeow 组织下发布。
- 位置：当前放在主仓库顶层 `yeow-test-client/`，与协议矩阵/e2e 同步演进，之后再决定是否拆仓。
- 实现语言：Node.js ESM（Node >= 22）为运行时；`types/index.d.ts` 提供 TS SDK 类型。
- 协议基础：官方 `minecraft-protocol` / `minecraft-data` 优先；26.2+ 使用精确固定的 `@wp2508` fork。
- 不使用 Mineflayer 作为基础；保留轻量、可测试、可观测的行为层。必要时借鉴其 API 设计。
- `protodef` 固定为官方 `1.19.0`，防止 npm 把 `@wp2508/protodef` 提升到根后污染上游协议库（已在 1.21.4 上复现配置阶段编解码错误）。
- 不为单个动作伪造成功：不支持即抛 `UnsupportedBehaviorError`；服务端效果靠事件/状态观察。

## 分层

```text
CLI / HTTP daemon / TS SDK
          │ 同一行为表（daemon ACTIONS + SDK 方法）
Behavior 层（client.js）
          │ 只读 capabilities / payloadsFor
Protocol Profile / Driver（protocol.js + versions.js）
          │ 上游/现代协议库 + 版本能力推导
真实 Minecraft 服务器
```

### 版本 Profile

`versions.js` 的 `VERSION_DEFINITIONS` 是声明版本的单一事实来源，目前包含：

`1.18.2 / 1.19.4 / 1.20.4 / 1.21.1 / 1.21.4 / 1.21.8 / 26.1.2 / 26.3`

每个 Profile 动态读取协议号（如 26.3 = 777）、Java 版本与能力；`26.1.2` 客户端数据使用 `26.1`。自动识别优先按 Server List Ping 的 protocol 号匹配。

### 能力模型

高层行为按 `full | approx | none` 暴露，调用前检查：

- `chat`, `command`, `tabComplete`
- `move`, `look`, `sneak`
- `dig`, `useItem`, `drop`, `click`, `closeWindow`, `heldItem`, `respawn`

每条能力带可选 `reason`。当前已知限制：

- `1.19–1.20.4`：离线客户端无签名会话，`command = none`。
- `1.21.8 / 26.1.2 / 26.3`：`sneak = approx`，客户端会发 `player_input`（并附带 `tick_end`），但 e2e 里 `PlayerToggleSneakEvent` 仍未稳定出现，待继续查。

## 分阶段路线

### Phase 1：核心客户端（本次已实现，0.1.0）

- `src/protocol.js`：从 e2e 的通用协议能力层抽取；版本/包名/字段/payload/空物品栈派生。
- `src/versions.js`：声明版本、自动探测匹配、能力声明。
- `src/client.js`：`VirtualClient`；连接/状态/事件/等待/聊天/命令/Tab/移动/视角/潜行/挖掘/使用/背包/重生/底层 raw。
- `src/ping.js`：不依赖协议数据版本的原生 Server List Ping。
- `src/daemon.js`：REST + SSE 本地控制 daemon（loopback + token）。
- `src/cli.js` + `bin/yeow-test-client.js`：daemon 管理、客户端创建/关闭、常用行为与 `events/wait`。
- `types/index.d.ts`：TS SDK 类型。
- `test/`：版本/能力/payload/地址解析/daemon 单元测试 + 可选真实服务器冒烟。
- 验收：`npm test` 通过；已对 Paper 26.3、1.21.4、1.19.4 做过自动识别、连接、聊天/命令/移动/视角冒烟。

### Phase 2：Yeow 测试夹具与运行时测试桥（基础已完成，继续补齐）

- **Paper 服务器夹具（已实现）**：`src/server.js`（导出 `@yeow/test-client/server`）
  - `launchServer` / `launchYeowServer`：Paper 下载缓存（Fill API v3）、离线/白名单/种子属性、运行时 jar 与 `.yeow.zip` 部署、任意插件 jar、控制台、就绪等待、日志、客户端连接便捷方法；
  - `keepWorld`、`serverJar`、`javaHome`、`port`、`runtimeConfig`、`pluginPackages` 等选项；
  - 用例：`test/server.test.js`（可选 `YEOW_TEST_SERVER_JAR` / `YEOW_TEST_RUNTIME_JAR` 真实服务器冒烟）。
- **Yeow 运行时测试桥（基础已实现）**：`yeow/TestBridge.java` + `YeowConfig.test.{enabled,port}`
  - 默认关闭；`test.enabled: true` 时只绑定 127.0.0.1 随机端口，随机 token 写 `plugins/Yeow/test-endpoint.json`；
  - API：`GET /v1/health|status`、`GET /v1/plugins`、`POST /v1/console`（Paper/Folia）、`POST /v1/plugins/load`、`POST /v1/plugins/:name/reload|unload`、`GET /v1/logs?since=&limit=`；
  - Node 客户端：`src/bridge.js`（`TestBridgeClient`、`waitForTestEndpoint`、`createTestBridgeClient`），服务器夹具 `server.bridge()` 自动发现 endpoint；
  - 与虚拟客户端集成：已用 Paper 26.3 + minimal 插件验证状态、控制台、reload/unload、日志；未实现插件探针（test.handle/emit），NeoForge 控制台命令暂返回未实现。
- **已落地（继续推进）**：
  - `create-yeow` 模板新增 `npm test`（`tests/smoke.test.mjs`：构建插件 → `launchYeowServer` → `bridge` 等待 Ready → 虚拟玩家执行 `/ping` → 断言 `Ping: Nms`）；已在临时生成项目中用 `@yeow/test-client@0.1.0` 验证通过；需下一次发布 `create-yeow` 才会随 npm 脚手架分发。
  - 现有 e2e **协议层**已复用：`tests/lib/protocol.mjs` 改为转出 `@yeow/test-client/protocol`，`tests` 固定依赖 `@yeow/test-client@0.1.1`；回归 `full`（1.21.4 全绿 / 26.3 162 passed + 既有 sneak 失败）通过。
- **仍待完成**：
  - 现有 e2e 客户端/服务器夹具迁移：把 `tests/lib/mc.mjs` 迁移到 `VirtualClient`、tests 服务器适配器迁移到 `launchYeowServer`/测试桥（协议层已完成）；
  - 插件测试探针 API（`test.ready` / `test.emit` / `test.handle`）与更完整的 bridge（事件/NeoForge 控制台）；
  - Folia 服务器夹具已支持（`server: 'folia'` + Folia 运行时 jar；已用 1.21.4 验证测试桥/连接）；NeoForge 可通过已运行 Gradle 开发服务器连接；产品化 Gradle 夹具待后续。

### Phase 3：Yeow 运行时开发/测试桥（基础已在 Phase 2 提前实现）

已落地：状态/插件列表、Paper/Folia 控制台、插件 load/reload/unload、日志环与 endpoint 自动发现。继续补齐：

- 插件测试钩子已实现基础：`yeow-api` 的 `test.ready(data)` / `test.emit(name, data)` / `test.handle(name, fn)`，运行时 `test` 通道 + `TestBridge` 事件环与反向探针（`/v1/events`、`/v1/plugins/:name/probes/:probe`），Node `TestBridgeClient` 提供 `ready`/`waitForEvent`/`probe`；已用 minimal 插件验证 ready/probe。`yeow-api` 的 `test` 导出需下一次 `yeow-api` 发布后才通过 npm 提供给外部项目（当前 e2e 使用本地 API 源）。
- NeoForge 控制台/生命周期适配（PlatformHost 的 console 能力默认不支持，需在版本层实现）；
- 更完整的日志/事件/探针观测（如探针列表/参数 schema 校验）。

约束：生产默认关闭；仅回环 + token；不改变游戏协议/玩家语义，测试客户端始终是普通玩家。

### Phase 4：能力补齐与发布

- 调查并修复现代版本 `sneak` 判定；必要时把 26.x 能力声明从 `approx` 提升。
- 在线认证/聊天签名（1.19–1.20.4 命令能力）。
- 现代协议 driver 收敛：把 26.2+ 的协议数据/客户端补丁转为自有/内置实现，移除对第三方 fork 的 `overrides`/解析 shim 依赖；跟踪上游 PR，上游合并后可删除。
- 更多玩家行为：放置方块、攻击/交互、实体/世界快照、简易步进移动等；继续明确非目标（完整物理/寻路/AI/渲染）。
- npm 发布流程（Trusted Publishing）：已添加 `.github/workflows/publish-test-client.yml`（`test-client-v*` 标签或 `workflow_dispatch`，先跑 `npm ci`/typecheck/unit，再跳过已存在版本）。`0.1.0` 由维护者首次手动 `npm publish --access public` 后，在 npm 包设置里配置该 workflow 的 Trusted Publisher；后续由该 workflow 自动发布。

## 验收标准

Phase 1 验收（已满足）：

- 独立导入 `@yeow/test-client` 后可连接任意支持版本的真实服务器；不依赖 Yeow 运行时。
- CLI 通过 daemon 创建/关闭/操作客户端；HTTP API 可创建/动作/读状态/SSE。
- 不支持的版本/行为有明确错误与能力说明。
- 自动化测试通过；真实服务器冒烟通过。

Phase 2/3 验收（待实现）：

- 一个普通 Yeow 插件项目可通过 `npm test` 启动服务器、加载插件、创建虚拟客户端并完成断言，无需写测试专用插件端点。
- 现有 e2e 使用同一套协议/客户端层，协议矩阵只有一份来源。
- 运行时测试桥默认禁用，启用后 NeoForge 也能完成控制台/生命周期测试。

## 风险与跟进

| 风险 | 跟进 |
| --- | --- |
| 上游 26.2+ 协议数据滞后 | Driver 接口隔离；计划内置现代 driver；跟踪上游 PR |
| fork 的 npm 依赖提升冲突 | 已固定 `protodef` 并加窄解析 shim；发布前验证干净安装与 `npm ci` |
| 离线签名聊天不可用 | 能力显式 `none`；Phase 4 评估在线认证/签名 |
| `sneak` 现代版本未通过 | 继续调查服务端判定；保持 `approx` 不虚报 |
| 行为抽象与真实玩家差距 | 只承诺发送动作的真实协议；复杂动作走 raw；用真实服务器 conformance 持续验证 |
| 本地 daemon 安全 | 默认回环 + 随机 token；生产运行时测试桥默认关闭 |

## 当前文件索引

- `src/client.js`：`VirtualClient`
- `src/protocol.js`：协议/包/payload/能力
- `src/versions.js`：版本 Profile 与能力声明
- `src/ping.js`：Server List Ping
- `src/daemon.js`：HTTP/SSE daemon
- `src/cli.js`、`bin/yeow-test-client.js`：CLI
- `src/server.js`：Paper 服务器夹具；`src/bridge.js`：运行时测试桥客户端
- `yeow-runtime/jvm/core/src/main/java/yeow/TestBridge.java`：运行时测试桥
- `types/index.d.ts`、`types/server.d.ts`、`types/bridge.d.ts`：TS 类型
- `test/`：Node 测试
