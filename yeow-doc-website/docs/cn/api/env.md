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
| `yeow`             | { platform, version } | 运行时信息（如 `{ platform: 'paper', version: '0.5.0' }`）                        |
| `timestamp`        | number                | epoch 毫秒时间戳（小数部分为微秒，微秒精度；**每次调用本地计算**）                |
| `pluginDir`        | string                | 插件数据目录路径（Paper/Folia 平台如 `plugins/my-plugin`；Worker 中为主插件目录） |

> **为什么它是同步的而别的不是**：静态字段由运行时在加载时注入 `__env`，`timestamp` 由本地高精度时钟
> 计算——`getEnv()` 不经过任何通道、不阻塞、也没有跨线程往返。它是"纯本地调用"（与 `Player.inventory`
> 同类），不是被移除的那种同步 API。
>
> 实现方须在执行插件代码前注入 `__env`（见平台规范「全局变量」）。
