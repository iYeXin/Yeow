# Debug 通道

调试、错误上报和连接诊断。

## `report`

JS 侧统一上报（`type` 区分种类）。运行时在开发模式下转发给开发服务器做 source-map 解析，
并**始终**在服务器日志打印一行 `[插件] JS Error|Warning: …`（生产环境唯一的可见出口）。

- **请求**：`{ "t": "report", "p": { "type": "jserror" | "warning", "message": "<msg>", "stack": "<stack>", "fileName": "<f>", "lineNumber": <int>, "columnNumber": <int>, "context": "<text>"?, "code": "<code>"?, "details": { … }? } }`
- **返回**：`null`

| 字段 | 必填 | 说明 |
| ---- | ---- | ---- |
| `type` | 否 | `jserror`（默认）= 错误（未捕获异常 / `logError()`）；`warning` = **JS 侧用法告警**（`reportWarning()`，主要由 yeow-api 自动检测）；未知值按 `jserror` 处理 |
| `message` | 是 | 说明文本 |
| `stack` / `fileName` / `lineNumber` / `columnNumber` | 否 | 位置信息（缺失时运行时从 `stack` 兜底解析） |
| `context` | 否 | 附加说明（dev-server 头部显示） |
| `code` | 否 | 告警的稳定标识（`warning` 用）：`event.write-after-release`、`event.write-readonly` … |
| `details` | 否 | 结构化附加信息（事件类型、被丢弃的字段名等），dev-server 一并展示 |

> **兼容**：`reportError` 是 0.9.0 之前的旧名（插件里自带的旧 `yeow-api` 副本仍会发它）——
> 载荷没有 `type`，按 `jserror` 处理。

**开发模式转发**：runtime → dev-server 的 WebSocket 消息类型为 `js-error` / `js-warning`
（后者带 `code` 与 `details`）。

**为什么需要 `warning`**：这类问题**不会抛错**——修改被静默丢弃，作者只会看到"改了不起作用"。
自动检测把它变成一条带 code 的日志，dev-server 还能按 source-map 定位到注册点。

## `pong`

调试 ping 响应。运行时通过消息队列向 JS 投递 `DEBUG ping` 心跳，JS 端响应此操作测量往返延迟。

- **请求**：`{ "t": "pong" }`
- **返回**：`null`

## `payload`

任意载荷回显（基准测试 / 往返延迟测量）。插件线程直接处理，**内容即原样返回**（零解释）。

- **请求**：`{ "t": "payload", "p": <任意 JSON> }`（`p` 可为对象 / 数组 / 字符串 / 数字 / null；可含 `cb`）
- **返回**：`<原载荷>`（同步回显）；含 `cb` 时经回调异步回投原载荷
- Worker 线程同样支持（Worker 内本地处理回显）

## `command`（运行时内部测试节点）

运行时内部测试入口，JS 侧可提交。生产环境下此节点不可用。具体指令属运行时内部实现，不在此文档列出。不对稳定性做出任何保证。任何插件不应依赖其内部行为。

- **请求**：`{ "t": "command", "p": { "cmd": "<指令名>", ...指令参数 } }`

## `DEBUG` 消息（运行时 → JS）

运行时通过消息队列向 JS 投递 `DEBUG` 类型消息。JS 端 `$hm` 在收到 `t === 'DEBUG'` 时处理。

当前支持：

- `$hm(t="DEBUG", p="ping")` → JS 应立即响应 `$send('debug', 'pong')`

**心跳检测**：运行时周期性（默认每 1 秒一个窗口）向每个插件 JS 线程发送一次 `DEBUG ping`，并记录 pong 往返时间。单次往返超过 `latency-warn-threshold-ms`（默认 200ms）触发 `heartbeat.timeout` 警告；连续 `suspend-warn-seconds`（默认 30s）无任何响应升级为 `plugin.hung`（线程挂起）。阈值在运行时 `config.yml` 的 `profile` 段配置，详见 [运行时警告指南](../../runtime-warning.md)。
