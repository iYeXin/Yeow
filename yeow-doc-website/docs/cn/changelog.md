# 更新日志

> 记录自 2026-08-08 起的版本与功能变更。详细技术记录见仓库根目录 `changelog.md`。

---

## 2027-01-01

### 0.9.1

- 运行时：新增默认关闭的本地测试桥与插件测试钩子（`test.ready` / `test.emit` / `test.handle`）；Paper 与 Folia 均提供 `/yeow` 管理命令。
- `yeow-api 0.9.1` 与 `create-yeow 0.9.1`：导出测试 API；模板新增 `npm test`，并同步 0.9.1 运行时与模板资产。
- `create-yeow 0.9.2`：模板开发服务器简化为前台运行（生命周期跟随终端）与后台运行（`--start` / `--stop` / `--list` / `--log`）两种模式；移除旧 headless 参数，后台模式隐藏 Windows 控制台窗口。
- `@yeow/test-client 0.1.3`：支持 ActionBar / BossBar / Scoreboard / 按窗口 Inventory / Recipe / Advancement 状态观察与等待辅助；修复 1.19.4–1.20.4 离线命令（last-seen ack）与 1.21.8+ 潜行（`player_input` bitflags），并修正 1.21.4 潜行路由。
- 运行时 0.9.1 已发布至 Hangar 与 Modrinth，支持 Minecraft 26.3。

### Paper 26.3 与虚拟客户端

- 运行时文本组件兼容 Adventure 4/5；测试与协议层支持 Paper 26.3（JDK 25）。
- 新增 `@yeow/test-client`：基于 Minecraft 真实协议的虚拟客户端，提供 TypeScript SDK、本地 daemon/CLI 与原始协议访问，支持 1.18.2–26.3。
- 限制：离线测试服务器需要 `online-mode=false`；部分命令与动作仍取决于服务端权限与测试插件。

## 2026-12-31

### 0.9.0 发布与核心语义修复

- 0.9.0 运行时发布至 Hangar 与 Modrinth。
- 修复 `playerChat` 改写/取消与 `entityDamage` 取消、伤害类型值域；统一游戏规则、文本入口、Folia 世界查询与错误码。
- 新增跨平台兼容与三档规范文档、能力查询（`supports()`）与统一错误语义。
- 关联包迁移至独立仓库 `iYeXin/yeow-packages`。

## 2026-12-18

### 三档规范

- 引入 Core / Standard / Extension 三档规范、值域分档与能力查询（`getEnv().spec`、`supports()`）。
- 新增核心条目清单与能力矩阵；运行时错误对象补充 `code`，未实现任务统一返回 `Not implemented: <type>`。

## 2026-10-23 ~ 2026-10-24

### 0.9.0（破坏性）

- 事件注册改为 `event.on`（默认）、`event.manual`（异步结束）、`event.subscribe`（只读）；移除 `eventWatch` / `eventIntercept`；新增 `event` 与 `command` 命名空间。
- `Material` / `Gzip` 改为小驼峰；命令补全选项改为 `manualComplete`。
- `debug.reportError` 改为 `debug.report`（`jserror` / `warning`）；新增 `reportWarning()`，检测事件释放后的字段写入。
- 告警按 `(code, 插件)` 在 30 分钟窗口内最多输出 3 次，并附带计数。
- Folia 支持 `/yeow` 管理命令与告警采集；`scheduler.saturated` 在 Folia 停用。
- NeoForge 开发预览支持 26.1 / 26.2 / 26.3。
- 版本统一为 0.9.0。

## 2026-10-17

### 0.8.0（破坏性）

- 移除全部同步 API 与 `callBatch`；字段读写统一为 `await getXxx()` / `await setXxx()`。
- 事件注册拆分为订阅与拦截；新增 `player.snap()` / `entity.snap()` / `world.snap()` 只读快照。
- 权限检查从事件体系移出为 `onPermissionCheck()`。
- 命令与权限注册改为返回 `Promise`；`event.complete` 与补全响应改为无回复帧。
- `getEnv()` 移除 `timestamp` 字段。

## 2026-09-24 ~ 2026-09-27

### 0.7.0

- 消息协议统一为 `$send(channel, t, p)` 上行与 `$hm(t, p, r)` 下行。
- 运行时编译目标调整为 Java 17；Folia 增加任务回收，事件与同步调用不再互锁。

## 2026-09-13 ~ 2026-09-19

### 0.6.1 / 0.6.2

- 卸载流程明确为优雅退出、超时、强制中断与隔离；补充线程安全约束与不可捕获中断的说明。
- `getEnv()` 时间戳字段由 `now` 改为 `timestamp`（毫秒）。

## 2026-09-12

### 0.6.0（破坏性）

- 原生服务改为 TCP 帧协议；service API 改为面向对象的插件/原生服务句柄。
- 新增原生 polyfill（`performance`、`TextEncoder` / `TextDecoder`）与 Worker 权限、销毁 API。
- 原生服务清单校验与权限门控；移除实验性 Java 插件集成接口。
- 新增 `assets` 内存缓存上限与 `/yeow load` 的本地路径回退。

## 2026-09-06

### 0.5.3

- 资源加载增加内存缓存；修复 `__plugin.version` / `author`；移除原生动态审批并改为配置开关。
- 配置缺失字段自动合并写回。

## 2026-08-26

### 0.5.2

- 新增挂起自恢复：持续告警后自动重载；修复调度器预算扩容编码。
- 文档补充：`setMotd` 写入 `server.properties`；动态 MOTD 使用 `serverPing` 事件回写。

## 2026-08-21

### 0.5.1

- 修复 Paper 26.2 上 Adventure `TranslatableComponent.args()` 的兼容问题。
- 模板依赖与内置运行时同步至 0.5.1。

## 2026-08-20

### 0.5.0

- `yeow-api` / `create-yeow` / `yeow-runtime` / `yeow-template` 统一升版；模板依赖 `yeow-api ^0.5.0`。
- BossBar 与 Scoreboard API 改为面向对象；药水、进度与音效 API 上移为实例方法，目标参数接受对象。
- 值域附录调整；新增 `Material.getMaxDurability`；开发模式热重载可重新加载权限。

## 2026-08-17 ~ 2026-08-19

### 0.4.x

- `http.request` 响应体改为 `Uint8Array`，`fetch` 按需解码；移除 `requestSync`。
- 新增 `player.sendBlockChange`、`world.isChunkGenerated`；移除 `Player#setBorder`。
- `$_send` 闭包化，仅保留 `$send`；新增 `debug:payload`；移除 dev-server 代理。
- Player 继承 LivingEntity / Entity；修复主手物品空属性与并发事件字段回写。

## 2026-08-15 ~ 2026-08-16

### 0.4.0

- 值域附录调整为平台枚举与版本变迁域。
- 新增 `yeow-fflate 0.3.1` ZIP 读取；HTTP 服务器响应支持 JSON、文本、HTML 与二进制。
- `fs.list` 仅返回条目名；HTTP 服务器响应支持 JSON、文本、HTML 与二进制。
