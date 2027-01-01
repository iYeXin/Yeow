# 环境能力与通道

> 环境能力注入：$send 封装（底层桥 `$_send` 为内部实现，init.js 闭包持有、全局不暴露）、各通道说明、运行时配置（plugins/Yeow/runtime/config.yml）。

## 环境能力注入

PluginThread 在 JS 上下文只注册一个底层函数，**init.js 以闭包持有并立即从全局对象移除**——插件代码只能使用封装后的 `$send`：

| 函数                          | 签名                                 | 说明                                   |
| ----------------------------- | ------------------------------------ | -------------------------------------- |
| `$_send(channel, t, p)` | `(string, string \| null, string \| null) => string \| number \| null` | JS→Java 唯一通信入口（内部实现，全局不暴露） |

支持的消息通道：

| 通道        | 用途                                   | 处理位置              |
| ----------- | -------------------------------------- | --------------------- |
| `task`      | 游戏任务（请求/获取方块/传送等）       | 主线程调度器          |
| `timer`     | 定时器（setTimeout/setInterval）       | 插件线程 Timer 线程池 |
| `fs`        | 文件系统读写                           | 插件线程直接处理      |
| `http`      | HTTP 服务器/客户端                     | 插件线程直接处理      |
| `assets`    | 插件内置资源读取                       | 插件线程直接处理      |
| `service`   | 服务注册/请求/订阅/发布                | ServiceManager        |
| `debug`     | 错误上报 / 心跳 ping-pong              | 插件线程直接处理      |
| `log`       | 控制台日志（自动添加 `[插件名]` 前缀） | 插件线程直接处理      |
| `env`       | 运行时环境信息（静态快照，不含时间戳）            | 插件线程直接处理      |
| `lifecycle` | 生命周期确认（unloadDone）             | 插件线程直接处理      |

### `$send` 封装层

init.js 在 `$_send` 基础上封装了 `$send(channel, t, p)`：`channel` 为命名空间，`t` 为操作/类型（可空），`p` 为参数对象（可空），自动做 JSON 转换。**`$_send` 仅存在于 init.js 闭包内**——插件代码（含依赖包）直接调用 `$_send` 会得到 `ReferenceError`：

```js
// $send(channel, t, p)（插件唯一可用入口）
$send('task', 'player.get', { params: { identifier: 'uuid' } });
```

### 通道说明

**task 通道** — 游戏任务，走主线程调度器。帧：`t` = 任务类型，`p` = `{ params, cb?, priority? }`：

```js
$send('task', 'player.get', { params: { identifier: 'uuid' } });              // 同步
$send('task', 'player.get', { params: { identifier: 'uuid' }, cb: 'cb_1' });  // 异步
$send('task', null, { tasks: [{ type: 'server.getVersion' }] });              // 批量（t 为空）
```

同步任务（无 `cb`）阻塞等待结果，异步任务（有 `cb`）通过回调 Promise resolve。

**timer 通道** — 替代 `$timeout`/`$interval`。帧：`t` = `timeout` / `interval` / `clear`，`p` = `{ cb, delay? }`：

```js
$send('timer', 'timeout', { cb: 'cb_1', delay: 1000 });
$send('timer', 'interval', { cb: 'cb_2', delay: 5000 });
$send('timer', 'clear', { cb: 'cb_1' });
```

**log 通道** — 控制台日志自动添加 `[插件名]` 前缀：

```js
console.log('hello');     // → [MyPlugin] hello
console.warn('warning');  // → [MyPlugin] warning
```

**report 通道** — JS 侧上报（错误 / 用法告警），由 dev-server 进行 source-map 解析：

```js
import { logError, reportWarning } from 'yeow-api';
try { riskyOp(); } catch (e) { logError(e, 'custom context'); }
// 用法告警：带稳定 code，dev-server 会按 source-map 定位
reportWarning('myplugin.deprecated-config', '配置项 xxx 已废弃', { key: 'xxx' });
```

> `logError` / `reportWarning` 之外的自动检测（如"事件结束后再写字段"）由 yeow-api 内部上报，
> 见 [Event API](../api/event.md#事件回写)。

**lifecycle 通道** — 生命周期确认（插件内部使用）：

```js
$send('lifecycle', 'unloadDone');   // 禁用或热重载完成确认
```

JS 端在 `onUnload` 回调执行完毕后通过 `$send('lifecycle', 'unloadDone')` 向 Java 端确认。收到确认后 Java 端设置 `running = false`，消息循环自然退出。

### 封装层

init.js 将 `$_send` 封装为标准 JS API：

```
$_send(channel, t, p)   ← 唯一Java原生函数（init.js 闭包持有，全局不暴露）
    ↓
init.js 封装层
    ├── $send(channel, t, p)   ← 自动 JSON 转换（插件唯一可用入口）
    ├── console.log/warn/error   ← 自动添加 [pluginName] 前缀
    ├── setTimeout / clearTimeout
    ├── setInterval / clearInterval
    ├── fetch                    ← HTTP fetch (Promise)
    └── $hm                      ← 消息分发器
```

## 运行时配置

`plugins/Yeow/runtime/config.yml`（首次启动自动生成）的完整参考（含 Folia 节与预警配置）见 [运行时运维 - 运行时配置](/operations#运行时配置)；预警阈值与动态扩容见 [运行时警告指南](/runtime-warning)。
