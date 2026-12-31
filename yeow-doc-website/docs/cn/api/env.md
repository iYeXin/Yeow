# 环境信息（Env）

获取运行时环境信息——**纯本地读取，无往返**。

```js
import { getEnv } from 'yeow-api';

const env = getEnv();   // 同步返回（本地读取，不涉及 $send）
console.log(env.arch, env.minecraftVersion, env.yeow.version);
```

返回 `EnvInfo`：

| 字段               | 类型                  | 说明                                                                              |
| ------------------ | --------------------- | --------------------------------------------------------------------------------- |
| `cpus`             | number                | CPU 逻辑核心数（加载时快照）                                                      |
| `memory`           | number                | JVM 总内存（字节，加载时快照）                                                    |
| `arch`             | string                | 系统架构（如 `windows-x64` / `linux-x64` / `linux-arm64`）                        |
| `minecraftVersion` | string                | Minecraft 版本（如 `1.21.4`）                                                     |
| `yeow`             | { platform, version } | 运行时信息（如 `{ platform: 'paper', version: '0.9.0' }`）                        |
| `pluginDir`        | string                | 插件数据目录路径（Paper/Folia 平台如 `plugins/my-plugin`；Worker 中为主插件目录） |
| `spec`             | { level }             | 三档规范能力：`level` = `none` / `core` / `standard` / `extension`（运行时宣示的最高连续「已实现」档位；旧运行时缺失时按 `core` 兜底） |
| `capabilities`     | { tasks, events, text, formats, values } | 逐项支持度：`full`（完整）/ `approx`（已实现但有已声明近似）/ `none`（未实现）；未列出的条目视为 `none`；旧运行时缺失时为空表 |

> 环境信息是运行时在加载时注入的静态快照，读取不经过任何通道；需要时间请用
> `Date.now()` / `performance.now()`。实现方须在执行插件代码前注入 `__env`（见平台规范「全局变量」）。

## 能力探测：`supports(id)`

```js
import { supports } from 'yeow-api';

supports('task:player.setPlayerListName'); // 'full' | 'approx' | 'none'
supports('event:playerMove');              // 'full' | 'approx' | 'none'
supports('text:gradient');                // 文本能力（MiniMessage 渐变）
supports('format:item-meta-full');        // 格式能力（完整 ItemStack.meta）
supports('value:game-rules');             // 值域能力
```

- `id` 形如 `task:<taskType>`、`event:<eventKey>`、`text:<textKey>`、`format:<formatKey>`、`value:<valueKey>`（键与 `specifications/tiers.md` 的元数据及规范页一致；`text/formats/values` 也接受复数形式）。
- 运行时上报了 `capabilities` 时直接返回逐项支持度；**旧运行时**（未上报）按 **Core-only** 兜底：仅 Core 档条目返回 `full`，其余 `none`。因此插件可以始终用 `supports()` 探测，不必判断运行时版本/平台。
- 纯本地读取，无往返。
- 使用建议：只依赖 **Core** 的功能不需要探测；**Standard** 的关键行为（取消语义、精确字段、平台指标）对 `approx` 做降级；**Extension** 必须先探测再调用，并提供降级路径。
- `spec.level` 是运行时宣示的最高连续**已实现**（非 `none`）档位，按 tasks / events / text / formats / values 全部类别综合判断；Core 条目的 `approx` 表示该运行时尚未达到严格的核心一致性（参考运行时当前待修项见能力矩阵/各平台限制文档）。
