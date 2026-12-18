# Event System 任务

<!-- spec-tiers:start -->
> **档位速查**：核心 — `event.complete`、`event.subscribe`、`event.unsubscribe`
<!-- spec-tiers:end -->

事件订阅、取消和完成通知。

---

## 概述

Yeow 事件系统通过 `event.subscribe` 注册事件监听。注册时可选择两种模式：**观察**（`mode: "watch"`，只读、运行时不等候）与**监听**（默认，可回写、需以 `event.complete` 归还）。

> **与 `yeow-api` 的对应关系**：`eventSubscribe()` → 观察；`eventOn()` / `eventManual()` → 监听（协议上仍是"省略 `mode`"这一种模式，区别只在 JS 侧何时发 `event.complete`）。

## `event.subscribe`

订阅一个游戏事件。

- **请求**：`{ "pluginName": "<name>", "eventType": "<eventType>", "callbackId": "<cbId>", "mode": "watch"? }`
- **返回**：`true`

| 字段         | 必填 | 说明                                                                                 |
| ------------ | ---- | ------------------------------------------------------------------------------------ |
| `pluginName` | 是   | 所属插件名                                                                           |
| `eventType`  | 是   | 事件名（camelCase，如 `playerJoin`），参见[事件名称表](../event/index.md#事件名称表) |
| `callbackId` | 是   | 事件处理器回调 ID（必须以 `persistent: true` 注册）                                  |
| `mode`       | 否   | `"watch"` = 观察（只读、运行时不等候）；省略 = 监听（可回写、等待 `event.complete`） |

**触发时机：** 当游戏事件发生时，运行时向 `callbackId` 投递事件数据（`cb` 通道，`r` 为事件数据对象）。事件数据中包含 `_cancellable` 布尔字段标记是否可取消。监听模式额外携带 `_eventId`（**每次分发的唯一 id**，见下）与同值的顶层 `eventId`；观察模式不生成 `_eventId`。

## `event.unsubscribe`

取消订阅事件。

- **请求**：`{ "pluginName": "<name>", "eventType": "<eventType>" }` \| `{ "pluginName": "<name>", "callbackId": "<cbId>" }`
- **返回**：`true`

实现应同时移除对应的事件监听器，避免事件仍被发送到不回应的 JS 回调。

## 观察模式（`mode: "watch"`）

观察者用于只读场景（日志、统计、转发）。运行时投递事件数据后立即继续，不注册等待项、不生成 `_eventId`，也不应用任何回写；观察者无需（也无法）发送 `event.complete`。由于不参与等待，观察者不会延长事件在主线程上的停留时间，也不会触发 `event.timeout`。

## `event.complete`

**监听**处理器完成信号——插件向运行时告知事件处理已结束，可以继续调度后续步骤。观察者调用此任务没有语义。

- **请求**：`{ "eventId": "<eventId>", "mods": { "cancelled": <bool> } }`
- **返回**：`true`

| 字段             | 必填 | 说明                                                                                     |
| ---------------- | ---- | ---------------------------------------------------------------------------------------- |
| `eventId`        | 是   | 运行时投递事件数据时携带的 `_eventId`（顶层 `eventId`），**原样回传**——每次分发的唯一 id |
| `mods`           | 否   | 事件修改对象。省略或为 `null` 时按 `{}` 处理                                             |
| `mods.cancelled` | 是*  | 若为 `true`，运行时必须取消该事件（`mods` 存在时）                                       |

> **mods 可携带任意回写字段**，运行时按事件类型应用**常用稳定字段**（各事件的可回写字段见 [事件数据规范](../event/index.md) 中标注"可回写"的字段；未标注字段忽略）。`cancelled` 之外当前支持：`joinMessage` / `quitMessage` / `message`（聊天、命令）/ `format` / `to` / `respawnLocation` / `deathMessage` / `newFoodLevel` / `damage` / `amount` / `target` / `clickedItem` / `cursorItem` / serverPing 的 `motd` / `maxPlayers` / `numPlayers` / `icon`。

---

## 事件处理流程

```
1. 游戏事件触发
2. 运行时查找订阅该事件的插件及其 callbackId（订阅者与监听者分别处理）
3. 监听者：通过 cb 通道投递事件数据 → $hm(t="cb", p=callbackId, r={...事件数据, _cancellable:bool, _eventId})；
   订阅者：投递同一份数据（不含 _eventId），不等待
4. JS 端事件处理器执行
5. 监听者发送 event.complete（含 eventId）→ 运行时收到
6. 运行时按 eventId 匹配本次分发并应用 mods（如 cancelled）
```

### 多插件并发

当多个插件订阅同一事件时，实现可以选择：

- **串行**：逐个发送事件给每个插件，等待一个插件完成（`event.complete`）再发送给下一个
- **并发**：同时发送给所有订阅插件，等待最慢的插件完成

两种模式下，各插件对 `cancelled` 的修改合并策略为：任一插件设置取消则取消。