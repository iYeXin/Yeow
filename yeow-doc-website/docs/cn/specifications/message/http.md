# HTTP 通道

HTTP 客户端和简易 HTTP 服务端。

> **权限**：http 通道**默认拒绝**，插件必须在 `yeow.json` 的 `permissions` 中声明 `http:*`（全部）或具体节点（如 `http:requestAsync`、`http:listen`）。未声明调用返回 `Permission denied: http:<op>`。注意：`fetch` 底层使用 `requestAsync`，同样受约束。

## 客户端请求

### 同步请求 (`request`)

- **请求**：
```json
{
  "url": "https://api.example.com/data",
  "method": "GET",
  "headers": { "Authorization": "Bearer xxx" },
  "body": "<body>"
}
```
- **返回**：
```json
{
  "status": 200,
  "headers": { "content-type": "application/json", ... },
  "body": "<response body>"
}
```

| 字段 | 必填 | 默认 | 说明 |
|------|------|------|------|
| `url` | 是 | — | 请求 URL |
| `method` | 否 | `GET` | HTTP 方法 (`GET`, `POST`, `PUT`, `DELETE`) |
| `headers` | 否 | `{}` | 请求头 |
| `body` | 否 | `null` | 请求体字符串；`encoding: 'base64'` 时视为 base64 编码的二进制（解码后原样写出，与 `respond` 同语义） |
| `encoding` | 否 | `'utf8'` | 请求体解释：`'utf8'`（默认，文本）/ `'base64'`（base64 二进制） |
| `timeout` | 否 | `0`（运行时默认：连接 5s / 读取 10s） | 超时毫秒数（连接与读取） |

失败返回 `{ "err": "<message>" }`（通用错误格式）。

### 异步请求 (`requestAsync`)

`fetch()` 函数的底层实现。与同步请求格式相同（含可选 `timeout`），增加 `cb` 字段：

```json
{
  "url": "...",
  "method": "GET",
  "headers": {},
  "body": null,
  "encoding": "utf8",
  "responseType": "text",
  "timeout": 3000,
  "cb": "<callbackId>"
}
```

- **可选的 `responseType`**：`"text"`（默认，UTF-8 解码）或 `"base64"`（原始字节 base64 承载）。
- 结果通过 `cb` 通道异步投递，格式为 `{ "status": <int>, "headers": {...}, "body": "<body>" }`；失败为 `{ "err": "<message>" }`。

---

## HTTP 服务端

### `listen`

启动 HTTP 服务器。

- **请求**：
```json
{
  "callbackId": "<cbId>",
  "port": <int>
}
```
- `callbackId`（**必填**）：请求到达时的回调目标；缺失返回 `{ "err": "listen requires callbackId" }`。
- `port`：`0` 表示由系统分配，实际端口见返回值。
- `pluginName`：**协议遗留、运行时接受但忽略**（`serverId` 由运行时用插件**自身**名字构造）——可选，缺失不影响。
- **返回**：`{ "serverId": "<serverId>", "port": <int> }` (port=0 时返回实际分配端口)

有请求到达时，通过 `cb` 向 JS 投递回调数据：

```json
{
  "connId": "<connId>",
  "serverId": "<serverId>",
  "method": "GET",
  "path": "/api/hello",
  "query": "name=test",
  "headers": { "host": "localhost:8080" },
  "body": "<request body>"
}
```

### `respond`

响应 HTTP 请求。

- **请求**：
```json
{
  "serverId": "<serverId>",
  "connId": "<connId>",
  "status": 200,
  "headers": { "Content-Type": "application/json" },
  "body": "<response body>",
  "encoding": "utf8"
}
```
- **返回**：`"true"`

- `body`：响应体字符串。`encoding` 为 `"utf8"`（默认，文本）或 `"base64"`（body 视为 base64 编码的**二进制**数据，解码后按字节原样写出——Content-Length = 解码后字节数，用于资源包等二进制文件）：

```json
{
  "serverId": "<serverId>",
  "connId": "<connId>",
  "status": 200,
  "headers": { "Content-Type": "application/zip", "Content-Disposition": "attachment; filename=\"rp.zip\"" },
  "body": "<base64 编码的二进制内容>",
  "encoding": "base64"
}
```

> **未响应超时（2026-08-13）**：JS 侧收到请求回调后若在 **30 秒**内未调用 `respond`（handler 崩溃/漏调），运行时自动以 `503` 关闭该连接并移除（防止连接与内存泄漏）。清扫任务与插件执行单元**同生命周期**（每个插件线程启动时注册，默认间隔 10s、超时 `http.pending-timeout-ms`，见运行时配置），因此**热重载后依然生效**（旧实现用"首次 `listen` 时注册一次"的守卫，重载后清扫会永久失效）。

### `close`

关闭 HTTP 服务器。

- **请求**：`{ "serverId": "<serverId>" }`
- **返回**：`"true"`
