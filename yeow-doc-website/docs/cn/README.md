# Yeow v0

> 英文文档站为只读归档，不再常规更新；内容以中文文档为准（英文站：[en.yexin.wiki/yeow/v1](https://en.yexin.wiki/yeow/v1/)）。

**用 TypeScript / JavaScript 编写 Minecraft 插件，运行时基于 QuickJS。**

Yeow 是面向 Minecraft Paper 服务器的插件开发框架。插件使用 TypeScript 或 JavaScript 编写，运行在独立的 QuickJS 线程中，通过消息桥与游戏主线程交互；每个插件拥有独立上下文与生命周期。

```bash
npm create yeow@latest -- -y     # 创建项目
cd my-plugin
npm install
npm run dev                      # 启动开发服务器并热重载
npm run build                    # 产出 Paper JAR 与 .yeow.zip
```

---

## 主要特性

### 工程化与开发体验

- **TypeScript 类型**：命令参数、事件载荷与 API 返回值均有类型定义。
- **npm 生态**：插件逻辑与资源可封装为 npm 包复用；`assets/` 按依赖项划分命名空间。
- **热重载**：修改 `src/` 或 `assets/` 后自动重建并加载；生产环境使用 `/yeow reload` 与 `/yeow unload`。
- **构建产物**：`npm run build` 产出 Paper JAR 与 `.yeow.zip`。JAR 放入 `plugins/`；zip 放入 `plugins/Yeow/` 自动加载，或通过 `/yeow install` 安装。
- **权限声明**：`fs:server.*`、`fs:outer.*`、`http:*`、`service:registerNative` 等节点需在配置中声明，未声明时调用返回错误。

### 线程与调度

- 每个插件运行在独立的 QuickJS 线程中，插件之间不共享 JS 上下文。
- 游戏操作经消息桥调度到游戏线程；插件代码不阻塞服务器主线程。
- 三级优先级调度器（HIGH/NORMAL/LOW）使用时间片预算与自动降级。
- 跨线程操作返回 `Promise`；批量读取字段时使用[只读快照](api/player.md#只读快照snap)。

### 跨平台

- `.yeow.zip` 为平台无关包，包含脚本、资源、元信息与权限声明。
- 同一插件包可用于 Paper 与 [Folia](https://papermc.io/software/folia/)；Folia 需安装对应的运行时。
- Folia 运行时使用区域化调度器，插件 API 与 Paper 一致；详见[Folia 支持](advanced/folia.md)。
- 运行时可由其他平台实现，参见[平台规范](specifications/README.md)。

### 原生扩展与运行时能力

- **Native Service**：插件可携带原生程序，由运行时按平台提取并启动，通过 `registerNativeService` 注册。
- **运行时检测**：提供心跳超时、事件与补全超时、插件挂起告警以及队列积压扩容。

---

## 文档与工具链

| 文档                                 | 说明                                           |
| ------------------------------------ | ---------------------------------------------- |
| [快速开始](getting-started.md)       | 创建项目 → 开发 → 构建 → 部署                  |
| [测试工具](testing.md)               | CLI、SDK、HTTP API、服务器夹具与测试桥         |
| [构建与分发](distribution.md)        | JAR / `.yeow.zip` 两种格式与安装               |
| [权限与原生服务可信性](permissions.md) | 敏感权限声明、SHA-256 可信性、原生服务不可信开关    |
| [运行时运维](operations.md)          | `/yeow` 管理命令、运行时配置（config.yml）     |
| [API 参考](api/README.md)            | 按模块分组的索引                               |
| [编写依赖包](package-author.md)      | 包结构、资源、构建自动处理                     |
| [封装 Service 的依赖包](package-service.md) | SDK / JS 服务 / 原生服务三种封装模式     |
| [进阶知识](advanced.md)              | 架构、线程模型、调度器                         |
| [平台规范](specifications/README.md) | 协议层（其他运行时实现者参考）                 |

**工具链**：`create-yeow` 脚手架、dev-server 与构建工具，参见 [CLI 参考](cli.md)。要求：Node.js 18.17+（开发）、Java 17+（运行时）。

**运行时下载**：[Hangar](https://hangar.papermc.io/iYeXin/Yeow/versions) · **项目源码**：[GitHub](https://github.com/iyexin/yeow)
