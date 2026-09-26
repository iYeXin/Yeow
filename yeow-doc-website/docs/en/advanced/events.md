# Events and Callbacks

> Event Bridge (EventBridge): concurrent/serial modes, event data, handler operations and mode selection; unified callback system.

## EventBridge

```
Paper-based event triggered
  → EventBridge: check JS subscriptions
  → eventData() extract fields (primitive types, no platform object references)
  → SyncCallbackHelper.register(cbId)
  → queue.sendJs($hm(t="cb", p=cbId, r={event data})) → JS thread
  → Main thread spin-waits (no budget to drain scheduler queue — event.complete is not starved by tick time-slice budget):
      while (not completed && not timed out) {
          runtime.getScheduler().drainAll();
          Thread.onSpinWait();
      }
  → JS $hm → _hm → _cbs[cbId].h(r)
  → yeow-api callback:
      Auto mode:
        Synchronous handler: executes → collects modifications (return value mods + direct assignment of event parameters) → $send('task', 'event.complete', {params:{eventId, mods}})
        Returns Promise: → immediately $send('task', 'event.complete', {params:{eventId, mods}}), only synchronous-phase modifications take effect
      Manual mode:
        handler(e, complete) → user calls complete(mods)
  → Scheduler → Tasks.execute('event.complete')
  → SyncCallbackHelper.complete(cbId, mods)
  → applyMods(): applies write-back fields (cancelled / joinMessage / quitMessage / message / format / to / respawnLocation / deathMessage / newFoodLevel / damage / amount / target / clickedItem / cursorItem / serverPing motd, etc. — full list see api/event.md event write-back)
```

## Concurrent Event Handling

When multiple plugins subscribe to the same event, Yeow supports both serial (default) and concurrent modes:

| Mode | Behavior | runtime/config.yml Setting |
| ---- | -------- | -------------------------- |
| Serial | Sends the event to each plugin one by one, waiting for each to complete before sending to the next | `concurrent-events: false` |
| Concurrent (Experimental) | Sends to all subscribed plugins simultaneously, waits for the slowest to complete | `concurrent-events: true` (default) |

In concurrent mode, each plugin uses an independent callbackId, and a `CountDownLatch` waits for all plugins to complete. Event data shares the same snapshot across all plugins. Since game operations are serialized through the scheduler, no race conditions occur. The `cancelled` merge strategy: if any plugin cancels, the event is cancelled.

## Event Data

All event fields are primitive types (string/number/boolean/object). On the JS side, yeow-api's `adaptEvent()` automatically wraps them:
- `player` UUID → `new Player(uuid)` constructed directly (**zero round-trips**; `name` is lazily fetched synchronously and cached on first access).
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
// Auto mode (default)
eventOn('blockBreak', (e) => {
    // ✅ e.player is already a Player object (uuid directly constructed, zero round-trips; name lazily fetched on first access)
    const p = e.player;
    p.sendMessageSync('Block broken');

    // ✅ Cancel the event — takes effect immediately
    e.cancelled = true;

    // ✅ Async operation (event has been released, but async API calls are unaffected)
    post('player.sendMessage', {...});
});

// async handler — returning a Promise immediately completes
eventOn('blockBreak', async (e) => {
    e.cancelled = true;  // ✅ Takes effect in synchronous phase
    await someTask();    // Event has ended, setting values after this is ineffective
    e.cancelled = false; // ❌ Does not take effect
});

// Manual mode — full control over complete timing
eventOn('blockBreak', { manualRelease: true }, (e, complete) => {
    doAsyncCheck(result => {
        e.cancelled = result;
        complete({ cancelled: result });
    });
});
```

## Event Reentrant Deadlock

The root cause is a **self-deadlock**: a plugin owns exactly **one JS thread**, and a synchronous call makes that thread
**block until the operation completes** - while many game operations **fire a server event** as they complete
(`player.teleportSync(...)` -> `playerTeleport`, `player.performCommandSync(...)` -> `playerCommand`,
`dispatchCommandSync(...)` -> `serverCommand`). If **this plugin subscribes to that event**, the runtime must deliver it to
**the very JS thread that is blocked** and wait for it to complete => **the event can never be handled** => mutual wait
until the **event timeout (default 5s)**.

**Independent of the call site**: an event handler, a command callback, a timer, a continuation after `await`, a worker
message callback, even `onLoad`/`onEnable` initialisation - if that synchronous call triggers an event this plugin
subscribes to, it self-deadlocks.

**Platform-independent**: it holds on Paper and Folia alike. Paper's main-thread pump can only rescue **tasks that are
executable in place**; it cannot rescue the structure where **the event must be handled by the JS thread that is blocking
itself**. The timeout fallback keeps the server from truly freezing; the cost is a game thread blocked for 5s (Paper main
thread / Folia's event region), watchdog warnings on Folia, and a delayed result for the event handler.

**A typical shape during event dispatch ("event re-entry")**: while an event is being dispatched the event thread
spin-waits for the JS handler and **drains the scheduler queue**, which executes the event plugin's synchronous tasks; if
such a task **triggers another event this plugin subscribes to**, that event can only wait for the already-blocked JS thread:

```
blockBreak event -> event thread spin-waits
  -> drains queue, picks up performCommandSync -> executes it in place
  -> the player runs a command -> fires the playerCommand event
  -> waits for JS to handle the playerCommand callback
  -> but the JS thread is blocked inside performCommandSync (future.get)
  -> self-deadlock until the event timeout (default 5s)
```

> [!WARNING]
> **Do not use synchronous operations** - not merely "avoid them inside event handlers" but **nowhere at all**:
> - `call(...)` / `xxxSync()` synchronous calls
> - **synchronous property reads/writes** (`e.player.ping`, `player.health = x`, `world.time`, ... - they are synchronous
>   call sugar; use async methods such as `await player.setHealth()` instead)
> - legacy blocking APIs such as `requestSync`
>
> Inside events use the **asynchronous API** (`await xxx()`): async operations do not block the JS thread and the event can
> complete normally. For the full mechanism see the
> [Folia guide - Synchronous-API warning](folia.md#sync-api-warning).

## Event Handler Mode Selection

In auto mode, returning a Promise from an event handler immediately releases the event. This means setting `event.cancelled` after an `await` in an async handler is ineffective.

**But this does not mean async handlers have no value.** The vast majority of events are used to **trigger logic** rather than **modify results**:

```
eventOn('playerJoin', async (e) => {
    // Query database → send welcome message → log the event
    // These operations don't need to block the main thread waiting
    const msg = await db.getWelcome(e.player.uuid);
    e.player.sendMessage(msg);
    log.info(e.player.name + ' joined');
});
```

In the example above, the event does not need to be cancelled, nor does it need to return any mods. The async handler allows plugins to freely use async APIs **without blocking the main thread spin-wait**. This is the recommended approach:

| Scenario | Recommended Mode | Reason |
| -------- | ---------------- | ------ |
| Only need to trigger logic (send messages, modify data, log events) | Auto mode + async | Does not block the main thread, clean code |
| Need to synchronously determine the result (cancel, modify death message/MOTD, etc.) | Auto mode + synchronous handler | Directly assign event fields (or return mods), takes effect before `await` |
| Need to asynchronously fetch data before determining the result | Manual mode + `complete()` | User controls the timing of `$send('task', 'event.complete', {params:{eventId, mods}})` |

> **Rule**: If your event handler logic does not need to block the main thread waiting for results, boldly use async. The main thread cannot process ticks, AI, physics, etc. while spin-waiting for JS results, and prolonged spin-waits affect server performance.
