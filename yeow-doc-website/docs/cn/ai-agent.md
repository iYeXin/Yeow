# AI 辅助启动指南（Agent）

面向 AI 代理：如何启动一个 Yeow 插件项目。

## Yeow 项目简介

用 TypeScript / JavaScript 编写 Minecraft 服务端插件。运行时（QuickJS 引擎，Java/Paper 插件）为每个插件启动独立 JS 线程，插件代码不阻塞服务器主线程。构建产出标准 Paper JAR（`plugins/`）与平台无关 `.yeow.zip`（`plugins/Yeow/`）。

## 如何启动项目

```bash
npm create yeow@latest -- -y --ts    # 创建项目（-y 非交互；--ts 使用 TypeScript）
cd my-plugin
npm install                          # 安装依赖
npm run dev                          # 启动 Paper 开发服务器（WebSocket 热重载 + source-map 错误定位）
```

- `--ts`：生成 TypeScript 项目，提供类型定义与类型检查
- `--name=xxx`：指定项目名；不带 `-y` 时交互式选择语言
- `npm run dev -- --stop=2m`：2 分钟后自动停止

## 调试工作流（AI 代理）

headless 模式适用于自动化脚本与 AI 代理：自动接受 EULA → 下载服务端 → 启动 → 检测加载完成 → 等待后命令自动结束，日志落盘、服务器进程可控：

```bash
npm run dev -- --eula --keep --timeout=2m --wait=30s --outfile=log.txt
```

- `--eula`：自动接受 EULA；`--timeout=2m`：加载超时（默认 2m，超时可能代表网络问题，检查代理或加大超时时间）；`--wait=30s`：加载成功后等待（默认 30s，时间到命令自动结束）；`--outfile=log.txt`：日志输出文件；`--keep`：命令结束后**保留服务器进程**
- 流程：输出 `Server PID` → 下载/启动 → 检测到 `Done (...)! For help` 视为加载完成 → 等待后命令结束
- 调试方式：1. 引导用户进入测试服务器进行真实测试；2. 启动 http-server，通过外部请求调试；3. 编辑源代码后终止进程并重启开发服务器（headless 无热重载）
- **加载成功后看日志**（`--outfile` 或控制台输出）；不需要服务器时按输出的 `Server PID` 杀死进程（`kill <pid>`）

## 测试与验证（AI 代理）

自动化测试见[测试工具](testing.md)。三种接入方式适用于不同阶段：

- **命令行工具**：适合手动模拟玩家与快速反馈，可用 `--json` 读取结果。
- **TypeScript SDK**：适合编写断言、覆盖多客户端场景并接入 `node:test` / Vitest 等测试框架。
- **HTTP API**：适合外部代理、其他语言或长驻测试服务通过 REST / SSE 控制虚拟客户端。

修改插件后应运行 `npm test` 或补充测试验证；真实协议执行与结构化输出可减少仅凭文档推断行为。

## 下一步

1. 编辑 `src/index.ts`——注册命令、事件、Worker 等（示例见 [快速开始](getting-started.md)）
2. `npm run build` → `dist/<name>-<version>.jar` + `.yeow.zip`
3. 部署：JAR 放服务器 `plugins/`；`.yeow.zip` 放 `plugins/Yeow/`（自动扫描加载）或 `/yeow install <url>`

## 如何查阅文档

| 资料                                           | 地址                                          |
| ---------------------------------------------- | --------------------------------------------- |
| **站点地图**（全部页面标题 + 摘要 + URL）      | https://cn.yexin.wiki/yeow/v1/sitemap         |
| **文档压缩包**（全量 Markdown）                | https://cn.yexin.wiki/yeow/v1/docs.zip        |
| 快速开始                                       | https://cn.yexin.wiki/yeow/v1/getting-started |
| 测试工具                                       | https://cn.yexin.wiki/yeow/v1/testing         |
| API 参考（索引）                               | https://cn.yexin.wiki/yeow/v1/api/            |
| 进阶（架构/线程/调度器）                       | https://cn.yexin.wiki/yeow/v1/advanced        |
| 平台规范（协议层）                             | https://cn.yexin.wiki/yeow/v1/specifications/ |

> **用法**：将本页内容或站点地图提供给 AI 编程助手，并说明需求（如“创建一个带 /back 命令的插件”），由助手完成项目创建、开发与调试。
