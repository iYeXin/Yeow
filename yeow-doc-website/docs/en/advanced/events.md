# Events and Callbacks

> Event Bridge (EventBridge): concurrent/serial modes, event data, handler operations and mode selection; unified callback system.

## EventBridge

```
Paper-based event triggered
  → EventBridge: check JS subscriptions
  → eventData() extract fields (primitive types, no platform object references)
  → SyncCallbackHelper.register(cbId)
  → queue.sendJs($hm(t="cb", p=cbId, r={event data})) → JS thread
  → **Subscriber (event.subscribe)**: delivery returns immediately; the runtime does not wait — no _eventId, no write-back
  → **Listener / manual (event.on / event.manual)**: main thread spin-waits (no budget to drain scheduler queue — event.complete is not starved by tick time-slice budget):
      while (not completed && not timed out) {
          runtime.getScheduler().drainAll();
          Thread.onSpinWait();
      }
  → JS $hm → _hm → _cbs[cbId].h(r)
  → yeow-api callback:
      event.on (default):
        Synchronous handler: executes → collects modifications (return value mods + direct assignment of event parameters) → $send('task', 'event.complete', {params:{eventId, mods}})
        Returns Promise: → immediately $send('task', 'event.complete', {params:{eventId, mods}}), only synchronous-phase modifications take effect
      event.manual (opt-in):
        handler(e, complete) → user calls complete(mods)
  → Scheduler → Tasks.execute('event.complete')
  → SyncCallbackHelper.complete(cbId, mods)
  → applyMods(): applies write-back fields (cancelled / joinMessage / quitMessage / message / format / to / respawnLocation / deathMessage / newFoodLevel / damage / amount / target / clickedItem / cursorItem / serverPing motd, etc. — full list see api/event.md event write-back)
```

## The three registrations

**The default is listening**: `event.on` makes the runtime **wait** for the handler to finish — that is the path
that can modify the event (a synchronous handler releases it on return; a returned Promise also releases it
immediately, with only the synchronous-phase writes applied). Use `event.subscribe` for read-only observation
(never blocks the runtime) and `event.manual` when the event must be released after an async decision.

| | `event.on` (default) | `event.manual` (opt-in) | `event.subscribe` (advanced) |
|---|---|---|---|
| Semantics | modify / cancel | modify / cancel (async decision) | read-only observation |
| Runtime | registers a pend and spin-waits for `event.complete` (released when the handler returns) | registers a pend and spin-waits for **your** `complete()` | delivery **continues immediately** (no pend, no wait) |
| Event data | includes `_eventId` | includes `_eventId` | no `_eventId` |
| Write-back | `applyMods` applied | `applyMods` applied | none (typed `Readonly`) |
| Risk | a slow/throwing handler can push the event into its timeout (5s backstop) | same, plus **you own how long the event is held** | never blocks the game thread |
| Typical use | cancel, change messages, MOTD | deciding after an async lookup | logging, metrics, forwarding, state sync |

> One event can have both subscribers and listeners: **deliver subscribers first (without waiting), then handle
> listeners (waiting)**. Permission checks were extracted into a separate request/response API
> (`onPermissionCheck`; the handler must return `{ allowed }` synchronously) and are no longer part of the event system.

## Concurrent Event Handling

When multiple plugins subscribe to the same event, Yeow supports both serial (default) and concurrent modes:

| Mode | Behavior | runtime/config.yml Setting |
| ---- | -------- | -------------------------- |
| Serial | Sends the event to each plugin one by one, waiting for each to complete before sending to the next | `concurrent-events: false` |
| Concurrent (Experimental) | Sends to all subscribed plugins simultaneously, waits for the slowest to complete | `concurrent-events: true` (default) |

In concurrent mode, each plugin uses an independent callbackId, and a `CountDownLatch` waits for all plugins to complete. Event data shares the same snapshot across all plugins. Since game operations are serialized through the scheduler, no race conditions occur. The `cancelled` merge strategy: if any plugin cancels, the event is cancelled.

## Event Data

All event fields are primitive types (string/number/boolean/object). On the JS side, yeow-api's `adaptEvent()` automatically wraps them:
- `player` UUID → `new Player(uuid)` constructed directly (**zero round-trips**; **the payload carries no player name**, fetch it with `await e.player.getName()`).
- `from`/`to`/`respawnLocation` → `Location` objects.
- All fields are wrapped with getters/setters — handlers can **directly assign** (`e.deathMessage = ...`, etc.) and the assignment is recorded as a write-back mod (merged with the return value; direct assignment takes priority). `cancelled` can only cancel the event where it is exposed.

> [!WARNING]
> **`playerChat` write-backs have no effect on Paper 1.21.4**: this event bridges to Bukkit's legacy
> `AsyncPlayerChatEvent`, while chat broadcast is driven by the Adventure (`AsyncChatEvent`) pipeline — the
> event fires with a correct payload, but **`e.message = …` / `return { message }` / `e.cancelled = true` do not
> affect the broadcast**. Use a command or `player.sendMessage` instead when the change must take effect.
> This limitation is baked into the e2e assertion expectations (see `tests/README.md`).

## Operations in Event Handlers

```js
// Default (event.on)
eventOn('blockBreak', (e) => {
    // ✅ e.player is already a Player object (uuid directly constructed, zero round-trips; name lazily fetched on first access)
    const p = e.player;

    // ✅ Cancel the event — takes effect immediately
    e.cancelled = true;

    // ✅ Async operation (event has been released, but async API calls are unaffected)
    post('player.sendMessage', {...});
});

// async handler — returning a Promise releases the event immediately
eventOn('blockBreak', async (e) => {
    e.cancelled = true;  // ✅ Takes effect in synchronous phase
    await someTask();    // Event has ended, setting values after this is ineffective
    e.cancelled = false; // ❌ Does not take effect
});

// Manual release — full control over complete timing
eventManual('blockBreak', (e, complete) => {
    doAsyncCheck(result => {
        e.cancelled = result;   // merged with complete()'s argument before write-back
        complete();
    });
});
```

## Event Reentrant Deadlock

This is the direct reason the sync API was removed in 0.8.0. A plugin owns exactly **one JS thread**, and a
synchronous call blocks it while waiting for the operation; many game operations **fire a server event while
completing** (`playerTeleport`, `playerCommand`, `serverCommand`). If **this plugin subscribes to that event**,
the runtime must dispatch it to **the very thread that is blocked** and wait for it to return => **the event can
never be handled** => both sides wait until the **event timeout (5s default)**.

**Independent of the call site**: event handlers, command callbacks, timers, `await` continuations, worker
message callbacks — even `onLoad` initialization code. **Independent of the platform** (Paper and Folia alike).

**Typical shape (event reentrancy)**: while spinning for the JS handler the event thread drains the scheduler
queue; the executed sync task fires another event this plugin subscribes to, and that event can only wait for
the already-blocked JS thread:

```
blockBreak event -> event thread spins
  -> drains the queue, picks up a sync task -> executes in place
  -> player runs a command -> fires playerCommand
  -> waits for JS to handle playerCommand
  -> but the JS thread is blocked inside that sync call (future.get)
  -> self-deadlock until the event timeout (5s default)
```

> Use the async API inside event handlers (`await xxx()`). A blocking call prevents the event from
> completing until it times out. Background: [Why the sync API was removed](sync-api-removal.md).
## How to write an event handler

**Observe only, never change the result → `event.subscribe`**: the runtime does not wait, use async freely:

```
eventSubscribe('playerJoin', async (e) => {
    // Query database → send welcome message → log the event
    // These operations don't need to block the main thread waiting
    const msg = await db.getWelcome(e.player.uuid);
    e.player.sendMessage(msg);
    log.info((await e.player.getName()) + ' joined');
});
```

**Need to change the result → `event.on`**: the handler runs inside the spin window and must **finish everything in
its synchronous phase** (cancel, assign fields, return mods). Returning a Promise releases the event as soon as the
synchronous phase ends, so assignments after an `await` no longer apply; when the decision genuinely depends on an
async lookup use `event.manual`:

```
eventOn('blockBreak', (e) => { e.cancelled = true; });      // ✅ decide synchronously

eventManual('blockBreak', (e, complete) => {                // ✅ decide asynchronously
    checkAsync((ok) => { e.cancelled = !ok; complete(); });
});

eventOn('blockBreak', async (e) => {
    e.cancelled = true;      // ✅ applies (synchronous phase)
    await something();       // the event has already been released
    e.cancelled = false;     // ❌ ineffective
});
```

| Scenario | Recommended | Why |
| -------- | ----------- | --- |
| Trigger logic / observe only (messages, logging, metrics) | `event.subscribe` | Never blocks the runtime, async is free |
| Must decide synchronously (cancel, change messages, MOTD) | `event.on` | Assign fields (or return mods) inside the synchronous phase |
| Must decide after an async lookup | `event.manual` | You control when `event.complete` is sent (holding it slows the event bridge) |

> **Rule**: while the event bridge spin-waits for JS it cannot process ticks, AI or physics, so long spins hurt
> server performance — if `event.subscribe` can observe it, keep it out of the two paths that are waited on.
>
> **Late writes are pointed out**: field writes inside `event.subscribe`, or after the event was released
> (after an `await`, after `complete()`) never take effect — yeow-api reports `event.write-readonly` /
> `event.write-after-release` (the dev-server can source-map them to the registration site).
