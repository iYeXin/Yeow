# 快速开始

> 运行时下载：[Hangar](https://hangar.papermc.io/iYeXin/Yeow/versions) · [Modrinth](https://modrinth.com/mod/yeow/versions)

> [!TIP]
> 使用 AI 编程助手时，可先阅读 [AI 辅助启动指南](/ai-agent)；文档可下载为 [docs.zip](/docs.zip)。

> [!NOTE]
> API 为异步接口：字段通过 `await player.getXxx()` / `await player.setXxx(v)` 读写，批量读取使用 `await player.snap()`。阻塞调用会占用插件 JS 线程，事件与命令处理器应使用异步 API。

## 创建项目

```bash
npm create yeow@latest -- -y               # JavaScript（默认）
npm create yeow@latest -- -y --ts          # TypeScript
cd my-plugin
npm install
```

> [!IMPORTANT]
> 建议使用 TypeScript。类型定义覆盖命令参数、事件载荷与 API 返回值，可减少接口误用。使用 `npm create yeow@latest -- -y --ts` 创建 TypeScript 项目。

![创建 Yeow 项目](assets/create-yeow.png)

## 开发

```bash
npm run dev                    # 启动 Paper 服务器 + 热重载
npm run dev -- --start -y      # 后台启动（--list / --log / --stop 管理）
```

编辑 `src/` 或 `assets/` 下的文件自动触发热重载，无需重启服务器。

> 前台模式的日志直接输出到终端，生命周期跟随终端；AI 代理可将前台命令作为后台任务启动。后台模式启动后立即返回，可通过 `npm run dev -- --list`、`--log`、`--stop` 管理。详见 [CLI 参考](cli.md#开发服务器)。

开发模式下，运行时错误会自动定位到**源码位置**（source-map 反解）并附带完整异步调用链，直接在终端展示：

![dev-server 错误定位](assets/error-show.png)

需要自动化验证时，参见[测试工具](testing.md)。新建项目包含 `npm test` 示例，可构建插件、启动离线 Paper 并执行真实协议测试。

## 构建与部署

```bash
npm run build                  # 生产产物 → dist/<name>-<version>.jar + .yeow.zip
```

`npm run build` 产出两种部署形态：

| 产物                             | 说明                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------- |
| `dist/<name>-<version>.jar`      | 标准 Paper JAR（含 Bootstrap 类 + `depend: Yeow`），放入 `plugins/` 即可运行 |
| `dist/<name>-<version>.yeow.zip` | **平台无关插件包**（纯 ZIP：`.yeow/main.js` + `assets/` + `yeow.json`）      |

三种部署方式（任选其一）：

1. **JAR 方式**：把 `yeow-runtime-0.9.1.jar` 和插件 JAR 一同放入 `plugins/`（与原生 Java 插件部署一致）
2. **自动扫描**：把插件 `.yeow.zip` 放入 `plugins/Yeow/`，服务器启动时自动加载
3. **命令加载**：服务器运行中执行 `/yeow load <path|name>`（本地临时加载；路径找不到时在 `plugins/Yeow/` 下按名查找 `<name>-<version>.yeow.zip`）、`/yeow load <url>`（下载临时加载）、`/yeow install <url>`（下载并安装到 `plugins/Yeow/`）、`/yeow update <url>`（替换旧版本）

> **同名实例唯一**：无论通过哪种方式加载，一个插件名只能存在一个实例——重复加载会被拒绝并输出警告。

> **分发建议**：两种产物应同时上传（`.yeow.zip` 推荐、`.jar` 兼容），并说明 `/yeow install <url>` 安装方式。详见 [构建与分发](distribution.md)。

> **平台无关（Paper / Folia 双平台通用）**：`.yeow.zip` 不依赖 Java 或 Paper 系，符合 [平台规范](specifications/README.md) 的运行时（包含包结构、调度器、执行器、JS 桥）都能运行同一份插件。同一份插件包可在 Paper 与 [Folia](https://papermc.io/software/folia/) 服务器间互换：Folia 服务器需安装 Folia 版 [Yeow 运行时](https://hangar.papermc.io/iYeXin/Yeow/versions)（详见 [进阶知识 · Folia](advanced/folia.md)）。Paper 系（Paper、Purpur、Leaf 等）的 yeow-runtime 是一种实现。

## 项目结构

```
my-plugin/
├── src/
│   └── index.ts              ← 入口（TS 默认）
├── assets/                   ← 打包资源（图片、配置、原生程序）
├── .yeow/                    ← 构建脚本 + Paper + 运行时 JAR
├── dist/                     ← 构建产物
├── yeow.config.json          ← 插件配置
├── tsconfig.json             ← 仅 TS 模式
└── package.json
```

## 第一个插件

实现 `/back`：记录玩家死亡位置，输入 `/back` 传送回去。

```ts
import { onLoad, onUnload, registerCommand, eventSubscribe, Location, log } from 'yeow-api';
import type { PlayerDeathEvent } from 'yeow-api';

onLoad(() => {
  // 记录所有死亡位置，并通知玩家
  eventSubscribe('playerDeath', async (e: PlayerDeathEvent) => {
    const loc = await e.player.getLocation();
    if (!loc) return;
    // PDC 自动 JSON 序列化：直接存取对象（无需手写 JSON.stringify/parse）
    await e.player.setPdc('back.deathLocation', {
      x: loc.x, y: loc.y, z: loc.z, world: loc.world,
    });
    await e.player.sendMessage(
      `<red>You died!</red> <gray>Use</gray> <click:run_command:/back><aqua><u>/back</u></aqua></click> <gray>to return</gray>`,
    );
  });

  // /back — 返回死亡位置
  registerCommand('back', {
    description: 'Teleport to your death location',
    permission: { node: 'back.use', default: 'all' },   // 声明权限节点：普通玩家默认可用，服主可经权限插件管理
    executor: async (p) => {
      if (p.sender === 'CONSOLE') return;
      const player = p.sender;                           // 已确认非 CONSOLE → Player
      const loc = await player.getPdc<{ x: number; y: number; z: number; world: string }>('back.deathLocation');
      if (!loc) return player.sendMessage('<red>No death location recorded</red>');

      await player.teleport(new Location(loc.x, loc.y, loc.z, 0, 0, loc.world));
      await player.sendMessage('<green>Teleported to death location</green>');
    },
  });

  log.info('MyPlugin loaded');
});

onUnload(() => {
  log.info('MyPlugin unloaded');
});
```

> **生命周期**：游戏 API 操作需在 `onLoad` 内进行。`onLoad` 外的顶层代码只能注册回调，不能操作游戏。

## 异步 API

所有游戏操作返回 `Promise`——`await` 它，不要阻塞 JS 线程：

```ts
await player.sendMessage('<green>Hello</green>');
await world.setBlock(0, 65, 0, 'minecraft:stone');
await broadcast('Hello!');
const p = await Player.get('Notch');
const ping = await p.getPing();
const time = await world.getTime();
```

**读取多个字段时用快照**（一次往返拿全，之后全是本地读取）：

```ts
const s = await player.snap();
log.info(`${s.name} hp=${s.health}/${s.maxHealth} @${s.location.x},${s.location.y},${s.location.z}`);
```

快照是**某一时刻的副本**，`Object.freeze` 冻结；写操作仍走对应 setter（`await p.setHealth(20)`）。
见 [Player 快照](api/player.md#只读快照snap) / [Entity](api/entity.md#只读快照snap) / [World](api/world.md#只读快照snap)。

> 大量重复操作请用 `await` 循环或 `postBatch`（异步批量）。

## 常用 API 速览

| 想做什么                 | 用什么                                                       | 文档                      |
| ------------------------ | ------------------------------------------------------------ | ------------------------- |
| 玩家发消息 / 传送 / 属性 | `await player.sendMessage()` / `await player.teleport()` / `await player.getPing()` | [Player](api/player.md)   |
| 一次读多个玩家字段       | `await player.snap()`                                        | [Player](api/player.md#只读快照snap) |
| 设置方块 / 时间 / 天气   | `await world.setBlock()` / `await world.setTime()`           | [World](api/world.md)     |
| 订阅事件                 | `eventSubscribe('playerJoin', handler)`                             | [Event](api/event.md)     |
| 注册命令 + Tab 补全      | `await registerCommand()`                                    | [Command](api/command.md) |
| 读写插件数据文件         | `await fs.readFile()` / `await fs.writeFile()`               | [FS](api/fs.md)           |
| 读取打包资源             | `getAssetsPath()`（`yeow-dev`）+ `await assetsRead()`        | [Assets](api/assets.md)   |
| 读写玩家/方块持久数据    | `await player.setPdc()` / `await player.getPdc()`            | [PDC](api/pdc.md)         |
| 插件间通信 / 原生程序    | `registerService()` / `registerNativeService()`              | [Service](api/service.md) |
| 日志                     | `log.info()` / `console.log()`                               | [Log](api/log.md)         |

完整索引见 [API 参考](api/README.md)。

## 权限与原生服务

Yeow 对**敏感消息节点**实施声明式权限（服务器文件、HTTP、原生进程、解压资源需声明，插件数据目录免声明）；申请了原生服务权限的插件默认直接加载（控制台打印不可信警告）。完整参考见 [权限与原生服务可信性](permissions.md)。

> 快速要点：只读写插件自己的数据目录时**无需声明任何权限**；使用 `fetch` / HTTP 需声明 `"http:*"` 或 `"http:requestAsync"`；声明原生服务需 `"service:registerNative"`。

## 运行时运维

`/yeow` 管理命令（load / install / update / unload / reload / profile 等）与运行时配置（`plugins/Yeow/runtime/config.yml`）见 [运行时运维](operations.md)。

## 遇到问题？

插件出现异常行为时，运行时会在控制台输出结构化警告（心跳超时、事件超时、队列积压等），并给出排查建议：

![运行时警告](assets/warning-log.png)

- 运行时警告（心跳超时、事件超时等）→ [运行时警告指南](runtime-warning.md)
- 详细架构与线程模型 → [进阶知识](advanced.md)

## 文档压缩包与站点地图

- **站点地图**：全部文档页面的结构（标题 + 摘要 + URL），便于定位资料：[站点地图](/sitemap)
- **文档压缩包**：全部 Markdown 源码（含站点地图）打包下载，供离线查阅：[docs.zip](/docs.zip)（构建时生成，zip 格式）
