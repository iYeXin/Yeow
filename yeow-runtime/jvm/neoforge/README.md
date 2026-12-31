# Yeow Runtime · NeoForge（开发预览）

> **状态：开发预览（dev preview），不发布。** 服务端功能，当前覆盖 Minecraft **26.1 / 26.2 / 26.3**
> （NeoForge `26.1.2.122` / `26.2.0.93` / `26.3.0.97`）。目标是把「同一份 `yeow-runtime-core`
> + 同一份 `yeow-api` 插件，换平台/换 MC 版本也能跑」这条链路跑通，并把**还没对齐规范的部分**逐条
> 标出来（见下方「状态」与 `COVERAGE.md`）。版本号与运行时一致（`0.9.0`）。

## 状态（开发预览）

**规范覆盖**（`COVERAGE.md` 由 `coverage.mjs` 生成，`--check` 防漂移）：

| 维度 | 覆盖 | 说明 |
|---|---:|---|
| 规范游戏任务 | **215 / 218（99%）** | 余下 3 项：`recipe.add` / `recipe.remove`（需数据包 + `/reload`）、`player.setPlayerListName`（26.1 无 setter，需 accessor/mixin） |
| 控制帧（event/command/permission） | 11 / 11 | 事件拦截/订阅/回写、命令注册/别名/注销/派发、Tab 补全、权限节点/检查器/默认值 |
| 事件（`yeow-api` 的 `EventMap`） | **35 / 41（85%）** | 余下 6 个无上游事件（`blockFade`/`blockSpread`/`blockExplode`/`serverPing`/`projectileLaunch`/`playerResourcePackStatus`）——**开发预览阶段不补 mixin**，订阅时明确告警；`playerChat`（`ServerChatEvent` 改写/取消）与 `entityDamage`（`LivingIncomingDamageEvent` 取消/改伤害）已按核心合同实现 |
| 已知限制标记 | 26 项 | 源码 `// LIMITATION(26.1): …` 的汇总（事件近似、命名差异、物品 meta 子集等） |

**运行环境**：

- **专用服务端**：正常加载插件；
- **单人 / 局域网**：随集成服务端启动加载（同一个模组、同一套插件）；
- **纯客户端**（仅加入别人的服务器）：**不初始化运行时、不扫描/加载插件**——运行时延迟到服务端生命周期事件
  （`RegisterCommandsEvent` / `ServerStartedEvent`）才创建；退出世界时关闭并丢弃，重进重建。

**测试**（`full-neoforge` 档；不以通过率为目标，未实现项如实失败）：

| 项 | 结果 |
|---|---|
| 构建矩阵 | 26.1 / 26.2 / 26.3 全部通过；家族层 3 处分叉（`EntityHooks` / `ScoreboardHooks` / `RecipeHooks`） |
| 冒烟（26.1） | **16 / 16** |
| e2e `full-neoforge` | **132 passed / 6 failed**（~96s） |

剩余 6 项失败的性质：

1. `player-display` —— `player.setPlayerListName` 未实现（同上）；
2. `projectile-launch-event` / `block-explode-event` —— 无上游事件（需 mixin，暂不补）；
3. `client-sneak-event` —— 假客户端的 `player_input` 未被 26.1 服务端采纳（测试客户端/协议问题；
   运行时的事件推导本身正确）；
4. `entity-target-event` —— 偶发（僵尸生成失败，与运行时无关）；
5. `http:sweep-after-reload` —— 无控制台通道 → 重载探针被跳过（Gradle 开发服务器不转发 stdin）。

> 这些都在 `COVERAGE.md` 的「已知限制」或本节有记录；**不静默降级**。

## 多版本策略（NeoForge 与 Paper 的根本差异）

NeoForge 没有 Bukkit 那种跨版本稳定的插件 API：我们的平台层直接编译到 **MC 内部类 + NeoForge**，
每个 MC 行都可能改名/换包/换签名（26.1 就遇到了 `ResourceLocation`→`Identifier`、权限改
`PermissionSet`、`BreakEvent` 换包、世界时间改 WorldClock）。因此：

- **一个 MC 行 = 一个运行时 jar**（`yeow-neoforge-<mc>-<yeow版本>.jar`），`mods.toml` 的
  `versionRange` 锁到该行；这是硬约束，不做跨版本"一个 jar 通吃"。
- **Yeow 插件包（`.yeow.zip`）仍然只有一份**，跨 Paper/Folia/NeoForge 各版本通用；
  平台差异通过 `getEnv()`（platform/mc）让插件自行降级。
- **不为 MC 内部做反射兼容层**：编译期强制 + 版本层薄适配，比运行期反射更早暴露、更少静默坏。

## 分层：common（平台中立）+ versions/<mc>（薄版本层）

```
yeow-runtime/jvm/neoforge/
├── common/                         # 只依赖 core + JDK，**不 import MC/NeoForge**
│   └── src/main/java/yeow/neoforge/common/
│       ├── YeowRuntime             门面：装配平台桥 / 调度器 / 事件 / 权限 / 命令 / 任务表
│       ├── SchedulerCore           三级队列 + tick 预算 + 自旋排空 + Profile 插桩 + 清理
│       ├── EventDispatcher         订阅表 + eventId + 有界等待 complete + mods 回写
│       ├── PermissionModel         节点注册表 + onPermissionCheck + 默认值策略
│       ├── CommandBridge           命令注册表 + 权限判定 + 载荷 + 补全等待 + /yeow
│       ├── TaskTable               任务 switch（唯一一处；未实现 → 明确错误）
│       └── spi/                    ServerAccess · McOps · EventAdapter · CommandAdapter · LogSink
├── versions/
│   ├── _family26/                  # 26.x 家族共享的版本层（含 @Mod 入口）
│   │   └── src/main/java/yeow/neoforge/v26/
│   │       ├── YeowNeoForge        @Mod 入口 + 生命周期 + ServerTickEvent
│   │       ├── V26ServerAccess     线程/OP/命令同步
│   │       ├── V26McOps            任务用到的 MC 调用（玩家/世界/方块/时间）
│   │       ├── V26Events           3 个事件 → Yeow 载荷（含 cancelled 回写）
│   │       ├── V26Commands         Brigadier 注册/摘除/派发/同步
│   │       └── Log4jSink           JUL → log4j2（避免与 ConsoleAppender 抢 stdout）
│   ├── 26.1/  build.gradle + mods.toml
│   ├── 26.2/  build.gradle + mods.toml
│   └── 26.3/  build.gradle + mods.toml
├── test-plugin/                    手写冒烟插件（不依赖 yeow-api）+ pack.ps1 + client.mjs
├── build.mjs                       按版本构建 / 列出产物
└── README.md
```

**界限（改代码前先判断该放哪）**：

| 改动 | 位置 |
| --- | --- |
| 调度/等待/超时/权限模型/命令协议/任务 switch | `common`（一次改，所有版本生效） |
| 某个任务真正调用的 MC API | `V26McOps`（或对应版本的 family 目录） |
| 事件键 ↔ MC 事件的映射、载荷字段 | `V26Events` |
| Brigadier/sender/命令树 | `V26Commands` |
| 线程/OP/版本串 | `V26ServerAccess` |
| JDK 工具链、mappings、`mods.toml` 依赖范围 | `versions/<mc>/build.gradle` + `mods.toml` |

`common` 用 **JDK 21** 编译（26.x 用 JDK 25 消费没问题；未来的 1.20/1.21 也是 JDK 21），
因此它不会因某个新版本的语言特性把旧版本挡在门外。

## 加一个新 MC 行

1. 复制 `versions/26.1` → `versions/26.4`（改 `neo_version` + `mcLine`/`mcUpper`）；
2. 若仍属于 26.x 家族（`_family26` 能编译）→ 只改 build.gradle，**零 Java 改动**；
3. 若家族不兼容 → 把 `_family26` 复制成 `_family27`（或直接放到该版本目录），改版本层代码，
   在 build.gradle 里把 `srcDir` 指过去（**不要**两个来源目录同时提供同名类）；
4. `gradle :versions:26.4:build` → 编译错误就是升级清单；
5. `gradle :versions:26.4:runServer` + 冒烟插件 → `SMOKE-RESULT ok=… fail=…`。

**版本分叉**：只有真正分叉的类才需要单独一份；优先把差异收进 `McOps`/事件映射，而不是整包复制。

**未来的 1.20 / 1.21**：属于 26.1 之前的"有混淆"时代，版本层要额外处理 ModDevGradle 的 mappings
（`neoForge { … }` 里配 mappings/`parchment`、JDK 21），但 `common` 与四个 SPI 接口不变——
这正是把它拆出来的原因。

## 构建

```bash
# 1) 先让 core 进本地 m2（改了 core 就必须重跑）
cd yeow-runtime/jvm && mvn -q -DskipTests install && cd -

# 2) 构建指定 MC 行（首次会下载对应 MC/NeoForge 产物，约 1-2 分钟；之后增量 ~5s）
cd yeow-runtime/jvm/neoforge
gradle :versions:26.1:build      # → versions/26.1/build/libs/yeow-neoforge-26.1-0.9.0.jar
gradle :versions:26.2:build
gradle :versions:26.3:build
node build.mjs                   # 或：一次构建全部并列出产物
node build.mjs --mc=26.1         # 只构建一个
```

| 项 | 要求 | 说明 |
| --- | --- | --- |
| JDK | **25**（26.x 版本层）；common 用 **21** | `java.toolchain` 已声明，Gradle 自动探测常见安装位置 |
| Gradle | 9.x（本机 9.4.1） | ModDevGradle `2.0.148`；仓库未带 wrapper（开发预览不引入二进制） |
| 网络 | 首次构建需要 | NeoForge/Minecraft 产物。代理在 `gradle.properties`（`systemProp.http(s).proxy*`），另需 `HTTP(S)_PROXY` 供 NeoFormRuntime 使用 |

## 运行（开发服务器）

```bash
cd yeow-runtime/jvm/neoforge
gradle :versions:26.1:runServer --no-daemon --console=plain   # gameDir = versions/26.1/run
pwsh -File test-plugin/pack.ps1 -Mc 26.1                      # 冒烟插件 → versions/26.1/run/yeow/
```

首次需接受 EULA（`versions/<mc>/run/eula.txt`）。观察点：`[Yeow/]` 运行时日志、
`[neoforge-smoke]` 插件日志、`SMOKE-RESULT ok=… fail=… names=…`。

假客户端（`test-plugin/client.mjs`）可完成 26.1 的登录（configuration 阶段需回 `pong`，脚本已处理），
用于验证 `playerJoin` / `playerQuit` 与权限默认策略。

## 规范覆盖（[COVERAGE.md](COVERAGE.md)）

实现进度以**规范**为准（不是以 e2e 通过率为准）：`COVERAGE.md` 由
`node yeow-runtime/jvm/neoforge/coverage.mjs` 生成，逐项列出规范任务、控制帧、事件，并标注
✅ 已实现 / ⬜ 未实现 / `H` 仅在 Paper 参考实现里出现。

| 类别 | 已实现 / 总数 | 覆盖率 |
| --- | ---: | ---: |
| 规范游戏任务 | 215 / 218 | 99% |
| 控制帧（event/command/permission） | 11 / 11 | 100% |
| 事件（`yeow-api` 的 `EventMap`） | 34 / 41 | 83% |

改完实现后重跑生成器即可（`--check` 用于提交前校验是否漂移）。**不要手改 `COVERAGE.md`**。

> **已知限制**：源码里的 `// LIMITATION(26.1): …` 会被生成器汇总到 COVERAGE 的「已知限制」一节
> （当前 34 项：事件近似/无上游事件、gamerule 改名、物品 meta 子集、tab 列表名、自定义计分板不持久化、
> pdc/inventory/bossbar 未实现等）。改实现时同步删标记——这些是**待统一处理**的清单。

## 版本分叉（两处）

1. **`EntityHooks`**：26.3 把 `Entity#setInvulnerable` 改名为 `setPermanentlyInvulnerable`。
2. **`ScoreboardHooks`**：26.1 的队伍颜色是 `ChatFormatting`，**26.2+ 改成 `Optional<TeamColor>`**。

做法：家族共享目录只放能同时编译的代码；单点 API 差异写成小 hook，按版本放在
`versions/<mc>/src/main/java`（必要时 `_family26/src/compat/java` 供多版本共用），
**不要**把整包复制成 family。注意 `sourceSets.exclude` 会连版本目录自己的同名文件一起排除，不能用。
核心机制（事件拦截/订阅/回写、命令注册/别名/注销/派发、Tab 补全、权限节点/检查器/默认值）的
现状与落点也在这份文件里。

## 已实现（开发预览范围）

| 层 | 内容 |
| --- | --- |
| 平台桥 | 数据目录 `<gameDir>/yeow`、游戏线程、JUL→log4j、卸载清理、命令树同步 |
| 调度器 | 三级优先级队列，每 tick 预算消费；事件/补全自旋排空；Profile 插桩；插件卸载清理 |
| 任务 | `server.*`（version/maxPlayers/motd/broadcast/tps/getBlocks）；`player.*`（get/getAll/snap/sendMessage/getLocation/getWorld/getHealth/setHealth/getPing/getGamemode/setGamemode/getFood/setFood/getSaturation/getExp/setExp/getLevel/setLevel/getTotalExperience/giveExp/getWalkSpeed/setWalkSpeed/getFlySpeed/setFlySpeed/getAllowFlight/setAllowFlight/getFlying/setFlying/getDisplayName/setDisplayName/isSneaking/isSprinting/getBedLocation/teleport/performCommand/kick/getItemInMainHand/setItemInMainHand/getItemInOffHand/setItemInOffHand/isOnline/hasPermission）；`world.*`（get/getAll/snap/getBlock/setBlock/getTime/setTime/getEnvironment/getHighestBlockY/getSeed/getGameRules/getGameRule/setGameRule/getBorder/getDifficulty/setDifficulty/getStorm/setStorm/getThundering/setThundering/getSpawnLocation） |
| 世界 | `world.*` **47/47**（查询/方块/区块/区块快照/特效/边界/出生点）+ `chunk.*` 2/2 |
| 实体 | `entity.*` **39 项全量**（查找/属性/位置/状态/骑乘/生命/药水/速度/伤害/目标/装填） |
| 计分板 | `scoreboard.*` **24 项全量**（自定义板/Objective/Score/Team/玩家绑定；设置玩家板通过下发记分板包实现） |
| PDC | `pdc.*` **6 项全量**（玩家/实体/方块实体 `getPersistentData`；世界用 `<gameDir>/yeow/pdc/<world>.json`） |
| BossBar | `bossbar.*` **12 项全量**（create/destroy、title/progress/color/style/visible、玩家绑定、flag；自建 `ServerBossEvent` + GC 回收经 `InstanceRegistry`） |
| Inventory | `inventory.*` **17 项全量**（玩家物品栏 / 容器方块 / 自定义 GUI；自定义菜单是 `AbstractContainerMenu` 子类，点击可拦截并回写 `cancelled`） |
| 事件 | 35/41：玩家 19 + 实体 7 + 方块 2 + 库存 2 + 服务器 1（`inventoryClick` 只对自定义 Inventory 生效）；拦截 + 只读订阅 + 可回写 |
| 命令 | `command.register/unregisterAll/dispatch/tabComplete` + `/yeow` |
| 权限 | `permission.register/subscribeCheck/unsubscribeCheck/complete`；`player.hasPermission` 与命令执行共用 |

## 权限模型（自洽，不依赖 NeoForge）

1. **节点与默认值**：`registerPermission` / `registerCommand` 把 `{node, default}` 写进注册表
   （`all` / `op` / `none`，缺省 `op`）。
2. **判定顺序**：`onPermissionCheck` 订阅者优先（权限管理插件，可 async）→ 无人回答则按**节点默认值**
   （`all` 允许、`none` 拒绝、`op` 用 26.1 的 `PermissionSet` 判 OP；未注册按 `op`）→ 控制台恒允许。
3. 多个检查器都回答时以**最后一个**为准（与 Paper 一致）。
4. `/yeow` 用原版 OP 级判定（引导性，不能依赖插件）。

## 扩展原则：可以暂时不做，但不能「做不到」

- 未实现的任务返回明确错误（统一 `Not implemented: <type>`，错误对象 `code: not-implemented`），绝不静默 null/假结果。
- 每个暂缺能力都要有可落地映射（例：世界时间用 WorldClock；插件命令用 Brigadier）。
- 尚未实现（都有映射路径，属工作量）：`recipe`/`advancement`/
  `service.registerNative`、`player` 的 `playSound`/`sendTitle`/`sendActionBar`/`setPlayerListName`
  （26.1 的 tab 列表名没有对应 setter，需要换映射）、`world` 的 `getBiome`/`getChunkAt`/区块加载/
  `dropItem`/`setBorder*`/特效、`server.setMotd`。
- 事件侧：**35/41 已接**；余下 6 个（`blockFade`/`blockSpread`/`blockExplode`/
  `serverPing`/`projectileLaunch`/`playerResourcePackStatus`）NeoForge 26.1 **没有上游事件**，
  需要 mixin——订阅时明确告警，见 COVERAGE「已知限制」；`inventoryClick` 只对自定义 Inventory 生效（原版容器点击无上游钩子）。
- 口径说明：`world.getGameRules` 出参是 **camelCase**（26.1 的 `GameRule.id()` 是 snake_case，已转换），
  `getGameRule/setGameRule` 两种写法都接受；**26.x 改了部分规则名**（`doDaylightCycle`→`advanceTime` 等），
  已用别名兼容；`world.getHighestBlockY` 先取区块再读高度图（未加载区块的高度图会返回 minY）；
  物品只映射 `type/amount` 与 `displayName/lore/damage/unbreakable`。

## 26.1 的变化与坑

1. **无混淆**：`enable { disableRecompilation = true }` 直接编译 patched 产物，不需要 mappings。
2. **`ResourceLocation` → `Identifier`**；`Registry#get(Identifier)` 返回 `Optional<Holder>`，取方块用 `getValue`。
3. **权限模型重写**：`CommandSourceStack` 无 `hasPermission(int)`，改 `permissions().hasPermission(Permissions.…)`。
4. **方块破坏事件挪包**：`event.level.block.BreakBlockEvent`（`ICancellableEvent`）。
5. **世界时间改为 WorldClock**：`Level#getOverworldClockTime` / `ServerClockManager#setTotalTicks`。
6. **FML 只加载模组 jar**：core/common/quickjs/gson/snakeyaml 必须合并进模组 jar。
7. **控制台只有一个 writer**：JUL 直接写 `System.out` 会与 log4j 的 ConsoleAppender 互相截断——转发 log4j。

## 验证记录（2026-10-24）

- `gradle :versions:26.1:build` / `26.2` / `26.3` 全部成功；家族层除 **1 处 API 分叉**
  （26.3 的 `EntityHooks`，见上）外零改动——分层成立。
- 三条 `runServer` 冒烟（26.1 / 26.2 / 26.3）各 **12/12** 通过；任务面扩展后 26.1 冒烟 **16/16**
  （新增 `world.snap` / `getHighestBlockY` / `getGameRules` / `getBorder` 断言），命令载荷与 Paper 同形。
- `full-neoforge` e2e：**131 passed / 7 failed**（101s；`entity-target-event` 为偶发）。剩余失败集中在未实现的
  `world.getBiome|getChunkAt|dropItem`、
  无上游事件的 4 项（`projectileLaunch`/`blockExplode` 等）、`inventoryClick` 仅自定义 Inventory，以及
  `player.setPlayerListName` / `player.performCommand`（待查）/ `client-sneak`（待查）。
- 产物：`yeow-neoforge-<mc>-0.9.0.jar`；校验无 `net/minecraft`、`net/neoforged` 类泄漏，
  含 core/common 类（26.3：common 25 + 版本层 7）、QuickJS 原生库、`META-INF/neoforge.mods.toml`
  （版本范围锁到各自 MC 行，如 26.3 → `[26.3,26.4)`）。
- 26.1 额外验证：`playerJoin`/`playerQuit` 端到端投递（假客户端补 configuration 阶段 `pong` 后）；
  权限默认策略 `all`→true、`none`→false、未注册→false；预警链路（`heartbeat.timeout`）可用。

## e2e（测试套件）

NeoForge 已接入仓库的 e2e 套件（适配器 `tests/e2e/adapters/neoforge.mjs`）：

```bash
node tests/run.mjs full-neoforge --mc-version=26.1.2 --no-block-bench --timeout=300 \
  --java-home="C:\Program Files\Eclipse Adoptium\jdk-21.0.12.101-hotspot"
```

- 用 **Gradle 开发服务器**启动（无独立 server jar），gameDir 指到 `tests/e2e/.work/server-neoforge-<mc>/`
  （`-PyeowRunDir=<abs>`），插件包放 `<gameDir>/yeow/`；
- 插件数据目录 = `<gameDir>/plugins/<name>/`（core 的平台无关约定），运行时数据仍是 `<gameDir>/yeow/`；
- **无控制台通道**：Gradle 不转发 stdin → 套件跳过 `/yeow` 相关探针（RCON 是后续补齐方式）；
- 实测（2026-10-24）：**72 passed / 64 failed**（143s，两个插件均上报）。失败几乎全部是
  `Not implemented: <task>`（`code: not-implemented`）与只实现了 3 个事件所致——开发预览阶段**不以通过率为目标**，
  这条适配器用来验证"同一套 e2e 能在 NeoForge 上跑完并如实报告"。

















