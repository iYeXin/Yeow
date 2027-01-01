# practical-tools · Yeow 实用工具插件

面向 **Yeow 运行时 0.9.1** 的示例/实用插件，只依赖 `yeow-api`（**直接指向仓库源码**），
不碰平台特有 API，因此 Paper / Folia / NeoForge 上都应能运行。

## 功能

| 命令 | 说明 |
|---|---|
| `/rtp [最小距离] [最大距离]` | 随机传送到远处安全落点（默认 500–2500，夹在 16–10000；最多试 16 次） |
| `/back` | 回到上一次传送或死亡的位置 |
| `/sethome [名字]` | 设置家（默认 `home`；默认上限 5 个） |
| `/home [名字]` | 回家 |
| `/delhome [名字]` | 删除家 |
| `/homes` | 列出所有家 |
| `/heal [玩家]` | 回满生命与饱食度（治疗他人需要额外权限） |

**连锁挖矿**：潜行破坏**原木 / 菌柄 / 矿石 / 远古残骸**时，自动连锁破坏相连的同类方块，
单次最多 **24** 个；拥有 `practical.chainmine` 权限时无需潜行。
连锁产生的破坏不会再触发连锁（内部有防递归守卫）。

## 权限

| 节点 | 默认 | 用途 |
|---|---|---|
| `practical.rtp` | 所有人 | `/rtp` |
| `practical.back` | 所有人 | `/back` |
| `practical.sethome` / `practical.home` / `practical.delhome` / `practical.homes` | 所有人 | 家相关 |
| `practical.heal` | 所有人 | `/heal`（自己） |
| `practical.heal.others` | OP | `/heal <玩家>` |
| `practical.homes.unlimited` | OP | 突破 5 个家的上限 |
| `practical.chainmine` | OP | 不潜行也能连锁挖矿 |

权限在 `yeow.config.json` 的 `permissions` 中声明；运行时会在加载时注册这些节点。

## 文本格式

两种写法都支持：

- **MiniMessage**：`<green>已设置家</green>`（NeoForge 运行时随模组打包了 Adventure 的 MiniMessage）；
- **旧式颜色码**：`§a已设置家`（与 Paper 的 `sendMessage(String)` 对齐）。

含 `<` 的字符串按 MiniMessage 解析，否则按 `§`/`&` 解析；解析失败会自动回退到 `§`。

## 数据

全部存放在玩家 **PDC**（由 API 自动按插件命名空间隔离）：

- `back`：`{x, y, z, yaw, pitch, world}`
- `home:<名字>`：同上

## 构建

```bash
cd test/practical-tools
node build.mjs        # 不装依赖也能跑：缺失时回退到 tests/node_modules
# 或
npm install && npm run build
```

产物：`dist/practical-tools-1.0.0.yeow.zip`（`.yeow/main.js` + `yeow.json`）。

`yeow-api` 的两种绑定方式：

- `package.json`：`"yeow-api": "file:../../yeow-api"`（给编辑器 / 类型检查用）；
- `build.mjs`：esbuild `alias` 直接指向 `../../yeow-api/src/index.ts`——
  构建永远用**当前仓库源码**，不会误用 `node_modules` 里的旧副本。

类型检查（需要 typescript）：`npm run typecheck`。

## 安装

1. 把 `dist/practical-tools-1.0.0.yeow.zip` 放进服务器目录下的 `yeow/`（Yeow 运行时数据根）；
2. 重启服务器，日志出现 `practical-tools 已加载` 即可。

NeoForge 上同样适用：`<gameDir>/yeow/*.yeow.zip`，由 Yeow 运行时模组加载。

## 实现要点（示例价值）

- 命令用 `registerCommand(name, { executor, permission, ... })`，`payload.sender === 'CONSOLE'` 区分控制台；
- 位置存 PDC 时统一成纯 JSON（`StoredLocation`），读回时再构造成 `Location`；
- `/rtp` 用 `world.getHighestBlockY` + `world.getBlock` 找「脚下实心 + 两格空气」的落点，并排除液体；
- 连锁挖矿用 `eventOn('blockBreak', ...)` + BFS，靠 `chaining` 集合防止 `breakNaturally` 递归触发；
- 所有会因玩家状态变化而失败的旁路逻辑（如死亡点记录）都降级为告警，不把异常抛给运行时。
