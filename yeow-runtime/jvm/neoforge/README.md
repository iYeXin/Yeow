# Yeow Runtime · NeoForge（概念验证）

> **状态：概念验证（PoC），不发布。** 只针对 **Minecraft 26.1**（NeoForge `26.1.2.x`）、
> **仅服务端**功能。目标是验证「同一份 `yeow-runtime-core` + 同一份 `yeow-api` 插件，换一个平台
> 也能跑」这条链路成立——不是补全所有能力。版本号与运行时一致（`0.9.0`），暂不发布到任何平台。

## 形态

| | Paper / Folia | NeoForge（本目录） |
| --- | --- | --- |
| 运行时 | 插件 JAR（`plugins/yeow-runtime-<v>.jar`） | **NeoForge 模组**（`mods/yeow-neoforge-<v>.jar`，前置模组） |
| Yeow 插件 | 模板 JAR 或 `.yeow.zip` | **只有 `.yeow.zip`**（不做模板 JAR：NeoForge 侧没有 Bukkit 插件生命周期可挂） |
| 插件位置 | `plugins/`、`plugins/Yeow/` | `<gameDir>/yeow/*.yeow.zip` |
| 运行时数据 | `plugins/Yeow/runtime/` | `<gameDir>/yeow/runtime/` |
| 插件线程 | 每插件一个 QuickJS 线程 | 同左（引擎层完全共用） |
| 事件/命令/权限 | Bukkit 事件 / CommandMap / 权限系统 | NeoForge 事件总线 / Brigadier / **Yeow 自己的权限模型** |

```
<gameDir>/
├── mods/yeow-neoforge-0.9.0.jar        ← 本模组（前置）
├── yeow/                               ← Yeow 数据根（NeoForgeHost.dataFolder）
│   ├── foo-1.0.0.yeow.zip              ← Yeow 插件包（启动时自动扫描）
│   └── runtime/config.yml              ← 运行时配置（core 生成/维护）
└── world/ …                            ← 服务端世界数据（与本模组无关）
```

## 构建：Gradle 与 Maven 并存

本工程是**独立 Gradle 工程**，**不进入** `yeow-runtime/jvm/pom.xml` 的 Maven reactor：

- `mvn install`（在 `yeow-runtime/jvm`）仍然只构建 `core/paper/folia`，行为完全不变；
- Gradle 侧通过 `mavenLocal()` 消费 `wiki.yexin:yeow-runtime-core:0.9.0`（及其传递依赖
  `yeow-quickjs` / gson / snakeyaml），编译本模组；
- 模组 jar 用 `bundle` 配置把这些依赖**展开合并**进 `build/libs/yeow-neoforge-0.9.0.jar`
  （FML 只加载模组 jar 自身与声明依赖；普通库 jar 不会自动上类路径 —— 合并后
  `net/minecraft`、`net/neoforged` 的类**不会**被打进去，已在产物上校验）。

```bash
# 1) 先让 core 进本地 m2（改了 core 就必须重跑）
cd yeow-runtime/jvm && mvn -q -DskipTests install && cd -

# 2) 再构建模组（首次会下载 Minecraft/NeoForge 产物，约 2 分钟；之后增量 ~5s）
cd yeow-runtime/jvm/neoforge
gradle build            # → build/libs/yeow-neoforge-0.9.0.jar
```

| 项 | 要求 | 说明 |
| --- | --- | --- |
| JDK | **25** | NeoForge 26.1 的硬性要求；`java.toolchain` 已声明，Gradle 自动探测常见安装位置 |
| Gradle | 9.x（本机 9.4.1） | ModDevGradle `2.0.148`；仓库未带 wrapper（PoC 不引入二进制） |
| 网络 | 首次构建需要 | 拉取 NeoForge/Minecraft 产物。代理写在 `gradle.properties`（`systemProp.http(s).proxy*`），并在命令环境里导出 `HTTP(S)_PROXY`（NeoFormRuntime 走 JVM 代理设置） |

## 运行（开发服务器）

```bash
cd yeow-runtime/jvm/neoforge
# 首次：接受 EULA（run/eula.txt），否则服务端启动后立即退出
gradle runServer --no-daemon --console=plain

# 冒烟插件（手写 JS，不依赖 yeow-api）：打包 → 放进 run/yeow/
pwsh -File test-plugin/pack.ps1     # → run/yeow/neoforge-smoke-1.0.0.yeow.zip
```

观察点：`[Yeow/]` 运行时日志、`[neoforge-smoke]` 插件日志、`SMOKE-RESULT ok=… fail=… names=…`。

## 已实现（PoC 范围）

| 层 | 内容 |
| --- | --- |
| 平台桥 | `NeoForgeHost`：数据目录 `<gameDir>/yeow`、JUL→log4j 转发（避免两个 writer 抢 stdout 截断行）、`server.isSameThread()` / `server.execute`、`purgePlatformResources`、`syncCommands` |
| 调度器 | `NeoForgeScheduler`：三级优先级队列，`ServerTickEvent.Post` 每 tick 预算内消费；事件/补全自旋期 `drainDuringWait()` 无预算排空；Profile 插桩（任务耗时 + 队列深度）；卸载清理 |
| 任务 | `server.getVersion` / `getMaxPlayers` / `getMotd` / `broadcast` / `getTps`(null) / `player.get` / `getAll` / `sendMessage` / `getLocation` / `getHealth` / `setHealth` / `isOnline` / `hasPermission` / `world.getBlock` / `setBlock` / `getTime` / `setTime` |
| 事件 | `playerJoin` / `playerQuit` / `blockBreak`（`cancelled` 可回写）；拦截（等待 `event.complete`）与只读订阅两种模式 |
| 命令 | `command.register` / `unregisterAll` / `dispatch` / `tabComplete`（Brigadier 扁平 literal + greedy 参数，语义等价 Bukkit 的 `String[] args`）；`/yeow` 管理命令 |
| 权限 | `permission.register`（节点+默认值）/ `subscribeCheck` / `unsubscribeCheck` / `complete`；`player.hasPermission` 与命令执行统一走 Yeow 权限模型 |

## 权限模型（自洽，不依赖 NeoForge）

NeoForge 没有权限系统，因此**不发明平台策略**，直接收拢到 Yeow 已有的模型：

1. **节点与默认值**：`registerPermission` / `registerCommand` 的 `permission` 把
   `{ node, default }` 写进运行时注册表（`all` / `op` / `none`，缺省 `op`）。
2. **判定顺序**（`player.hasPermission`、声明了 `permission` 的插件命令、`/yeow` 之外的一切）：
   1. 询问 `onPermissionCheck` 订阅者（`permission.subscribeCheck`）——权限管理插件可返回任意逻辑，
      支持 async；
   2. **没人回答**（未注册检查器或返回空值）→ 按**节点默认值**：`all` → 允许、`none` → 拒绝、
      `op` → 26.1 的 OP 级权限（`COMMANDS_GAMEMASTER`），未注册节点按 `op`；
   3. 控制台恒为允许（与 Paper 一致）。
3. `/yeow` 管理命令用原版 OP 级判定（引导性质，不能依赖插件）。
4. 多个检查器都回答时以**最后一个**为准（与 Paper 相同，不保证顺序）。

## 扩展原则：可以暂时不做，但不能「做不到」

规范全覆盖是目标，PoC 只是先做一小撮。约定：

- 未实现的任务**返回明确的错误对象**（`Not implemented on neoforge: <type>`），绝不静默返回
  `null` 或假结果——插件侧能立刻看到"平台未实现"，而不是行为诡异。
- 每个"暂时不做"的能力都必须有**可落地的平台映射**，不允许因为 26.1 的 API 变化就变成死路。
  两个已验证的例子：
  - **世界时间**：26.1 移除了 `LevelData#getDayTime`，改为 **WorldClock** ——
    读 `Level#getOverworldClockTime()`、写 `ServerClockManager#setTotalTicks(WorldClocks.OVERWORLD)`，
    `world.getTime` / `world.setTime` 已按此实现；
  - **插件命令**：Bukkit 的 `CommandMap` 在 NeoForge 不存在，但 Brigadier 的
    `CommandDispatcher` 在服务端运行时可增删节点，`command.register` 已按此实现（含 Tab 补全）。

尚未实现（都有明确映射路径，属工作量而非能力缺失）：`entity.*`、`player.*` 的其余 setter/getter、
`inventory` / `scoreboard` / `pdc` / `bossbar` / `recipe`、`service.registerNative`、`world` 的
其余查询（tick 时间、天气、边界、区块）、`server.setMotd` 等。

## 26.1 的变化与坑（本次踩到的）

1. **无混淆**：MC 26.1 起不再混淆，ModDevGradle 用 `enable { disableRecompilation = true }` 直接
   编译 patched 产物；开发模式不再需要 mappings。
2. **`ResourceLocation` → `Identifier`**（`net.minecraft.resources.Identifier`）；
   `Registry#get(Identifier)` 返回 `Optional<Holder.Reference<T>>`，取方块用 `getValue(id)`。
3. **权限模型重写**：`CommandSourceStack` 没有 `hasPermission(int)`，改为
   `permissions().hasPermission(Permissions.COMMANDS_GAMEMASTER)`（`PermissionSet`）。
4. **方块破坏事件挪包**：`BlockEvent.BreakEvent` → `net.neoforged.neoforge.event.level.block.BreakBlockEvent`
   （实现 `ICancellableEvent`，`setCanceled`）。
5. **世界时间改为 WorldClock**：见上节；`LevelData` 只剩 `getGameTime()`。
6. **FML 只加载模组 jar**：core/quickjs/gson/snakeyaml 必须合并进模组 jar，否则 `NoClassDefFoundError`。
7. **控制台输出只有一个 writer**：不要让 JUL 直接写 `System.out`（会与 log4j 的 ConsoleAppender
   互相截断，实测日志行在句子中间被切断）——本实现转发到同名 log4j logger。

## 验证记录（2026-10-24，1.21.4→26.1.2 环境）

- `gradle build` 成功；产物 `yeow-neoforge-0.9.0.jar` 内校验：无 `net/minecraft`、
  无 `net/neoforged` 类泄漏，含 core 类、12 个 mod 类、QuickJS 原生库、`META-INF/neoforge.mods.toml`。
- `gradle runServer` 启动 26.1.2 + NeoForge 26.1.2.122：插件被扫描并加载，JS 线程执行
  `main.js` / `LOAD` 回调，**12/12** 冒烟断言通过（任务往返、未实现任务的明确错误、
  世界时间的读/写/回读、命令注册 + 控制台派发、事件订阅）。
- 命令执行载荷：`{"sender":{"name":"Server","uuid":"CONSOLE","isPlayer":false},"args":["hello","world"],"label":"poccmd"}`
  （与 Paper 形状一致）。
- 预警链路可用：运行时窗口产出后，`heartbeat.timeout` 告警以 `[Yeow/]` 行输出（插件在自旋测试中被判为
  未及时响应，符合预期）。
- **事件投递端到端已验证**（补上 26.1 configuration 阶段的 `pong` 应答后，假客户端可完成登录）：
  - `playerJoin` → `{"joinMessage":"","_eventId":"playerJoin#1","player":"<uuid>"}`
  - `playerQuit` → `{"quitMessage":"","_eventId":"playerQuit#2","player":"<uuid>"}`
  - 权限默认策略：`all` → `true`、`none` → `false`、未注册节点 → `false`（离线测试玩家不是 OP）。
- **注意时序**：订阅要在玩家加入**之前**注册（冒烟插件在 `LOAD` 后 1.5s 注册；客户端应在
  `SMOKE-RESULT` 出现后再连），否则 `playerJoin` 会早于 `event.subscribe` 而被漏掉——
  `playerQuit`（3s 后）仍会正常投递。
