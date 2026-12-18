# Environment Info (Env)

Retrieves runtime environment information — **a purely local read, no round trip**.

```js
import { getEnv } from 'yeow-api';

const env = getEnv();   // synchronous return (local read, no $send involved)
console.log(env.arch, env.minecraftVersion, env.yeow.version);
```

Returns `EnvInfo`:

| Field             | Type                  | Description                                                                                        |
| ----------------- | --------------------- | -------------------------------------------------------------------------------------------------- |
| `cpus`            | number                | Number of logical CPU cores (snapshot at load)                                                     |
| `memory`          | number                | Total JVM memory in bytes (snapshot at load)                                                       |
| `arch`            | string                | System architecture (e.g. `windows-x64` / `linux-x64` / `linux-arm64`)                             |
| `minecraftVersion`| string                | Minecraft version (e.g. `1.21.4`)                                                                  |
| `yeow`            | { platform, version } | Runtime information (e.g. `{ platform: 'paper', version: '0.9.0' }`)                              |
| `pluginDir`       | string                | Plugin data directory path (e.g. `plugins/my-plugin` on Paper/Folia; the main plugin directory in a Worker) |
| `spec`            | { level }             | Three-tier capability: `level` = `none` / `core` / `standard` / `extension` (highest contiguous *implemented* tier claimed by the runtime; old runtimes missing it fall back to `core`) |
| `capabilities`    | { tasks, events }     | Per-item support: `full` (complete) / `approx` (implemented with a declared approximation) / `none` (not implemented); missing items count as `none`; empty on old runtimes |

> The env info is a static snapshot injected by the runtime at load time; reading it uses no channel.
> Use `Date.now()` / `performance.now()` when you need time. Implementations must inject `__env` before
> executing plugin code (see the "Global Variables" section of the platform specification).

## Capability probing: `supports(id)`

```js
import { supports } from 'yeow-api';

supports('task:player.setPlayerListName'); // 'full' | 'approx' | 'none'
supports('event:playerMove');              // 'full' | 'approx' | 'none'
```

- `id` is `task:<taskType>` or `event:<eventKey>` (task types / event keys match the specification pages).
- When the runtime reports `capabilities`, the per-item support value is returned. **Old runtimes** (no report) fall back to **Core-only**: only Core-tier items return `full`, everything else `none`. Plugins can therefore always probe with `supports()` without checking the runtime version/platform.
- Purely local, no round trip.
- Usage: **Core**-only functionality needs no probing; **Standard** critical behavior (cancellation semantics, exact fields, platform metrics) should degrade on `approx`; **Extension** must be probed before use with a fallback path.
- `spec.level` is the highest contiguous **implemented** tier claimed by the runtime; a Core item reported as `approx` means strict Core conformance is not yet reached for that runtime (see the capability matrix and platform limitation docs).
