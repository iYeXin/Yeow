# @yeow/test-client

Yeow 开发者套件的**无头虚拟客户端**：通过真实 Minecraft 协议连接 Paper / Folia / NeoForge / 原版服务器，提供版本无关的玩家行为、TS SDK、CLI 和本地 HTTP API。

它不依赖 Yeow 运行时，也不要求目标服务器装任何测试插件；可以直接单独使用。Yeow 插件测试的服务器夹具、运行时测试桥与 `create-yeow` 集成在后续阶段（见 [PLAN.md](./PLAN.md)）。

> 当前为 `0.1.2` 版本（Phase 1 核心 + Phase 2 服务器夹具/运行时测试桥基础）。包在主仓库顶层 `yeow-test-client/`，npm 共享作用域包名 `@yeow/test-client`。

## 安装与要求

- Node.js **>= 22**（26.2+ 协议驱动使用 `@wp2508/minecraft-protocol`，其要求 Node >= 22）。
- 目标服务器为 Java 版 Minecraft；默认按服务端 Server List Ping 的 protocol 号自动识别版本。
- 依赖已精确固定：旧版本走官方 `minecraft-protocol` / `minecraft-data`，26.2+ 使用 `@wp2508` 协议数据。`protodef` 也固定为官方 `1.19.0`，避免 npm 提升导致上游协议库误用 fork 的 protodef。

```bash
npm install --save-dev @yeow/test-client
```

（在仓库内开发时直接进入 `yeow-test-client/` 执行 `npm install`。）

## TS SDK

```ts
import { VirtualClient } from '@yeow/test-client';

const alice = await VirtualClient.connect({
  server: '127.0.0.1:25565',
  username: 'Alice',
  version: 'auto', // 或 '1.21.4' / '26.3' / ...
});

alice.on('message', (msg) => console.log(msg.type, msg.text));
alice.on('packet', (rec) => console.log(rec.direction, rec.name));

console.log(alice.capabilities.command); // { level: 'full' } 等
console.log(alice.state.position, alice.state.health);

await alice.chat('hello');
await alice.command('/list');
await alice.player.moveBy(1, 0, 0);
await alice.player.look(90, 0);
await alice.player.sneak(true);
await alice.world.useItem();
await alice.inventory.dropHeld();
await alice.raw.send('chat_command', { command: 'help' });

const reply = await alice.messages.waitFor((m) => m.text.includes('Alice'), { timeout: 3000 });

await alice.close();
```

主要 API：

- 生命周期：`VirtualClient.connect`、`chat`、`command`、`tabComplete`、`close`
- 玩家：`player.moveTo`、`player.moveBy`、`player.look`、`player.sneak`、`player.respawn`
- 世界/交互：`world.dig`、`world.useItem`
- 背包：`inventory.click`、`inventory.dropHeld`、`inventory.close`、`inventory.heldItem`
- 观察：`on('message' | 'title' | 'actionBar' | 'health' | 'inventory' | 'packet' | ...)`、`waitFor`、`messages.history()`
- 界面与数据观察：`state.actionBar`、`state.bossBars`、`state.scoreboard`、`state.window` / `state.windows`、`state.recipes`、`state.recipeBook`、`state.advancements`、`state.advancementProgress`
- 对应辅助：`actionBar`、`bossBars`、`scoreboard`、`inventory`、`recipes`、`advancements` 提供查询、`waitFor` 与历史读取
- 底层逃生舱：`client.raw.send`、`client.raw.waitFor`、`client.raw.history`、`client.raw.protocol`、`client.raw.client`
- 能力声明：`client.capabilities`、`client.supports(action)`；不支持的调用抛 `UnsupportedBehaviorError`，不会静默丢包

底层包名和字段可以从 `client.protocol.packets` / `client.protocol.packetFields(name)` 查询；高层行为不需要写版本正则。协议数据还提供 `client.protocol.itemId(name)` / `client.protocol.itemName(id)` 用于物品 id 与名称互查。

状态观察示例：

```ts
const bar = await alice.waitForBossBar((event) => event.title?.includes('Boss'));
const score = await alice.waitForScoreboard((event) => event.kind === 'score' && event.objective === 'coins');
const window = await alice.waitForInventory((event) => event.windowId === 7);
const recipe = await alice.waitForRecipe((event) => event.recipes?.some((r) => r.name === 'test:apple'));
const advancement = await alice.waitForAdvancement((event) => event.advancements?.['test:root']);

console.log(alice.state.scoreboard.scores.coins);
console.log(alice.inventory.items(7));
console.log(alice.recipes.get('test:apple'));
console.log(alice.advancements.progress('test:root'));
```

## CLI

CLI 使用本地 daemon 保持连接（daemon 默认只监听 `127.0.0.1` 并要求 bearer token）：

```bash
# 终端 A：启动 daemon；状态写入 ~/.yeow-test-client/daemon.json
npx yeow-test-client serve

# 终端 B：创建客户端并操作
npx yeow-test-client connect 127.0.0.1:25565 --username=Alice --version=auto
npx yeow-test-client list
npx yeow-test-client chat <id> "hello"
npx yeow-test-client command <id> "/help"
npx yeow-test-client move <id> --by=1,0,0
npx yeow-test-client sneak <id> on
npx yeow-test-client use <id>
npx yeow-test-client dig <id>
npx yeow-test-client events <id>            # SSE 事件流
npx yeow-test-client wait <id> --event=message --contains=Alice
npx yeow-test-client close <id>             # 断开虚拟客户端
```

所有命令支持 `--json`；更多命令见 `npx yeow-test-client help`。

## HTTP API

daemon 暴露 REST + SSE，其他语言/进程也可以控制虚拟客户端：

```text
POST   /v1/clients                { host, port, username, version?, auth? }
GET    /v1/clients
GET    /v1/clients/:id
DELETE /v1/clients/:id
GET    /v1/clients/:id/state
GET    /v1/clients/:id/packets
POST   /v1/clients/:id/actions    { action, ...params }
POST   /v1/clients/:id/raw        { packet, data }
GET    /v1/clients/:id/events     SSE（?raw=1 追加原始包/状态）
GET    /v1/versions
GET    /v1/actions
```

鉴权：`Authorization: Bearer <token>`（或 `x-yeow-token`；SSE 可用 `?token=`）。`serve` 启动时会打印 token，并写入状态文件。

## 服务器夹具与 Yeow 测试桥

除了单独的虚拟客户端，包还提供 Paper 启动夹具（`@yeow/test-client/server`）与 Yeow 运行时测试桥客户端（`@yeow/test-client/bridge`）。它可以直接启动 Paper、部署 Yeow 运行时和 `.yeow.zip` 插件，再创建虚拟客户端进行测试：

```ts
import { launchYeowServer } from '@yeow/test-client';

const server = await launchYeowServer({
  mcVersion: '26.3',
  dir: '.yeow/test-server',
  runtimeJar: '.yeow/assets/yeow-runtime-0.9.1.jar',
  pluginPackages: ['./dist/my-plugin.yeow.zip'],
  port: 25565,
  javaHome: 'C:\\Program Files\\Java\\jdk-25.0.3',
});

const bridge = await server.bridge();       // 读取 plugins/Yeow/test-endpoint.json
const alice = await server.connectClient({ username: 'Alice' });

console.log(await bridge.status());
await bridge.console('version');
await alice.command('/...');
const { logs } = await bridge.logs({ since: 0 });
await bridge.reload('my-plugin');
await bridge.ready('my-plugin');            // 等待插件 test.ready()
const pong = await bridge.probe('my-plugin', 'ping'); // 调用插件 test.handle('ping', ...)
await alice.close();
await server.stop();
```

- `launchServer({...})` 不传 `runtimeJar` 时就是普通离线服务端，可独立配合 `VirtualClient` 使用；`server: 'paper' | 'folia'` 自动下载对应服务端（默认 Paper）。
- 自动下载构建到缓存目录（默认 `~/.yeow/test-client/servers`）；也可用 `serverJar` 指定本地 jar。`port: 0` 自动选择空闲端口；未指定 `dir` 时使用独立临时目录。
- `bridge.waitForLog(pattern, options)` 可等待插件日志（如 Ready 标记）；`bridge.status()` / `plugins()` 可检查插件是否运行。
- 服务器夹具会强制 `white-list=false`、`online-mode=false`、固定种子、关闭结构生成；`keepWorld: true` 可保留世界加速调试。
- `pluginPackages` 会复制到 `plugins/Yeow/`；`runtimeJar` 会复制为 `plugins/yeow-runtime.jar` 并写入测试运行时配置。
- **运行时测试桥默认关闭**；`test.enabled: true` 时只监听 `127.0.0.1` 的随机端口，token 写入 `plugins/Yeow/test-endpoint.json`，服务端不会向外部暴露测试控制面。当前支持状态/插件列表、控制台命令（Paper/Folia）、插件 load/reload/unload、日志环，以及插件侧测试钩子（`test.ready` / `test.emit` / `test.handle`；Node 侧 `bridge.ready()` / `bridge.waitForEvent()` / `bridge.probe()`）。NeoForge 控制台命令留待后续。
- 当前服务器夹具面向 Paper/Folia（`server` 选项；Folia 需提供 Folia 运行时 jar）；NeoForge 可通过已运行的 Gradle 开发服务器继续使用 `VirtualClient`（插件探针/NeoForge 控制台待后续）。

## 版本支持与已知限制

声明的服务端版本（与 Yeow e2e 矩阵一致）：

`1.18.2 / 1.19.4 / 1.20.4 / 1.21.1 / 1.21.4 / 1.21.8 / 26.1.2 / 26.3`

能力由协议数据派生，并暴露为 `full | approx | none`：

- **1.19–1.20.4** 的离线假客户端没有签名会话，`command` 声明为 `none`（原因为 signed chat session 缺失）；后续可通过在线认证/签名会话补齐。
- **1.21.8 / 26.1.2 / 26.3** 的 `sneak` 目前声明为 `approx`：客户端会发送 `player_input`，但现有 e2e 尚未稳定观察到 `PlayerToggleSneakEvent`，需要继续调查服务端判定条件。
- **26.3** 的 `teleport_confirm` 带解析后的坐标/朝向；移动类包后会自动发送 `tick_end`（否则 Paper 26.3 会以 `invalid_player_movement` 踢人）。
- **26.2+ 协议数据**当前依赖 `@wp2508` fork；`src/protocol.js` 中有一个范围很窄的 Node 模块解析 shim，把 fork 内部对 `minecraft-data` 的请求重定向到 fork 自己的数据。这是临时方案，后续计划把现代 driver 收敛为自有/内置实现（见 PLAN.md）。

## 约定

- 高层方法只承诺“已按真实协议发出动作”；服务端处理结果通过事件/状态/`waitFor` 观察，不伪造 ACK。
- 事件和状态来自真实入站包；`messages` 会尽量将组件/NBT 归一为可读文本，原始对象始终保留在 `raw` 中。
- 不做物理引擎/寻路/渲染；需要特殊动作时使用 `raw.send`。
- 测试桥/探针不应进入生产运行时。

## 开发

```bash
cd yeow-test-client
npm install
npm test
# 可选真实服务器冒烟（需先启动一个离线 Paper/Folia/NeoForge）：
$env:YEOW_TEST_SMOKE_SERVER='127.0.0.1:25570'; npm test
# 可选服务器夹具冒烟：
$env:YEOW_TEST_SERVER_JAR='.../paper-26.3-278.jar'; $env:YEOW_TEST_JAVA_HOME='C:/Program Files/Java/jdk-25.0.3'; npm test
# 可选 Yeow 测试桥冒烟（再加上运行时 jar）：
$env:YEOW_TEST_RUNTIME_JAR='.../yeow-runtime-0.9.1.jar'; npm test
```

当前已用 Paper 26.3、1.21.4、1.19.4 做过连接与基础行为冒烟；服务器夹具 + 运行时测试桥已用 Paper 26.3 + minimal 插件验证（状态、控制台、插件 reload/unload、日志）。

## 后续路线

- `create-yeow` 模板已内置 `npm test` 示例（构建 + Paper 服务器夹具 + 测试桥 + `/ping` 真实协议断言）；需要下一次 `create-yeow` 发布后随脚手架分发。
- 现有 e2e 的协议层已复用本包（`tests/lib/protocol.mjs` 转出 `@yeow/test-client/protocol`）；客户端/服务器夹具迁移与插件探针 API 见 [PLAN.md](./PLAN.md)。
