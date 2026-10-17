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
| `yeow`            | { platform, version } | Runtime information (e.g. `{ platform: 'paper', version: '0.5.0' }`)                              |
| `timestamp`       | number                | Epoch milliseconds (fractional part is microseconds; **computed locally on every call**)           |
| `pluginDir`       | string                | Plugin data directory path (e.g. `plugins/my-plugin` on Paper/Folia; the main plugin directory in a Worker) |

> **Why this one is synchronous while others are not**: the static fields are injected by the runtime at load
> time as `__env`, and `timestamp` comes from the local high-resolution clock — `getEnv()` uses no channel,
> never blocks, and has no cross-thread round trip. It is a *local call* (same category as `Player.inventory`),
> not the kind of sync API that was removed.
>
> Implementations must inject `__env` before executing plugin code (see the "Global Variables" section of the
> platform specification).
