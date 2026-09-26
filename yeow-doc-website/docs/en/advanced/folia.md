# Folia support (experimental)

> **Status: experimental.** The core paths (scheduler / tasks / events / commands / timers / PDC / text /
> permissions) are verified on real Folia. Tasks and events are aligned with Paper, but Folia's regionised
> multithreading makes a few behaviours impossible to align - those differences **fail as-is**, they are never
> special-cased. See [Known differences](#known-differences).

## Environment requirements and server support range

There are hard requirements on both the runtime and the server, and the measured support range is tiered (table
below). Environments below the requirement are never degraded silently - plugins fail with an explicit error.

**Supported range (measured with the multi-version matrix, 2026-09-26):**

| Minecraft | Result |
| --- | --- |
| **1.21.1 / 1.21.4** | ✅ all green (Paper and Folia verified) |
| 1.18.2 / 1.19.4 / 1.20.4 | ⚠️ partially usable: the server and the runtime both load (the Java 17 target lets the older remapper read the classes); 1.20.4 measured 111 passed / 8 failed, all failures being fake-client actions not applied server-side, while 1.18.2/1.19.4 additionally hit runtime `Registry.*` constant compatibility issues that still need fixing |
| 1.21.8 | ⚠️ the server loads, but the fake client's actions are not accepted (suspected 1.21.6+ input/loading sequence change); reported red |
| 26.1 / 26.2 | n/a (not published upstream / client protocol data missing) |

> **Java 17+ is a hard requirement**: the runtime, the template and the JNI bridge are all compiled for Java 17
> (class file 61), so the plugin remapper of older Paper (1.18-1.20) can read them too. The server's own version
> requirement is unchanged (1.18 needs Java 17+); below Java 17 the plugin is refused with
> `UnsupportedClassVersionError`.

## Experimental notes

Folia is a Paper fork whose core difference is **regionised multithreading**: there is no global main thread; the
world is split into regions that tick in parallel on separate threads. This breaks Yeow's synchronous bridge
model, which was built around a single main thread, so Folia support is an **independent runtime implementation**
rather than an adaptation of the Paper runtime.
> **⚠️ Always use the asynchronous API inside event/command callbacks.** The synchronous API (`xxxSync()`, synchronous
> setters) blocks the plugin's only JS thread while the event thread is waiting for that very thread to complete the
> event, so it deadlocks until the 5s timeout. See "Synchronous-API warning: using sync APIs in an event handler always
> deadlocks" below.

Coverage:

| Area | Coverage |
| --- | --- |
| World | block read/write (including BlockData states), time/weather/difficulty/gamerules (global-state writes are routed to the global thread automatically), spawn point, biome, light, entity query/spawn, drops/lightning/explosion/sound/particles/chunk snapshots |
| Player | attributes/position/teleport/messages (MiniMessage)/Title/ActionBar/sound/item/resource pack/permissions (including the `permissionCheck` hook) - 40+ operations |
| Entity | attributes/custom name/health/glowing/invulnerable/silent/gravity/bounding box/passengers/vehicle/potion effects |
| Data | PDC (entity/block/world), Material registry queries and static checks |
| Events | Bukkit events aligned (player/entity/block/inventory/server) + the `permissionCheck` hook |
| Commands | register/unregister/execute/tab completion (permission nodes with PermissionDefault) |
| Inventory/misc | unified Inventory (player inventory / container blocks / custom chest GUIs), BossBar, Scoreboard (creation is restricted, see below), Recipe, Advancement |
| Runtime | hot reload (dev WS), timers, fs/http/assets/service channels (in core) |

## How Yeow is built on Folia

### Layers

```
yeow-runtime/jvm/
├── core/    platform-agnostic engine (QuickJS, message bridge, plugin lifecycle, TaskScheduler contract) - shared
├── paper/   Paper implementation (PaperScheduler: the main thread consumes the three pools each tick)
└── folia/   Folia implementation (FoliaScheduler + FoliaTasks + event/command bridges, written separately)
```

The engine is identical on both platforms; every platform difference is confined to the **scheduler** and the
**task executor**.

### Folia's constraints (why the architecture looks like this)

Folia's regionised multithreading is a huge achievement, but precisely because of its internal complexity the
concurrency primitives it exposes to upper layers are scarce. Understanding these four constraints explains why
Yeow's scheduler is "its own queues, its own budget, its own timeouts, with Folia as a transport layer":

1. **Region threads are not stable**: the region-to-thread binding is not a contract - regions load/unload and
   the thread pool can be reshuffled. Never assume "region X = thread Y" holds. The residency marker is therefore
   re-resolved on every cycle start (`runCycleOn`); thread references are never cached.
2. **Threads cannot be identified**: the API does not expose "the thread a task will run on". Identity can only be
   established by ownership queries (`isOwnedByCurrentRegion`), never by thread name/id.
3. **Scheduling queues cannot be introspected**: each region scheduler's internal queue is a black box - it
   cannot be inspected, counted, or asked whether a task has been enqueued or will run. **Yeow must own its task
   pools entirely** (three priority levels).
4. **Post-dispatch control is limited**: no enqueue interception, no completion observation (the region scheduler
   has **no** retired/completion callback), no priorities; after dispatch only handle-level control remains
   (`cancel()` / `getExecutionState()`), and a task may silently never run (world unload, region stall).

**How Yeow compensates** (this is where the Folia implementation's complexity lives):

- **Own queues + three priorities + budget + migration**: Folia is only a transport layer;
- **Task ids + an in-flight table**: every dispatch registers an entry (the task, its target marker, the plugin, a
  shared completion switch, a dispatch guard), which makes already-dispatched work **observable, arbitrable and
  reclaimable** again;
- **A 5s timeout fallback**: every wait is bounded, so there is no deadlock by construction;
- **In-flight reclamation**: when an event fires, the plugin's dispatched-but-not-yet-started tasks are taken back
  and executed by the event thread - see [event mode](#eventcompletion-mode-temporary-scheduler--in-flight-reclamation).

### Available primitives

| Primitive | Purpose |
| --- | --- |
| `Bukkit.isOwnedByCurrentRegion(target)` | ownership query (core) - the basis of `ownedHere` |
| the target's scheduler (`entity.getScheduler()` / `getRegionScheduler()` / `getGlobalRegionScheduler()`) | dispatch channel (core) - the basis of the `getScheduler` closure |
| `Bukkit.isGlobalTickThread()` | ownership extension - GLOBAL tasks run in place during a global transient |
| `ScheduledTask.cancel()` | handle-level extension - used **only** for best-effort ghost-execution protection on timeout/unload; **reclamation does not rely on it** |
| `getGlobalRegionScheduler().runAtFixedRate` | periodic extension - per-tick maintenance: budget restart / watchdog (1s liveness) / coarse in-flight timeout sweep |

## Scheduling model: a non-blocking scheduler plus region residency

Folia has no main thread to spin on, so Yeow's synchronous bridge (a JS synchronous call waiting for a game-thread
result) had to be redesigned:

- **The scheduler is not a thread**: it "resides" on some region's thread and runs as a **dispatch cycle** -
  the cycle itself is dispatched onto the residency region's thread and consumes the task pools in that thread's gaps;
- **Non-blocking dispatch**: the cycle takes a task and dispatches it immediately (in place when the target is the
  residency region, otherwise asynchronously to the target region) and **never waits for a result** - the target
  thread notifies on completion (completing the future, waking the scheduler). Tasks therefore run in parallel
  across regions (bounded by the in-flight limit);
- **JS synchronous semantics are preserved**: the plugin's JS thread still blocks on `future.get` - the wait
  happens on the **JS thread**, not on the scheduler.

### The three-function task contract

The scheduler knows **nothing about task types**; each type (shared per family) provides exactly three things
(inside `FoliaTasks`): `ownedHere(params)` (ownership, decided directly from raw parameters), `getScheduler(params)`
(a `DispatchTarget{ marker, run }` with a pure-string residency marker and a lazy dispatch closure), and
`execute(params)` (the task body). Dispatch closures run through the **dispatch guard** first: a reclaimed task
returns immediately instead of executing a second time.

### Dispatch cycle

```
On the thread of residency region X:
  queue non-empty -> keep processing:
    ├─ event/completion mode active -> exit (the event thread takes over, after in-flight reclamation)
    ├─ in-flight count >= limit (default 100) -> exit (woken by completion callbacks)
    ├─ budget exhausted (wall clock) -> exit (per-tick maintenance restarts at the next tick boundary)
    ├─ take a task -> ownedHere(params) (or a GLOBAL task on the global thread) -> run in place (microseconds)
    │                otherwise -> path B: getScheduler().run dispatch (registers an in-flight entry)
    └─ `migration-threshold` consecutive non-local tasks -> yield the residency marker
  queue empty -> park for `folia.scheduler-idle-wait-us` (default 2000us), exit if still empty
```

> Idle waiting parks (`Object.wait` on `cycleLock`) rather than spinning; new tasks, completions and the end of
> event mode wake it via `notifyAll`. It covers only the cycle's own iteration gaps (typically < 50µs), not the JS
> thread's OS wake-up latency. Spinning was rejected: its microsecond advantage exists only at low load, while it
> permanently occupies a core.

- **Budget**: within each 50ms window the scheduler may be active for at most `folia.tick-budget-ms` (default 20ms)
  of wall-clock time; it measures elapsed time, not the sum of task durations (which would over-count when regions
  run in parallel). Single tasks may overrun the budget (it is checked between tasks). Restarts at tick boundaries
  can add a one-off pause of up to ~30ms under sustained load - inherent to the budget model.
- **In-flight limit**: `folia.max-inflight` (default 100) caps concurrent dispatches.
- **Timeout fallback**: dispatched tasks are registered; a per-tick coarse sweep (every 1s) cancels and errors any
  task outstanding for 5s (already-running/reclaimed entries are no-ops) - without it a task that never runs would
  leak its in-flight slot forever. Reclaimed entries are excluded from timeout accounting (responsibility moved).
- **Watchdog**: if the cycle should be running but has been inactive for over 1s it is force-restarted.
- **Priority**: higher priority always wins (HIGH -> NORMAL -> LOW, FIFO within a pool); LOW starvation is avoided
  by submission-time demotion (a task type called more than `demote-threshold` times per second, default 200,
  drops to LOW and recovers later).

### Migration

Residency follows the hot spot through **yield + claim**: after `folia.migration-threshold` (default 2) consecutive
non-local tasks the residency marker becomes ownerless (the cycle does not give up its thread), and the next task
that runs claims it; when the cycle restarts it anchors to the new marker (`runCycleOn`), dropping stale markers
for unloaded worlds/entities.

### Event/completion mode: temporary scheduler + in-flight reclamation

- **The general scheduler pauses**: the dispatch cycle exits while any event is active and resumes at count zero.
- **The region thread that fires the event becomes a temporary scheduler**: it spins consuming the pools,
  taking **only tasks of the event's plugin** (filtered by plugin name, no ownership resolution), and does not migrate.
- **★ In-flight reclamation**: as soon as event mode is entered, the plugin's dispatched-but-not-yet-started tasks
  are **taken back and executed by the event thread**.
- **Events are not mutually exclusive**: several can run on different regions at once.
- **Per-round cap** (64) keeps the event thread responsive, and each task still goes through the executor
  (in place when the current thread owns the target, otherwise dispatched).

#### Why reclamation is needed (the closed loop)

Folia's region scheduler is uncontrollable: once dispatched, execution depends on the **target region's tick**.
When an event fires on that very region - Folia merges regions, so with a single player the world is effectively
one region - the three parties wait for each other:

```
the JS thread waits for its dispatched task  <->  the event thread waits for JS to complete the event
                                             <->  the dispatched copy waits for that region's tick (held by the event)
```

Nothing can progress until the two 5s timeouts expire, which also trips Folia's watchdog. Reclamation takes control back.

#### Mechanism: task ids + an in-flight table + an atomic dispatch guard

- **Task ids**: every task gets a globally unique, monotonically increasing int64 id at submission, carried through
  enqueue -> dispatch -> reclamation -> completion (used for table lookup, ordering and log/profile correlation,
  e.g. `[sched] reclaim id=… task=… marker=…`).
- **In-flight table**: each dispatch registers the task, its marker, the plugin, a shared completion switch (`done`),
  an idempotent release switch and the dispatch guard.
- **Dispatch guard**: the dispatched Runnable is wrapped so that, **immediately before executing the body**, an
  atomic state decides who runs it:

  ```
  PENDING --(Folia copy tryStart)--> RUNNING     the copy runs normally
  PENDING --(event thread tryReclaim)--> RECLAIMED   the copy returns at once and its result is dropped
  ```

  Only the CAS winner may execute the body, so double execution is impossible by construction; this removes any
  dependency on `ScheduledTask.cancel()` and any need to reason about thread ownership.
- **Reclamation**: `reclaimForPlugins(plugins)` filters **by plugin name only** (a cheap string comparison, **no
  `ownedHere` call**), and for entries still `PENDING` that win `tryReclaim()` it returns the in-flight slot,
  removes the entry, and runs the task through the **normal execution path** (`processTask`): in place when the current thread owns
  the target, otherwise dispatched again (tracked by a fresh entry, and re-checked while in-flight stays saturated).
- **Accounting**: release (table removal + `inflight--`) is an idempotent atomic switch, safe against concurrent
  reclamation/completion; result delivery happens exactly once thanks to the shared `done`.
- **Ordering**: reclamation walks entries in id order.
> **Capability boundary**: reclamation can only save tasks that are **already dispatched and legally executable by the
> current thread** (the target belongs to this thread). It **cannot** save "synchronously waiting for a semantic that
> necessarily completes on another tick" (teleports being the canonical example) - that is a deadlock at the model level,
> see the "Synchronous-API warning" section below.

> **Residual trade-off**: during an event, other plugins' queued tasks are not consumed (the cycle is paused);
> their synchronous calls wait for the event to end (bounded by the 5s event timeout). The one anti-pattern to
> avoid is an event listener that enables manual mode (`manualRelease`) and waits for another plugin/worker service
> that touches the game - bounded by the same timeout.

### The plugin's JS thread is the pivot

Each plugin has exactly one JS thread (messages are serialised), and an event occupies it. That is why taking tasks
**by plugin** during an event is correct: the handler's synchronous calls (`e.player.location`, `event.complete`, ...)
can always be consumed in place by the event thread - no staging, no cross-plugin coordination - while different
plugins' events run concurrently. **Reclamation completes this pivot**: synchronous calls the handler issued before
the event (already dispatched, waiting for the target region's tick) belong to the same plugin and are taken back by
the event thread, so "JS is busy with the event" and "the dispatched task has nobody to run it" can no longer block
each other.

### ⚠️ Synchronous-API warning: using sync APIs in an event handler always deadlocks

> **Conclusion (quotable): using the synchronous API inside an event handler blocks the plugin's only JS thread, and the
> event thread is waiting for exactly that thread ⇒ a guaranteed deadlock until the 5s timeout. Always use the
> asynchronous API.**
>
> This is not an occasional performance problem: no serious project should use the synchronous API to wait inside an
> event/command callback. It is a **structural conflict between the plugin's single JS thread and the server's event
> model**, independent of server load, version or configuration.

#### Premise: one plugin, one JS thread

A plugin owns exactly **one** JS thread, and **all** handlers, timer callbacks, worker messages and command callbacks are
queued on it. A single synchronous call therefore **blocks everything that plugin does** - including the very event it is
handling - until the call returns or **times out (5s by default)**. That is why "just wait for it synchronously" inside a
handler is not "a bit slower" in Yeow: it stops the whole plugin.

#### A synchronous call is a blocking wait

| Form | Behaviour | Effect on the plugin |
| --- | --- | --- |
| `xxxSync()`, synchronous setters, `getSync`-style calls | **Blocks** the JS thread until the game thread finishes and returns the result | Every message of that plugin queues up and the event cannot be completed, until it finishes or the 5s timeout hits |
| The asynchronous form (returns a Promise; `await` it) | **Does not block**: `await` yields the JS thread, which keeps processing other messages | The event thread still waits for the event, but the plugin is not stuck |

The decisive difference is only this: whether the wait occupies the plugin's single JS thread. The synchronous API
occupies it; the asynchronous API does not.

#### The deadlock chain (`playerTeleport` + `player.teleportSync()`)

1. the plugin registers the `playerTeleport` event;
2. the server dispatches it on some region (a tick thread) → that thread enters **event mode** and spins waiting for JS to
   release `event.complete`;
3. the JS thread calls `player.teleportSync(loc)` inside the handler → the call **blocks**, waiting for completion;
4. completing a teleport needs a **tick of the destination's region (or the global thread)** - and because Folia merges
   regions, with a single player that is usually **the very thread that is spinning**;
5. so the three parties wait for each other:

   ```
   the JS thread waits for its synchronous call  <->  the event thread waits for JS to complete the event
                                                <->  the destination tick waits for that region (held by the event)
   ```

   Nothing can progress until the **5s timeout** expires, and Folia's watchdog reports it.

**Registering `playerTeleport` and calling `player.teleportSync()` inside its handler therefore deadlocks and times out
after 5s** - with one player, an idle server and the newest version alike. It is a property of the model, not a tuning
problem.

#### Why the dispatch-guard reclamation cannot save this case (capability boundary)

Reclamation (see [Event/completion mode](#eventcompletion-mode-temporary-scheduler--in-flight-reclamation)) can only save
tasks that are **already dispatched and legally executable by the current thread** (the target belongs to this thread).
Completing a teleport depends on the **destination region's / global scheduling**, and that thread is precisely the one
held by the event ⇒ reclamation **cannot pull it back**.

- reclamation exists for "ordinary game calls the JS side still has to make during an event" (for example reading
  `e.player.location` in a handler, whose target is this very thread);
- it is **not** designed for "cross-region or inherently asynchronous semantics" - do not expect it to rescue synchronous
  calls.

#### Anti-patterns (each blocks that single JS thread)

| Anti-pattern | Consequence |
| --- | --- |
| Calling `teleportSync()` / waiting synchronously for a teleport result in a `playerTeleport` handler | **Guaranteed** 5s deadlock + watchdog |
| Cross-region synchronous reads/writes in an event handler (target not owned by the current region) | Blocks until the timeout; reclamation cannot help either, the target is not this thread |
| `await`ing a game operation performed by **another plugin or service** | Mutual wait (they need their own event loop too), capped by the timeout |
| Long synchronous batch work in an event handler (e.g. thousands of synchronous block writes) | Blocks every message of the plugin → event/heartbeat timeouts, watchdog reports |
| Waiting synchronously for a slow operation in a command callback | Same: command callbacks share the plugin's single JS thread |
| Using "manual mode" (`manualRelease`) to hold an event open while synchronously waiting for another plugin/worker service | The one combination that must be avoided explicitly; capped by the same 5s timeout |

#### The right way

```ts
// ❌ anti-pattern: waiting synchronously inside an event handler
eventOn('playerTeleport', (e) => {
  const player = e.player;
  player.teleportSync(e.to);      // blocks the only JS thread → the event thread waits for it → 5s deadlock
});

// ✅ correct: start the asynchronous work only, and return promptly
eventOn('playerTeleport', async (e) => {
  const player = e.player;
  const to = e.to;                // take what you need first (the target is this thread, safe to read)
  await player.teleport(to);      // async form: `await` yields the JS thread instead of blocking the plugin
  // follow-up work goes here, in the async continuation - never long synchronous work in the handler
});
```

- **start asynchronously in the handler**: `await` an async API or `post(...)` and return promptly; put "what to do when
  it finishes" in the async continuation;
- **for several game operations use batch/async APIs** instead of looping over synchronous calls in a handler;
- **never wait synchronously for cross-region or inherently asynchronous operations such as teleports**;
- **note**: an async `await` still leaves the event *incomplete* (the event thread keeps spinning), so keep only the
  necessary, fast async work in a handler; genuinely slow processing belongs outside the event window (or release the
  event first, following the API's completion pattern);
- **when the synchronous API is acceptable**: only in the narrow case where you are **not inside any event/command
  callback** and the **target is the current thread** - and even then assume it blocks the whole plugin. Method names
  follow the API reference; the rule is to avoid the `Sync`-suffixed forms and synchronous setters.

## Task and event channels

### Unified message frame (since 0.7.0)

| Direction | Shape | Notes |
| --- | --- | --- |
| Uplink | `$send(channel, t, p)` -> `$_send(channel, t, json)` | inside `init.js`, `$send` hands over to a **closure-held** `$_send` (no longer looked up globally); arguments are serialised exactly once |
| Downlink | `$hm(t, p, r)` | delivered with multiple arguments through `QuickJSContext.callHandleArgs`, carried by `yeow.channel.DownMessage` |

- **Schedulers do not serialise**: `submitGameSync` returns a `CompletableFuture<Object>`, and the platform
  scheduler's `finish`/`fail`/`purge*` hand over **raw objects**; JSON encoding lives in the communication layer
  only (no double encoding, no gson dependency)
- Changing the frame contract requires updating `init.js`, `PluginThread`/`WorkerThread`/`RuntimeCore`,
  `yeow-api` and the message specification together

### Task submission and task ids

Every task is assigned a globally unique, monotonically increasing int64 id at submission (carried through
enqueue -> dispatch -> reclamation -> completion), enters one of three pools (HIGH/NORMAL/LOW) and is consumed by
the residency cycle or the event thread; dispatched tasks are registered in the in-flight table - see
[event mode](#eventcompletion-mode-temporary-scheduler--in-flight-reclamation).

### Event-bridge specifics (Folia implementation)

| Topic | Handling |
| --- | --- |
| **Missing `world` field** | block/explosion events (`blockBreak`/`blockPlace`/`blockFade`/`blockGrow`/`blockSpread`/`blockExplode`/`blockIgnite`/`entityExplode`) now carry `world`, with the nested `block`/`hitBlock` object kept in sync |
| **Sibling events sharing one HandlerList** | `ProjectileLaunchEvent`/`CreatureSpawnEvent`/`ItemSpawnEvent` declare no `getHandlerList()` of their own, so the whole `EntitySpawnEvent` family shares one (`PlayerTeleportEvent`/`PlayerMoveEvent` likewise) - the listener entry point **drops by registered type** and warns, removing cross-talk and wasted dispatches |
| **Chat events** | always `AsyncPlayerChatEvent` (registering the legacy `PlayerChatEvent` never fires on Folia) |
| **Asynchronous events** | dispatched after hopping to the **target region/entity scheduler**, matching Paper's "hop to the main thread" semantics |
| **Entity resolution** | the **concurrent player map first** (`Bukkit.getPlayer`), then the entity tables; an `AsyncCatcher` violation degrades instead of aborting the scheduling pump |
| **Teleport** | `player/entity.teleport` always goes through `teleportAsync` (a synchronous teleport on a region thread throws `Must use teleportAsync`) |
| **Block PDC** | requires a tile entity (`BlockState` is not a `PersistentDataHolder`, only `TileState` is) - anything else fails with an explicit error instead of silently |

## Consequences

1. **An event blocks only its own region, and reclamation shortens that block**: the region's tick stalls while the
   event thread spins, with the event timeout (5s) as the residual bound; with reclamation the scenario that used to
   hit both timeouts completes in milliseconds.
2. **Cross-plugin events run in parallel**; events of one plugin are serial (single JS thread).
3. **Synchronous calls inside an event should touch the event's target**: those run in place and return immediately;
   cross-region calls are dispatched and wait for the target (bounded). Prefer asynchronous APIs (`post`) for
   cross-target work inside handlers.
4. **Cross-region synchronous calls have latency**: they run on the target region's thread (next tick, 0-50ms).
5. **Outside events, synchronous calls benefit from residency**: in-place execution in microseconds.
6. **Global tasks (`server.*`) are unaffected by events**: they are dispatched to the global region.
7. **Cross-region asynchronous ordering is not guaranteed**: use `await` when order matters.
8. **Budget restarts can add up to ~30ms**: inherent, not an anomaly.
9. **Event re-entrancy can deadlock until the event timeout**: a synchronous task that triggers a nested event while
   JS is blocked waiting for it (Paper and Folia alike). Avoid synchronous game operations inside handlers - see
   [Events and callbacks](events.md#event-re-entrancy-deadlock).

## Known differences

> These are **not special-cased and not waived**: on Folia the affected assertions **fail**, and the multi-version
> matrix surfaces them.

- **Scoreboard creation is restricted**: `board.createObjective(...)` / `board.createTeam(...)` return explicit
  errors (Folia only supports reading/modifying existing objectives/teams; every `registerNewObjective`/
  `registerNewTeam` overload throws `UnsupportedOperationException`).
- **`PlayerTeleportEvent` is not fired**: Folia's `CraftEntity#teleportAsync` (and the console `tp` built on it)
  never constructs the event - provable from bytecode (`CraftPlayer` on Folia mentions only the `TeleportCause`
  parameter type, while Paper references `isCancelled/getFrom/getTo`). The destination remains observable through
  `PlayerMoveEvent`.
- **`World#getPlayers` is region-scoped**: it returns an empty array when the task's region has no players.
- **`EntityTargetLivingEntityEvent` payloads are unstable**: one action fires several events (target change/clear)
  and some carry a `null` target - do not assert on the payload value.
- **`server.getTps` returns `null`** (Folia has no global TPS; plugins must detect unavailability).
- **Global state writes are routed**: `world.setTime` / `setStorm` / `setThundering` / `setDifficulty` /
  `setSpawnLocation` / `setGameRule` may only be changed on the **global region thread** (AsyncCatcher); the
  runtime routes them automatically.
- **Synchronous teleport is unavailable**: `Player#teleport` on a region thread throws `Must use teleportAsync`;
  the runtime always uses `teleportAsync`.
- **Block PDC requires a tile entity**: `BlockState` is not a `PersistentDataHolder` (only `TileState` is), so
  writing block PDC on a non-tile-entity reports an explicit error instead of failing silently.

## Testing and verification

- **Multi-version matrix**: `node tests/run.mjs full --mc-versions=matrix` (a separate process per version, one
  report each, plus a summary table); the declarations and required JDKs live in `tests/e2e/versions.mjs`, and
  `--java-home=<dir>` selects a JDK.
- **Full Folia suite**: `node tests/run.mjs full-folia` (the block bench is off by default; `--block-bench` forces it).
- **Reproducing the former deadlock**: `node tests/run.mjs full-folia --block-bench --only=e2e-tests` - long
  synchronous block writes while an event fires on the same region. Before the fix: `event timeout: entitySpawn …
  pending=1`, `task dispatch timed out` and a Folia watchdog report; after: `block-bench 6 rows` with no watchdog
  and no timeouts.
- **Reading watchdog reports**: `Tick region … has not responded` means a region thread was occupied for too long -
  in Yeow terms usually an event spin or a long task; pair it with `[sched] reclaim` logs
  (`-Dyeow.debug.sched=true`) to locate it.
- **Concurrency caution**: server directories are now **isolated per version**
  (`tests/e2e/.work/server-<mc>` / `server-folia-<mc>`), so runs of different versions no longer interfere; two
  **concurrent runs of the same version** still fight over the runtime jar in that directory (EPERM), and the matrix runs
  serially.
  jar (EPERM); the matrix runs versions sequentially.

### Reports and failure details

- **`--report=<path>`** (the old `--markdown` still works): writes one complete Markdown report after the run
  finishes (structured model plus separate renderers; the tier section comes first and the e2e section after,
  never interleaved with the run log)
- **`--details`**: by default only the failing assertion line is printed; **the server log tail and full stack
  traces appear only when `--details` is passed**
- **`--outfile=<path>`**: a plain-text transcript of the terminal output (combinable with `--report`)

### Fake client (cross-version)

- Packet names and fields are confined to an **enum** (`PACKETS`) and **payload constructors** (`payloads`),
  resolved per version and validated against minecraft-data
- **1.18.x**: commands go through `chat` and need the `/` prefix; **1.19+**: `chat_command` (no prefix)
- **1.21.2+**: the client must also send the serverbound `player_loaded` (minecraft-protocol does not send it;
  without it newer servers ignore the player's movement and interactions)
- `E2E_CLIENT_TRACE=1` prints the fake client's packet sequence and state transitions for cross-version diagnosis

### Measured results (2026-09-26)

- Folia's former deadlock scenario (long synchronous block writes plus an event on the same region): before the
  fix `event timeout: entitySpawn … pending=1` + `task dispatch timed out` + watchdog; after the fix
  **`block-bench 6 rows` (~5.5s)** completes with no watchdog and no timeouts
- `full-folia`: **117 passed** (only the two known platform differences remain: scoreboard objective creation and
  the missing `PlayerTeleportEvent`)
- Paper `full`: **119 passed / 0 failed**

## FAQ

**Q: Why do other plugins' tasks wait while an event is being handled?**
A: event mode pauses the general dispatch cycle and only the event thread consumes the pools - and it takes only
the **event plugin's** tasks. The rationale is that an event corresponds to a (region, plugin set); concurrent
events are naturally separated per plugin. Other plugins' tasks are delayed by a bounded amount (<= the 5s event
timeout).

**Q: Why does the JS thread not wait forever on a dispatched task?**
A: dispatched tasks have an entry and a **dispatch guard** in the in-flight table; when an event fires, `SpinPump`
**takes back and executes** the plugin's dispatched-but-not-yet-started tasks (the Folia copy wakes up, sees
`RECLAIMED` and returns at once with its result dropped). "JS waits for the task" and "the event waits for JS" can
therefore no longer block each other.

**Q: What happens when `inflight` is full?**
A: the cycle takes nothing that round (the original spin-drain semantics, with no exemption for in-place tasks) and
waits to be woken by completions; reclamation frees slots so progress cannot stall.

**Q: Why is there no global TPS on Folia?**
A: Folia ticks per region and has no global tick loop; `server.getTps` returns `null` and plugins must handle the
unavailability.

**Q: Why is Java 17 mandatory?**
A: the runtime, the template and the JNI bridge are compiled for Java 17 (class file 61), which is what lets the plugin
remapper of older Paper (older ASM) read them; a server below Java 17 refuses to load the plugin with
`UnsupportedClassVersionError`. The reason 1.18-1.20 are still only partially usable is no longer the class version but
runtime compatibility with older APIs and the fake client's action timing.

**Q: Why are some assertions red on Folia?**
A: platform differences are **not special-cased and not waived**: Folia cannot create global scoreboard objectives,
`teleportAsync` does not fire `PlayerTeleportEvent`, and `World#getPlayers` is region-scoped. Those checks fail
honestly and the multi-version matrix surfaces them.

**Q: How do I diagnose `Tick region … has not responded`?**
A: the message means a region thread did not return for a long time - in Yeow terms usually an event spin or a long
task occupying that region. Use `--server-log` for the timeline and `-Dyeow.debug.sched=true` to watch
`[sched] reclaim id=…` lines.

**Q: Why does calling `teleportSync()` inside a `playerTeleport` handler always time out?**
A: the synchronous call blocks the plugin's only JS thread, while the event thread is spinning and waiting for that very thread to complete the event; completing the teleport then needs the destination region's tick - the thread the event occupies. The three parties wait for each other until the 5s timeout (reclamation cannot save this case either, see the capability boundary). Use the asynchronous API.

**Q: Can reclamation rescue synchronous calls?**
A: no. It only handles tasks that are already dispatched and whose target is the current thread; "synchronously waiting for a cross-region or inherently asynchronous operation" is outside its reach - there is nothing to take back, because the tick that would complete it is the tick you are occupying.

## Platform transparency

- **Identical upper API**: `yeow-api` (Player/World/Event/Command/Worker/fs/http/...) behaves the same on Paper and
  Folia; event fields, command protocol and MiniMessage semantics are identical.
- **Platform-independent plugin packages**: a `.yeow.zip` carries no platform binding and can move between Paper and
  Folia unchanged.
- **Differences live in the runtime**: the scheduling model, thread model and task executor are internal details;
  `getEnv().platform` reports `"paper"` or `"folia"`.

## Deployment

**Identical to Paper**:

1. Put the Folia runtime jar (`yeow-runtime-folia-0.7.0.jar`) into the server's `plugins/`;
2. Put plugin packages (`.yeow.zip` or template JARs) into `plugins/Yeow/` (auto-scanned) or load them with
   `/yeow load <path>`;
3. Plugin data, `/yeow` admin commands and hot reload behave exactly as on Paper;
4. **The server must run JDK 17+** (the runtime, template and bridge are compiled for Java 17).

For development, `npm run dev` works as on Paper: point `yeow.config.json`'s `paperJar` at a Folia build and replace
the runtime jar under `.yeow/assets/` with the Folia one.
