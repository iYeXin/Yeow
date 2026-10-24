# Event API

```js
import { eventOn, eventManual, eventSubscribe, eventOff } from 'yeow-api';

// or the `event` namespace (same functions as the named exports)
import { event } from 'yeow-api';
event.on('playerJoin', handler);
```

> **Permission checks are not events**: `permissionCheck` is a separate API, [`onPermissionCheck`](permission.md).

## Default: `event.on(eventType, handler)`

**Listen and handle the event**: the runtime **waits** for the handler to finish (`event.complete`) before
dispatching the next one, and the fields the handler writes are applied when the event completes.

| Parameter   | Type                       | Description                                  |
| ----------- | -------------------------- | -------------------------------------------- |
| `eventType` | `string`                   | Event type name                              |
| `handler`   | `(e: EventType) => void`   | Handler (the event object is **writable**)   |

```js
eventOn('blockBreak', (e) => {
    if (e.block === 'minecraft:bedrock') e.cancelled = true;
});
```

- the handler runs inside the **game thread's event dispatch window** — keep it synchronous and light;
- **returning a Promise ends the event immediately**: fields written in the synchronous phase still apply,
  the work after `await` continues in the background (later assignments no longer take effect). Use
  [`event.manual`](#opt-in-eventmanualeventtype-handler) when you must decide *after* an async lookup;
- returns a subscription handle: call it to unsubscribe; `await sub.ready` waits until the runtime has applied it.

## Opt-in: `event.manual(eventType, handler)`

**Decide asynchronously, release manually**: the handler receives `(event, complete)` and you call
`complete(result?)` whenever you are done.

```js
eventManual('blockBreak', (e, complete) => {
    checkAsync((allowed) => {
        e.cancelled = !allowed;   // field writes are merged with complete()'s argument
        complete();               // you decide when the event ends
    });
});
```

`complete(result)`'s argument is **merged** with the fields the handler assigned directly (same field:
**direct assignment wins**, exactly like `event.on`). So `complete()` / `complete({})` still submit
everything assigned so far; pass an object only for mods that are awkward to express as field writes.
`complete` only takes effect once, subsequent calls are ignored.

> **Do not hold on to the event**: the event bridge waits for your `complete()` (bounded by its timeout
> window). Use it only when the decision genuinely depends on an async result; use `event.on` otherwise.

## Advanced: `event.subscribe(eventType, handler)`

**Read-only observation that never blocks**: the runtime does not wait for it and never applies a write-back —
the cheapest option for logging, metrics, forwarding and state syncing.

```js
const sub = eventSubscribe('playerJoin', async (e) => {
    log.info(`${await e.player.getName()} joined`);   // read-only event object
});
sub();            // unsubscribe
await sub.ready;  // when "subscription is live" matters (triggering the event right after)
```

The event object is typed `Readonly`: `e.cancelled = true` is a type error and has no effect at runtime.

## The three modes

|                            | `event.on` (default)               | `event.manual` (opt-in)      | `event.subscribe` (advanced)     |
| -------------------------- | ----------------------------------- | ----------------------------- | --------------------------------- |
| Can modify the event       | Yes                                 | Yes                           | No (read-only)                    |
| Does the runtime wait      | Yes — for the handler to return     | Yes — for `complete()`        | No — delivery continues           |
| Handler returns a Promise  | Event ends immediately (sync writes still apply) | — (use `complete()`) | Continues in the background       |
| Use for                    | cancel, change messages/MOTD/drops  | deciding after an async lookup | logging, metrics, forwarding      |

> On Folia subscriptions and game operations are not queued on the same scheduler: registering and triggering
> in the same block of code has no ordering guarantee — `await sub.ready` when you need one.

## eventOff(eventType, handler)

Unsubscribe/remove a listener (works for all three modes). Pass the **same handler reference** used to register.

```js
const handler = (e) => { ... };
eventOn('playerJoin', handler);
eventOff('playerJoin', handler);
```

## Event Parameters

In TS mode there are complete type definitions:

```ts
import type { PlayerJoinEvent, BlockBreakEvent } from 'yeow-api';

eventSubscribe('playerJoin', async (e: PlayerJoinEvent) => {
    console.log(await e.player.getName());   // payload carries only the uuid; the name is one round trip
    console.log(e.joinMessage);
});
```

In JS mode event object field names match type table, `player` field automatically converts to `Player` object.

## Event List

> Event field value domains (interaction/click action `action`, damage/teleport cause `cause`, container type `inventoryType` etc.) see [Value Domain Appendix](../specifications/values.md) (action/container types see "Directly Maintained Enumeration List", damage/health regen causes see "Reference Implementation").

### Player Events

| Type                    | Fields                                                      | Cancellable |
| ----------------------- | ----------------------------------------------------------- | :---------: |
| `playerJoin`            | player, joinMessage                                         |             |
| `playerQuit`            | player, quitMessage                                         |             |
| `playerChat`            | player, message, format                                     |      ✔      |
| `playerMove`            | player, from, to                                            |      ✔      |
| `playerInteract`        | player, action, material, block                             |      ✔      |
| `playerCommand`         | player, message                                             |      ✔      |
| `playerDeath`           | player, deathMessage(Message), deathType                    |      ✔      |
| `playerRespawn`         | player, respawnLocation                                     |             |
| `playerTeleport`        | player, from, to, cause                                     |      ✔      |
| `playerItemConsume`     | player, item(ItemStack)                                    |             |
| `playerDropItem`        | player, item(ItemStack)                                    |      ✔      |
| `playerPickupItem`      | player, item(ItemStack)                                    |      ✔      |
| `playerBucketFill`      | player, bucket                                              |      ✔      |
| `playerBucketEmpty`     | player, bucket                                              |      ✔      |
| `playerExpChange`       | player, amount                                              |             |
| `playerLevelChange`     | player, oldLevel, newLevel                                  |             |
| `playerGameModeChange`  | player, newGameMode                                         |      ✔      |
| `playerAdvancementDone` | player, advancement, title(Message)?, description(Message)? |             |
| `playerToggleSneak`     | player, sneaking                                            |             |
| `playerToggleFlight`    | player, flying                                              |             |
| `foodLevelChange`       | player, oldFoodLevel, newFoodLevel                          |      ✔      |

### Entity Events

| Type                 | Fields                                        | Cancellable |
| -------------------- | --------------------------------------------- | :---------: |
| `entityDamage`       | entity, damage, cause, entityType             |      ✔      |
| `entityDeath`        | entity, entityType, entityName                |             |
| `entitySpawn`        | entity, entityType, location(Location)        |      ✔      |
| `entityExplode`      | entity, entityType, location(Location), blockCount |      ✔      |
| `entityRegainHealth` | entity, amount, reason                        |             |
| `entityTarget`       | entity, target                                |      ✔      |
| `projectileLaunch`   | entity, projectileType, shooter?              |      ✔      |
| `projectileHit`      | entity, projectileType, hitEntity?, hitBlock? |             |

### World Events

| Type           | Fields                               | Cancellable |
| -------------- | ------------------------------------ | :---------: |
| `blockBreak`   | player, block, location(Location)    |      ✔      |
| `blockPlace`   | player, block, blockAgainst, location(Location) |      ✔      |
| `blockFade`    | block, location(Location)            |             |
| `blockGrow`    | block, location(Location)            |             |
| `blockSpread`  | block, location(Location)            |             |
| `blockExplode` | block, location(Location)            |      ✔      |

### Inventory Events

| Type             | Fields                                                                                                                                 | Cancellable |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- | :---------: |
| `inventoryOpen`  | player, inventoryType, title                                                                                                           |             |
| `inventoryClose` | player, inventoryType, **inventoryId?**                                                                                                |             |
| `inventoryClick` | player, slot, hotbarKey, action, inventoryType, isLeftClick, isRightClick, isShiftClick, clickedItem, cursorItem, **inventoryId?** |      ✔      |

> **inventoryId**: When event occurs on Yeow custom Inventory (`Inventory.create` created), carries that Inventory's handle id (`inventory.toString()`) — in multi custom Inventory scenarios use `e.inventoryId === inventory.toString()` to identify click/close attribution. When not custom Inventory (inventory, chest etc.) it's absent.

### Server Events

| Type                       | Fields                                | Cancellable |
| -------------------------- | ------------------------------------- | :---------: |
| `serverPing`               | address, numPlayers, maxPlayers, motd |      ✔      |
| `serverCommand`            | command, sender                       |      ✔      |
| `playerResourcePackStatus` | player, status, hash                  |             |

> **Permission checks are not events**: `permissionCheck` was extracted from the event system into a
> dedicated request/response API, [`onPermissionCheck`](permission.md) (no event object, nothing to cancel,
> and no observer mode).

## Event Writeback

> **Write-back only works for `event.on` / `event.manual`**: `event.subscribe` is read-only observation;
> neither field writes nor return values are applied.
>
> **Mistakes are reported automatically**: writing fields in an `event.subscribe` handler, or writing after the
> event was released (assignments after an `await`, an async handler `return { ... }`, writes after `complete()`)
> never take effect — yeow-api detects it and reports a `JS Warning` through the `debug` channel:
> `event.write-readonly` / `event.write-after-release` (including the event type and the dropped field names).
> In dev mode the dev-server source-maps it back to the **handler registration site**; each handler reports a
> given code once.

Results are written back in **three ways**. Write-back only happens in the handler's **synchronous phase** —
when an `event.on` handler returns a Promise the event is released immediately and assignments after an
`await` never take effect (see the constraints under each form).

### Form 1: return value (mods) — `event.on`

The handler's **return value** is merged into the write-back (mods):

```js
eventOn('serverPing', (e) => {
    return { motd: 'Hello!' };   // merged write-back, changes the server list MOTD
});
```

Returning a **Promise counts as "no modification" and releases immediately — without waiting for it**
(the async result of an async handler is never written back):

```js
eventOn('blockBreak', async (e) => {
    e.cancelled = true;           // ✅ applies (synchronous phase)
    await fetchData();            // event already released
    return { cancelled: false };  // ❌ has no effect
});
```

### Form 2: assign event fields (event) — `event.on`

**Assigning event fields directly** writes back too (merged with the return value; direct assignment wins over
the return value — every field except `cancelled` is collected):

```js
eventOn('playerDeath', (e) => {
    e.deathMessage = { text: '§cA hero has fallen.' };  // write back the death message (Message object or string)
});

eventOn('serverPing', (e) => {
    e.motd = 'Hello!';            // equivalent to return { motd }
});

eventOn('blockBreak', (e) => {
    e.cancelled = true;           // cancel (cancellable events)
});
```

> [!TIP]
> **`serverPing`'s `motd` write-back is not persisted**: it only affects that one ping response. [`setMotd`](server.md)
> writes `server.properties` (survives restarts) — when you want a dynamic MOTD without overwriting the owner's
> config, write back `serverPing` instead of calling `setMotd`.

> **Fields supporting writeback** (actually applied by the runtime; other field assignments are sent but ignored — read-only fields):
>
> | Event | Writable fields | Notes |
> |------|-----------|------|
> | `playerJoin` | `joinMessage` | Join message |
> | `playerQuit` | `quitMessage` | Quit message |
> | `playerChat` | `message` / `format` | Chat content / format |
> | `playerCommand` | `message` | Command string (including `/`) |
> | `playerMove` / `playerTeleport` | `to` | Target location: `{x, y, z, yaw?, pitch?, world?}` (world defaults to the current one; `from` / `cause` are read-only) |
> | `playerRespawn` | `respawnLocation` | Respawn location (same shape) |
> | `playerDeath` | `deathMessage` | Message object `{key, args}` / `{text}` or a string |
> | `foodLevelChange` | `newFoodLevel` | New food level |
> | `entityDamage` | `damage` | Damage amount |
> | `entityRegainHealth` | `amount` | Regain amount |
> | `entityTarget` | `target` | Target entity UUID or `null` (clear the target) |
> | `inventoryClick` | `clickedItem` / `cursorItem` | Clicked item / cursor item: `{type, amount?}` (`cursorItem`'s `amount: 0` means clear cursor) |
> | `serverPing` | `motd` / `maxPlayers` / `numPlayers` / `icon` | See event table (`numPlayers` requires the dispatched instance to be Paper's `PaperServerListPingEvent` — true on both platforms in practice, since Folia derives from Paper; only a base-class `ServerListPingEvent` makes it read-only) |
> | All cancellable events | `cancelled` | Cancel |

### Form 3: release manually with `complete(mods)` — `event.manual`

The handler receives `(event, complete)` and controls when the event ends by calling `complete(result)`.
Suitable when the decision depends on asynchronously fetched data:

```js
eventManual('blockBreak', (e, complete) => {
    doAsyncCheck((result) => {
        e.cancelled = result;   // field writes are merged with complete()'s argument
        complete();             // you decide when the event ends
    });
});
```

The rules are identical to `event.on`: `complete(result)`'s argument merges with direct field assignments,
and for the same field the **direct assignment wins**.

## Selection Guide

| Scenario                                            | Recommended             | Description                              |
| --------------------------------------------------- | ----------------------- | ---------------------------------------- |
| Observation only (logging, metrics, forwarding)     | `event.subscribe`       | Read-only and completely non-blocking     |
| Need to decide synchronously (cancel, death message, MOTD) | `event.on`        | Assign event fields (or return mods)      |
| Need to decide after an async lookup                | `event.manual`          | You control when `complete()` is called   |
