# 运行时运维

> 服主 / 服务器管理员视角：`/yeow` 管理命令、运行时配置（`config.yml`）、部署形态速查。插件开发者通常只需要[快速开始](getting-started.md)与[权限声明](permissions.md)。

## 插件管理命令

运行时提供 `/yeow` 命令，支持 Tab 补全：

> **平台范围**：`/yeow` 由 **Paper 系运行时（`yeow-runtime`）与 Folia 运行时（`yeow-runtime-folia`）共同提供**——
> 分派逻辑在 core 的 `AdminCommand`（含 Tab 补全），两个平台只做发送者适配与命令注册。Folia 上命令运行在
> region/全局线程上，重载、卸载、动态扩容等内部操作由运行时自动路由到正确的线程。

> **权限**：`yeow.admin`（管理命令：load / install / update / unload / uninstall / reload）与 `yeow.profile`（性能命令）均由运行时注册，**默认授予 OP**（可在权限插件中单独调整）。

| 命令                                     | 说明                                                                                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/yeow load <path\|url\|name>`           | **临时**加载插件包（`.yeow.zip` 或 JAR）。`<path>` 为本地路径；`<url>` 为直接指向 `.yeow.zip` 的下载地址（下载到缓存，不落盘到 `plugins/Yeow/`，重启后不保留）。路径找不到时依次回退：① `plugins/Yeow/<path>`；② `plugins/Yeow/<name>-<version>.yeow.zip`（忽略大小写，精确匹配优先） |
| `/yeow install <url>`                    | 下载并**安装**：重命名为标准格式 `<name>-<version>.yeow.zip` 保存到 `plugins/Yeow/`（下次启动自动扫描加载），并立即加载                                                              |
| `/yeow update <url>`                     | 下载并**强制替换**旧版本：扫描 `plugins/Yeow/` 内所有 `.yeow.zip`，按 `yeow.json` 中的 `name` 匹配旧版本 → 旧文件移入 `plugins/Yeow/.backup/` → 写入新版本；若插件正在运行则自动重载 |
| `/yeow unload <plugin\|all>`             | 卸载插件（与热重载相同的卸载逻辑，5s 强制终止）                                                                                                                                      |
| `/yeow uninstall <plugin>`               | 卸载并把对应 `.yeow.zip` 与插件数据目录 `plugins/<plugin>/` 一并移入 `plugins/Yeow/.backup/<时间戳>/`                                                                                  |
| `/yeow reload <plugin\|all> [path\|url]` | 重新加载。`<plugin>` 可选 `path` 或 `url` 从新来源加载（URL 为临时，不持久化）；`all` 按原路径全部重载                                                                               |
| `/yeow profile`                          | 性能快照（需 `profile.enabled: true` 开启全量分析）                                                                                                                                  |
| `/yeow track <plugin> <seconds>`         | 单插件深度追踪（需 `profile.enabled: true`）                                                                                                                                         |

```bash
/yeow load plugins/Yeow/my-plugin-1.0.0.yeow.zip              # 服务器运行时动态加载
/yeow load my-plugin-1.0.0.yeow.zip                           # 未找到路径时在 plugins/Yeow/ 下再找
/yeow load my-plugin                                          # 按名匹配 plugins/Yeow/my-plugin-<version>.yeow.zip（忽略大小写）
/yeow load https://example.com/my-plugin.yeow.zip             # 直接下载加载（临时，重启不保留）
/yeow install https://example.com/my-plugin.yeow.zip          # 下载并安装到 plugins/Yeow/（标准格式）
/yeow update https://example.com/my-plugin.yeow.zip           # 替换旧版本（旧包备份到 plugins/Yeow/.backup/）
/yeow reload my-plugin https://example.com/my-plugin.yeow.zip # 从新来源重载（临时）
```

> **`.yeow.zip` 优先规则**：Yeow 的管理命令（load / install / update / reload）以 `.yeow.zip` 为主要支持对象（JAR 仅 `load`/`reload` 支持本地路径）。**如果一个插件同时部署了模板 JAR（`plugins/<name>.jar`）和 `.yeow.zip`（`plugins/Yeow/`），两者会注册同一个插件名，产生冲突警告（重复加载被拒绝）**——需要手动解决：保留其一、移除另一个。

重复加载同名插件时输出警告并拒绝（无论通过自动扫描、命令还是模板 JAR 注册）。

## 运行时配置

首次启动后在 `plugins/Yeow/runtime/config.yml` 生成。Paper 平台参数在顶层，Folia 平台参数在 `folia:` 节（语义不同，互不混淆）：

```yaml
tick-budget-ms: 20               # 每 tick 任务时间预算（ms）
priority-ratios: [0.5, 0.3, 0.2] # 三级优先级比例
auto-demote: true                # 自动降级
demote-threshold: 200            # 降级阈值（次/秒）
idle-spin-us: 100                # 空闲自旋（us），0 关闭
task-sync-timeout-ms: 10000      # 同步 task 调用超时（ms），受服务器负载影响大，默认 10s

util:
  max-input-bytes: 268435456     # util 通道单次输入上限（原始字节，默认 256 MiB）
  max-output-bytes: 268435456    # gzip 解压输出上限（防压缩炸弹，默认 256 MiB）

native-service-allow-untrusted: true  # 允许加载不可信原生服务（默认 true，加载时警告；false = 申请 registerNative 权限的插件拒绝加载）。

assets:
  cache-enabled: true          # 插件包内存缓存（assets 通道/原生解压走内存，默认启用；false = 每次 ZipFile 直读）。
  cache-max-bytes: 31457280    # 内存缓存阈值（默认 30 MiB）；超过此大小不再缓存到内存（回退 ZipFile 直读）；<=0 = 不限制。

profile:
  enabled: false                 # 全量性能分析（逐任务采集），默认关闭
  warnings-enabled: true         # 预警引擎（默认开启，与全量分析独立）
  warn-cooldown-seconds: 1800    # 提醒窗口（30min）：窗口内最多提醒 warn-max-prints 次
  warn-max-prints: 3             # 同一 (code, 插件) 每个窗口的输出上限；超出后只计数（0 = 从不输出）
  latency-warn-threshold-ms: 200 # 心跳超时阈值（ms）
  event-slow-threshold-ms: 2000  # 事件响应警告阈值（ms；超时仍为 5000）
  tab-slow-threshold-ms: 500     # 补全响应警告阈值（ms；超时仍为 1000）
  callback-timeout-event-ms: 5000 # 事件回调等待上限（ms，运行时生效）
  callback-timeout-tabcomplete-ms: 1000 # 命令补全等待上限（ms，运行时生效）
  suspend-warn-seconds: 30       # 插件挂起检测阈值（s）
  backlog-threshold: 35          # 扩容信号：40 tick 中积压次数阈值
  backlog-window-ticks: 40
  scheduler-saturation-pct: 80   # 调度饱和告警百分比（仅 Paper——Folia 的 tick 耗时是跨区域合计，见 runtime-warning.md）

  scaler:
    enabled: true                # 动态扩容（仅 Paper：Folia 按固定 folia.tick-budget-ms 派发，无扩容）
    expansion-factor: 1.3        # 每次扩容倍数
    max-multiplier: 3.0          # 最大扩容上限

test:
  enabled: false                 # 开发/测试桥，默认关闭；开启后仅监听 127.0.0.1 随机端口
  port: 0                        # 0 = 系统分配；实际地址/token 写入 plugins/Yeow/test-endpoint.json

folia:
  tick-budget-ms: 20             # 每 50ms 窗口内调度器活跃的物理时间上限（ms）
  max-inflight: 100              # 同时投递未完成任务上限
  scheduler-idle-wait-us: 2000   # 调度循环空闲阻塞等待上限（us）
  migration-threshold: 2         # 热点迁移阈值（连续非本区域任务数）
```

> **运行时配置目录写保护**：`plugins/Yeow/runtime/` 目录（含 `config.yml`）受 fs 写保护——插件无法通过 fs API 修改其中的文件。

> **配置平滑升级**：运行时加载时若发现已有配置缺失字段，会自动与默认配置合并后写回（用户原有值保留），新版本新增配置项无需手动补写。

> **测试桥（`test.enabled`）**：仅供开发/测试使用，生产应保持关闭。启用后运行时只监听 `127.0.0.1` 的随机端口，随机 token 写入 `plugins/Yeow/test-endpoint.json`；提供状态/插件列表、控制台命令（Paper/Folia）、插件 load/reload/unload、日志环，以及插件侧测试钩子（`yeow-api` 的 `test.ready(data)`、`test.emit`、`test.handle`，由测试脚本通过探针反向调用）。虚拟客户端仍按真实协议连接，不是服务端作弊通道。Node 侧可用 `@yeow/test-client` 的服务器夹具与 `TestBridgeClient` 自动发现 endpoint。

## 告警与性能分析

运行时健康检测（心跳超时、事件/补全超时、插件挂起、队列积压、调度饱和）与性能分析命令的完整说明见[运行时警告指南](runtime-warning.md)。

## 部署形态速查

| 形态                  | 放置位置        | 说明                                                 |
| --------------------- | --------------- | ---------------------------------------------------- |
| 标准 JAR              | `plugins/`      | 与原生 Java 插件部署一致（需同时安装 Yeow 运行时）   |
| `.yeow.zip`           | `plugins/Yeow/` | 启动自动扫描加载；**平台无关**（Paper / Folia 通用） |
| `/yeow install <url>` | `plugins/Yeow/` | 一键下载安装，重启保留                               |

分发与检查清单见[构建与分发](distribution.md)。
