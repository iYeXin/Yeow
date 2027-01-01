# 概览

Yeow 是一个面向 Minecraft 服务端的插件开发框架，支持 Paper 与 [Folia](https://papermc.io/software/folia/)：插件使用 TypeScript / JavaScript 编写，运行时（QuickJS 引擎）为每个插件启动独立的 JS 线程，通过消息桥与游戏线程交互。

插件代码不阻塞服务器主线程，一个插件崩溃不影响其他插件。构建产出平台无关的 `.yeow.zip` 插件包，符合[平台规范](specifications/README.md)的运行时都能运行同一份插件。同一份插件包可在 Paper 与 Folia 间直接互换（Folia 服务器使用 Folia 版运行时，详见[进阶知识 · Folia](advanced/folia.md)）。

> Yeow Beta 已发布至 PaperMC Hangar：[https://hangar.papermc.io/iYeXin/Yeow/versions](https://hangar.papermc.io/iYeXin/Yeow/versions)

按角色选择入口：

## 按角色导引

| 你的角色         | 目标                               | 从这里开始                                                                                                      |
| ---------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **初学者**       | 了解 Yeow 能做什么、上手第一个插件 | [快速开始](getting-started.md) 从零创建项目并部署；[构建与分发](distribution.md) 了解两种产物格式               |
| **插件开发者**   | 日常写插件、查 API                 | [快速开始](getting-started.md) 掌握生命周期与异步/同步约定；[API 参考](api/README.md) 按模块查文档              |
| **进阶学习者**   | 理解底层机制、排查性能问题         | [进阶知识](advanced.md) 架构、线程模型、三级调度器；[运行时警告](runtime-warning.md) 告警类型与解决方案         |
| **依赖包开发者** | 封装可复用的 npm 包                | [编写依赖包](package-author.md) 包结构与资源封装；[封装 Service 的依赖包](package-service.md) 三类 Service 模式 |
| **插件使用者**   | 服务器管理员：安装与管理插件       | [运行时运维](operations.md) `/yeow` 管理命令与配置；[构建与分发](distribution.md) 部署方式              |
| **平台实现者**   | 实现 Yeow 兼容运行时               | [平台规范](specifications/README.md) 包结构、消息协议、任务/事件/运行时环境标准                                 |

## 文档地图

```
快速开始      getting-started.md     创建 → 开发 → 构建 → 部署（第一个插件、异步优先）
测试工具      testing.md             CLI / SDK / HTTP API、服务器夹具与测试桥
权限与安全    permissions.md          敏感权限声明、原生服务可信性与不可信开关
运行时运维    operations.md           /yeow 管理命令、运行时配置（config.yml）
API 参考      api/README.md           按模块分组的索引（Player / World / Event / Service …）
进阶知识      advanced.md             架构、线程模型、调度器、热重载、安全
构建与分发    distribution.md         .jar 与 .yeow.zip 两种格式、安装
编写依赖包    package-author.md       包结构、资源封装、构建自动处理
封装 Service  package-service.md      SDK / JS 服务 / 原生服务三种封装模式
运行时警告    runtime-warning.md      告警类型、原因、解决方案
路线图        todo.md                 开发调试工具 / Folia 支持 / Worker API（v1 规划）
平台规范      specifications/          协议层（包结构、消息、任务、事件、运行时）
```

## 关键概念速览

- **生命周期**：游戏 API 操作需在 `onLoad` 内进行；`onInit` 前仅注册回调
- **异步 API**：API 统一返回 `Promise`；批量读取字段使用 `await x.snap()`。
- **权限声明**：`fs` / `http` / 原生服务 / 资源解压等敏感操作需在 `yeow.config.json` 中声明，未声明调用返回错误
- **插件包**：`.yeow.zip` 平台无关，放入 `plugins/Yeow/` 自动加载，或通过 `/yeow install <url>` 安装

> 要求：Node.js 18.17+（开发）、Java 17+（运行时）。

> **版本范围**：目标运行环境为 Minecraft 1.18+。开发服务器默认使用 Paper 1.21.4，可在 `yeow.config.json` 的 `paperVersion` / `paperJar` 中调整。
