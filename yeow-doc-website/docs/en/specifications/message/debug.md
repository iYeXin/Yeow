# Debug Channel

Debugging, error reporting, and connection diagnostics.

## `report`

Unified JS-side reporting (`type` selects the kind). In development mode the runtime forwards it to the
development server for source-map resolution, and it **always** prints one line
`[plugin] JS Error|Warning: …` to the server log (the only visible exit in production).

- **Request**: `{ "t": "report", "p": { "type": "jserror" | "warning", "message": "<msg>", "stack": "<stack>", "fileName": "<f>", "lineNumber": <int>, "columnNumber": <int>, "context": "<text>"?, "code": "<code>"?, "details": { … }? } }`
- **Return**: `null`

| Field | Required | Description |
| ----- | -------- | ----------- |
| `type` | No | `jserror` (default) = error (uncaught exception / `logError()`); `warning` = **JS-side usage warning** (`reportWarning()`, mostly detected automatically by yeow-api); unknown values are treated as `jserror` |
| `message` | Yes | Human-readable text |
| `stack` / `fileName` / `lineNumber` / `columnNumber` | No | Location (the runtime falls back to parsing `stack`) |
| `context` | No | Extra description (shown in the dev-server header) |
| `code` | No | Stable identifier for warnings: `event.write-after-release`, `event.write-readonly`, … |
| `details` | No | Structured extras (event type, dropped field names, …), printed by the dev-server |

> **Compatibility**: `reportError` is the pre-0.9.0 name (old `yeow-api` copies bundled inside plugins still
> send it) — its payload has no `type` and is treated as `jserror`.

**Dev-mode forwarding**: the runtime → dev-server WebSocket message types are `js-error` / `js-warning`
(the latter carries `code` and `details`).

**Why `warning` exists**: these problems **do not throw** — the write is silently dropped and the author just
sees "my change did nothing". Automatic detection turns it into a code-tagged log line, and the dev-server can
source-map it back to the registration site.

## `pong`

Debug ping response. The runtime delivers `DEBUG ping` heartbeats to JS through the message queue, and the JS side responds with this operation to measure round-trip latency.

- **Request**: `{ "t": "pong" }`
- **Return**: `null`

## `payload`

Arbitrary payload echo (benchmarking / round-trip latency measurement). Handled directly by the plugin thread; **the content is returned as-is** (zero interpretation).

- **Request**: `{ "t": "payload", "p": <any JSON> }` (`p` may be an object / array / string / number / null; may contain `cb`)
- **Return**: `<original payload>` (synchronous echo); when `cb` is present, the original payload is echoed back asynchronously through the callback
- Also supported on Worker threads (the echo is handled locally within the Worker)

## `command` (runtime-internal test node)

A runtime-internal test entry point that the JS side may submit. This node is unavailable in production. The specific commands are runtime-internal implementation details and are not listed in this document. No stability guarantees are provided. No plugin should rely on its internal behavior.

- **Request**: `{ "t": "command", "p": { "cmd": "<command name>", ...command arguments } }`

## `DEBUG` Messages (runtime → JS)

The runtime delivers `DEBUG`-type messages to JS through the message queue. The JS-side `$hm` handles them when `t === 'DEBUG'`.

Currently supported:

- `$hm(t="DEBUG", p="ping")` → JS should immediately respond with `$send('debug', 'pong')`

**Heartbeat detection**: The runtime periodically (by default one window per second) sends a `DEBUG ping` to each plugin's JS thread and records the pong round-trip time. A single round trip exceeding `latency-warn-threshold-ms` (default 200ms) triggers a `heartbeat.timeout` warning; no response at all for `suspend-warn-seconds` (default 30s) escalates to `plugin.hung` (thread hang). The thresholds are configured in the `profile` section of the runtime `config.yml`; see the [Runtime Warning Guide](../../runtime-warning.md) for details.
