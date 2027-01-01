# 测试工具

Yeow 的测试工具由 `@yeow/test-client` 提供：一个通过真实 Minecraft 协议连接服务端的无头虚拟客户端。它不依赖 Yeow 运行时，可用于测试 Paper、Folia、NeoForge 或原版服务器，也可配合 Yeow 的服务器夹具与运行时测试桥运行插件测试。

> **AI 辅助编程**：测试工具为 AI 代理提供可重复、可观察的验证方式。代理可以通过 CLI 快速验证假设，通过 SDK 编写断言，或通过 HTTP API 接入外部测试流程；结构化输出与真实协议执行可以避免仅依据文档推断行为。修改插件后运行项目测试，或补充针对问题的测试，是 AI 辅助开发流程的重要环节。

## 选择测试方式

| 方式 | 适用场景 | 主要特点 |
| --- | --- | --- |
| 命令行工具（CLI） | 手动模拟玩家、快速验证、交互式调试 | 长期保持连接，逐条命令操作；支持 `--json` 输出 |
| TypeScript SDK | 编写自动化测试与断言 | 直接导入 `VirtualClient`、服务器夹具与测试桥客户端，可配合 `node:test`、Vitest 等测试框架 |
| HTTP API | 外部进程、其他语言或长驻服务接入 | daemon 提供 REST 与 SSE，任何能发起 HTTP 请求的进程均可控制虚拟客户端 |

三种方式共享同一套虚拟客户端行为与能力声明；选择取决于测试需要手动操作、程序化断言，还是跨进程集成。

### 命令行工具

CLI 适合手动模拟与快速反馈。启动本地 daemon 后，可在终端中创建客户端并执行玩家操作：

```bash
npx yeow-test-client serve
npx yeow-test-client connect 127.0.0.1:25565 --username=Alice
npx yeow-test-client command <id> "/ping"
npx yeow-test-client chat <id> "hello"
npx yeow-test-client events <id>
npx yeow-test-client wait <id> --event=message --contains=hello
```

`serve` 默认只监听 `127.0.0.1`，端点信息与 token 写入本地状态文件；`--json` 可用于脚本读取结果。完整命令见 `npx yeow-test-client help`。

### TypeScript SDK

SDK 适合编写可重复执行的测试代码。`VirtualClient` 提供聊天、命令、移动、视角、潜行、挖掘、使用物品、背包操作与状态观察，也保留原始协议访问接口：

```ts
import { VirtualClient } from '@yeow/test-client';

const alice = await VirtualClient.connect({
  server: '127.0.0.1:25565',
  username: 'Alice',
  version: 'auto',
});

await alice.command('/ping');
const reply = await alice.messages.waitFor(
  (message) => message.text.includes('Ping:'),
  { timeout: 3000 },
);
console.log(reply.text);
await alice.close();
```

需要测试插件及完整服务端时，可以配合服务器夹具与运行时测试桥：

```ts
import { launchYeowServer } from '@yeow/test-client';

const server = await launchYeowServer({
  mcVersion: '26.3',
  runtimeJar: '.yeow/assets/yeow-runtime-0.9.1.jar',
  pluginPackages: ['./dist/my-plugin.yeow.zip'],
  javaHome: 'C:\\Program Files\\Java\\jdk-25.0.3',
});

const bridge = await server.bridge();
const alice = await server.connectClient({ username: 'Alice' });

await bridge.ready('my-plugin');
const state = await bridge.probe('my-plugin', 'state');
await alice.command('/ping');
await server.stop();
```

服务器夹具支持 Paper 与 Folia，可自动下载或使用本地服务器 jar；`launchServer` 不传 `runtimeJar` 时可用于普通服务器测试。NeoForge 可通过 `VirtualClient` 连接已启动的开发服务器。

### HTTP API

daemon 提供 REST 与 SSE 接口，适合外部进程、其他语言或工具集成：

```text
POST   /v1/clients                      创建虚拟客户端
GET    /v1/clients                      列出客户端
GET    /v1/clients/:id                  客户端信息
GET    /v1/clients/:id/state            当前状态
POST   /v1/clients/:id/actions          执行行为
POST   /v1/clients/:id/raw              发送原始包
GET    /v1/clients/:id/events           SSE 事件流
DELETE /v1/clients/:id                  关闭客户端
GET    /v1/versions                     支持的版本
GET    /v1/actions                      可用行为
```

请求需携带 `Authorization: Bearer <token>`（SSE 可使用 `?token=`）。token 由 `serve` 启动时生成并写入本地状态文件。

## 状态观察

虚拟客户端会根据服务端协议包维护可查询的界面与数据状态：

- `actionBar`：最近一次 ActionBar 文本与时间
- `bossBars`：按 UUID 索引的 BossBar 标题、血量、颜色、分段与标志
- `scoreboard`：目标、分数、显示槽位与队伍
- `window` / `windows` 与 `inventory`：当前及按窗口保存的物品栏、光标物品；`inventory.items()`、`slot()`、`find()` 可直接查询
- `recipes` / `recipeBook`：服务端声明的配方与配方书条目
- `advancements` / `advancementProgress`：进度定义、条件完成状态与显示顺序

SDK 提供 `waitForActionBar`、`waitForBossBar`、`waitForScoreboard`、`waitForInventory`、`waitForRecipe`、`waitForAdvancement` 以及对应的 `actionBar`、`bossBars`、`scoreboard`、`inventory`、`recipes`、`advancements` 辅助对象。CLI 的 `wait --event=<name>` 与 HTTP API 的 SSE 事件流也覆盖这些事件。

## 插件测试钩子与测试桥

Yeow 运行时提供本地测试桥，用于测试脚本查询状态、管理插件和调用插件内测试钩子。测试桥默认关闭，开启后仅监听回环地址，访问信息写入 `plugins/Yeow/test-endpoint.json`：

```yaml
test:
  enabled: true
  port: 0
```

插件可以通过 `yeow-api` 暴露测试钩子：

```ts
import { test } from 'yeow-api';

test.handle('state', () => ({ ready: true }));
test.ready({ plugin: 'my-plugin' });
test.emit('state-changed', { ready: true });
```

测试脚本通过 `TestBridgeClient` 使用这些钩子：

```ts
const bridge = await server.bridge();

await bridge.ready('my-plugin');
const state = await bridge.probe('my-plugin', 'state');
const event = await bridge.waitForEvent('emit', { name: 'state-changed' });
```

测试桥服务于测试编排，不改变插件协议；生产环境应保持关闭。

## 在开发流程中使用

新建的 Yeow 项目包含 `npm test` 示例：构建插件包、启动离线 Paper、启用测试桥、连接虚拟玩家，并通过真实协议断言插件命令的输出。它适合作为插件回归测试的起点。

典型开发流程：

1. `npm run dev`：启动开发服务器，手动验证命令、事件与热重载。
2. `npm test`：运行项目已有测试，验证构建产物与真实协议行为。
3. 需要模拟玩家操作时，使用 CLI 连接并逐步验证。
4. 需要覆盖边界场景时，用 SDK 编写测试；需要跨进程或外部工具接入时，使用 HTTP API。
5. 提交修改前运行测试，并为修复的问题补充断言。

测试工具的具体用法见本文各节；项目中的测试入口与 AI 代理的操作步骤见[快速开始](getting-started.md)和[AI 辅助启动指南](ai-agent.md)。

## 版本与限制

- 已声明的服务端版本包括 1.18.2、1.19.4、1.20.4、1.21.1、1.21.4、1.21.8、26.1.2 与 26.3；实际能力可通过 `GET /v1/versions` 或 `client.capabilities` 查询。
- 离线模式支持命令与潜行：1.19.4 / 1.20.4 的 `chat_command` 使用 last-seen ack 字段；潜行按版本使用 `entity_action` 或 `player_input` 的 bitflags。
- 服务器夹具目前支持 Paper 与 Folia；NeoForge 可通过虚拟客户端连接已启动的服务器。
