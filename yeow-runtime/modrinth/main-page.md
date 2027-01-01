# Yeow

> **Write Paper and Folia plugins in TypeScript / JavaScript.**

Yeow is a **plugin runtime and framework** for Paper-family servers. Plugins are written in **TypeScript or JavaScript** with modern tooling (npm, esbuild, full type inference), run inside their own isolated **QuickJS** threads, and can be loaded, reloaded or unloaded **without restarting the server**.

---

## Why Yeow

| | Java plugin | Yeow plugin |
|---|---|---|
| Language | Java | **TypeScript / JavaScript** |
| Add or update without restarting | usually no | **Yes** — `/yeow load`, `.yeow.zip` auto-scan |
| Hot reload while developing | partial | **WebSocket hot reload + source-map error locations** |
| Type safety | javac | **tsc + complete typings** |
| Crash isolation | a bad plugin can stall ticks | **one isolated thread per plugin** |
| Platform | Paper | **Paper + Folia** (same plugin package) |

Yeow is built for developer productivity: an all-async API that never blocks the server thread, read-only snapshots for batch reads, a default-deny permission model, and a documented compatibility tier system so plugins know exactly what each runtime supports.

---

## Quick Start

```bash
npm create yeow@latest -- -y --ts
cd my-plugin
npm install
npm run dev        # starts a Paper test server with hot reload
npm run build      # -> dist/<name>-<version>.jar + .yeow.zip
```

On the server:

1. Put **`yeow-runtime-0.9.0.jar`** into `plugins/` (use the **Folia** build on Folia servers).
2. Drop plugin packages (`.yeow.zip`) into `plugins/Yeow/` — they are scanned automatically — or load one live with `/yeow load <path|url>`.
3. Manage plugins with `/yeow install`, `/yeow update`, `/yeow unload`, `/yeow reload`; inspect performance with `/yeow profile`.

The same `.yeow.zip` runs unchanged on Paper, Folia, and any other conforming runtime.

---

## A plugin in TypeScript

```typescript
import { onLoad, eventOn, eventSubscribe, command, log } from 'yeow-api';

// Mutating listener: the runtime waits for the handler and applies written fields.
eventOn('playerJoin', (e) => {
  e.joinMessage = '<green>Welcome back!</green>';
});

// Read-only observer: never blocks the server.
eventSubscribe('playerJoin', async (e) => {
  const name = await e.player.getName();
  await e.player.sendMessage(`<green>Hello, ${name}!</green>`);
});

onLoad(() => {
  command.register('heal', {
    description: 'Restore your health',
    permission: { node: 'myplugin.heal', default: 'op' },
    async executor(p) {
      if (p.sender === 'CONSOLE') return;
      const player = p.sender;
      await player.setHealth(await player.getMaxHealth());
      await player.sendMessage('<green>Healed!</green>');
    },
  });
  log.info('MyPlugin loaded');
});
```

All game state is accessed through async methods (`await player.getHealth()`, `await player.setHealth(20)`), never synchronous property access. Use `const s = await player.snap()` to read many fields in one round-trip.

---

## What's included

- **Game API** — players, worlds, entities, items and inventories, custom GUIs, boss bars, scoreboards, advancements, recipes, PDC, sounds, particles, potions, commands and events.
- **Runtime services** — filesystem, HTTP client and `yeow-server` HTTP server, gzip/UTF-8 utilities, logging, environment/capability info, worker threads, and a cross-plugin service registry.
- **Native services** — bundle Go/Rust/C++ binaries and run them via a managed TCP protocol (explicit permission and SHA-256 approval required).
- **Developer tools** — `npm create yeow` scaffolding, dev server with hot reload and full async-stack source-map errors, read-only snapshots, and a profiler.
- **Safety** — sensitive capabilities (`fs:server.*`, `http:*`, `service:registerNative`, `assets:extract`) are denied unless declared.

### Three-tier compatibility specification

Yeow's API surface is split into **Core**, **Standard**, and **Extension** tiers:

- **Core** — required, must be implemented fully by every runtime.
- **Standard** — expected, with declared approximations allowed when a platform cannot provide exact semantics.
- **Extension** — optional; plugins must probe before use.

Plugins can inspect the current runtime with `getEnv().spec.level` and `supports('task:…')` / `supports('event:…')` / `supports('text:…')` / `supports('format:…')` / `supports('value:…')`, then degrade gracefully. See the [compatibility guide](https://cn.yexin.wiki/yeow/v1/api/compatibility).

---

## Requirements

- **Minecraft:** Paper **1.18 – 26.3**, or Folia (use the Folia runtime build).
- **Java:** 17+ (use the Java version required by your server; 26.x servers run on Java 25).
- **Node.js** 22+ is only needed on the developer machine, not on the server.

---

## Upgrading to 0.9.0

0.9.0 contains breaking API changes:

- `event.on(event, handler)` is the default waiting listener (mutations are applied).
- `event.manual(event, handler)` replaces the old manual-release intercept mode.
- `event.subscribe(event, handler)` replaces `eventWatch` (read-only, never waited on).
- `event.on`, `event.manual` and `event.subscribe` are also available as `eventSubscribe` / `eventOn` top-level exports; `command.register` is available as `registerCommand`.
- Namespace objects are lowerCamelCase: `Material` → `material`, `Gzip` → `gzip`.

Full [changelog](https://cn.yexin.wiki/yeow/v1/changelog).

---

## Documentation and links

- **Chinese documentation (maintained):** https://cn.yexin.wiki/yeow/v1/
- **English documentation (read-only archive):** https://docs.yexin.wiki/yeow/v1/
- **Getting started:** https://cn.yexin.wiki/yeow/v1/getting-started
- **API reference:** https://cn.yexin.wiki/yeow/v1/api/
- **Compatibility tiers:** https://cn.yexin.wiki/yeow/v1/api/compatibility
- **GitHub:** https://github.com/iYeXin/Yeow
- **Hangar downloads:** https://hangar.papermc.io/iYeXin/Yeow/versions

---

## License

MIT for the runtime, API and tooling. QuickJS (MIT) is bundled through quickjs-wrapper (Apache-2.0).
