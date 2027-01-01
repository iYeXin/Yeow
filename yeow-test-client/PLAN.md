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

### Phase 2：Yeow 测试夹具（下一步）

- 新增 `yeow-test`（或集成进 `create-yeow` dev 工具）：
  - 下载/缓存/启动 Paper/Folia、JDK 选择、server.properties（离线、白名单关闭、种子）、插件部署；
  - 提供 `startServer()` / `withServer()` 与多客户端辅助；
  - 复用 `tests/e2e/adapters/minecraft.mjs` 与 `create-yeow/.yeow/dev-server.js` 的服务器启动逻辑，消除重复。
- 模板接入：`create-yeow` 项目增加 `npm test` 示例与测试目录，测试用虚拟客户端驱动插件。
- 运行时适配（见下节）。
- 现有 e2e 迁移：`tests/lib/protocol.mjs`/`mc.mjs` 的通用部分改为导入 `@yeow/test-client`；测试专用 ACK/插件端点保留；版本矩阵从包导入，避免漂移。

### Phase 3：Yeow 运行时开发/测试桥

在 `yeow-runtime` 增加默认关闭的 dev/test loopback HTTP bridge（启用后写 endpoint 状态文件）：

- `GET /v1/status`：平台/MC/运行时/已加载插件；
- `POST /v1/console`：程序化执行控制台命令（解决 NeoForge Gradle 无 stdin 的问题）；
- 插件生命周期与日志流；
- 可选插件测试钩子：`test.ready()`、`test.emit()`、`test.handle()`，由 Node 测试通过探针调用。

约束：生产默认关闭；仅回环 + token；不改变游戏协议/玩家语义，测试客户端始终是普通玩家。插件测试 API 是 dev/test 扩展，不进入 Core 生产合同；最终放在 `yeow-api` dev 子路径还是独立测试包由实现时评估。

### Phase 4：能力补齐与发布

- 调查并修复现代版本 `sneak` 判定；必要时把 26.x 能力声明从 `approx` 提升。
- 在线认证/聊天签名（1.19–1.20.4 命令能力）。
- 现代协议 driver 收敛：把 26.2+ 的协议数据/客户端补丁转为自有/内置实现，移除对第三方 fork 的 `overrides`/解析 shim 依赖；跟踪上游 PR，上游合并后可删除。
- 更多玩家行为：放置方块、攻击/交互、实体/世界快照、简易步进移动等；继续明确非目标（完整物理/寻路/AI/渲染）。
- npm 发布流程（Trusted Publishing）与版本号策略。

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
- `types/index.d.ts`：TS 类型
- `test/`：Node 测试
