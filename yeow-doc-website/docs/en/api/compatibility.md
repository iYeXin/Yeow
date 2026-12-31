# Cross-Platform Compatibility and the Three Tiers

The Yeow server specification has three tiers: **Core**, **Standard**, and **Extension** (see [Three-Tier Specification](../specifications/tiers.md)). This page is for plugin developers: what the tiers mean for you, how to write cross-platform plugins, and which common patterns cause trouble.

## The one-line rule

- **Core only**: the plugin runs on every conformant Yeow runtime and needs **no capability probing**. Recommended default for portable plugins.
- **Standard**: mainstream runtimes (Paper / Folia / NeoForge) generally implement it, but there may be **declared approximations**; keep fallback paths for cancellation semantics, exact fields, and platform metrics.
- **Extension**: **must** feature-detect with `supports()` and provide a fallback; no cross-platform promise.

## Detecting what the current runtime supports

```ts
import { getEnv, supports } from 'yeow-api';

const env = getEnv();
env.spec.level;                              // 'none' | 'core' | 'standard' | 'extension'
supports('task:player.setPlayerListName');   // 'full' | 'approx' | 'none'
supports('event:playerMove');                // 'full' | 'approx' | 'none'
```

- `env.spec.level` is the **highest contiguous implemented tier** claimed by the runtime; per-item support is authoritative through `supports()` (the same data as `env.capabilities`).
- Every task and event is covered: task ids look like `player.get`, event names are camelCase like `playerJoin`.
- On **old runtimes** (no injected `capabilities`), `supports()` falls back to **Core-only**: only Core items return `full`, everything else `none`. Probe code never needs to check the runtime version.
- `≈ approx` means "implemented with a declared limitation" (e.g., a runtime cannot truly cancel an event, or a field is approximate). See the platform docs and the [capability matrix](../specifications/capability-matrix.md).

```ts
if (supports('task:player.setPlayerListName') === 'full') {
  await player.setPlayerListName('<gold>VIP</gold>');
} else {
  await player.setDisplayName('VIP'); // fallback
}
```

## Tier quick reference (generated)

The table below is generated from the tier metadata by build tooling; per-item lists are in the [Core Specification Checklist](../specifications/core.md) and the [capability matrix](../specifications/capability-matrix.md).

<!-- spec-tier-overview:start -->
| Module | Core | Standard | Extension |
| --- | --- | --- | --- |
| `server` | 4 | 4 | 1 |
| `player` | 32 | 19 | 3 |
| `world` | 26 | 20 | 1 |
| `entity` | 16 | 23 | 0 |
| `inventory` | 11 | 6 | 0 |
| `pdc` | 6 | 0 | 0 |
| `command` | 4 | 0 | 0 |
| `event` | 3 | 0 | 0 |
| `permission` | 4 | 0 | 0 |
| `block` | 1 | 0 | 0 |
| `material` | 3 | 0 | 0 |
| `scoreboard` | 0 | 24 | 0 |
| `bossbar` | 0 | 12 | 0 |
| `advancement` | 0 | 5 | 0 |
| `recipe` | 0 | 1 | 2 |
| `chunk` | 0 | 0 | 2 |
| Events (event names) | 21 | 13 | 7 |

(Cells are item counts; per-item lists are in the [Core Specification Checklist](../specifications/core.md) and the [capability matrix](../specifications/capability-matrix.md).)
<!-- spec-tier-overview:end -->

## Writing Core-only plugins

- Call only Core-tier tasks/events (see the [Core Specification Checklist](../specifications/core.md)).
- Use **registry keys / canonical enums** for core value domains, never platform-proprietary enum names:
  - blocks/items/entities/biomes/sounds/particles/enchantments/potion effects/attributes/damage types → `minecraft:xxx` registry keys (e.g. `minecraft:block.note_block.pling`, not Paper's `Sound` enum name).
  - gamemode `survival|creative|adventure|spectator`, difficulty `peaceful|easy|normal|hard`, environment `NORMAL|NETHER|THE_END|CUSTOM`, text color names / hex.
  - event causes: `entityDamage.cause` is an R1 damage type key (e.g. `minecraft:player_attack`), **not** legacy enum names like `ENTITY_ATTACK`.
- Use the **core MiniMessage subset** for text: named colors, `<#rrggbb>`, bold/italic/underlined/strikethrough/obfuscated/reset, `<newline>`, backslash escaping, tag nesting.
  - Unsupported effects (e.g. gradients) may degrade to plain styling, but runtimes **never show raw `<...>` tags to players**.
  - A `Message` object guarantees at least the `{ text }` plain-text fallback; `{ key, args }` localization is Standard.
- The Core event contract covers core payload fields, fields documented as writable, and cancellation on cancellable events; fields marked "standard field" (e.g. `joinMessage`, writing `playerDeath.deathMessage`, writing `playerRespawn.respawnLocation`) must not be treated as Core guarantees.
- Do not rely on `playerChat.format` (deprecated: not in the payload; writes are ignored).

## Platform/version details not to depend on

| Don't rely on | Do instead |
| --- | --- |
| Paper/Bukkit enum names (`Sound`, `Material`, `ChatColor`, `ClickType`, `DisplaySlot`, `DamageCause`, etc.) | Use registry keys or Core/Standard canonical enums; lenient input does not imply non-canonical output |
| Fixed game rule names (`doDaylightCycle`, etc.) | Game rules are **Standard** and version-dependent (26.x renames such as `advanceTime`); read them dynamically with `world.getGameRules()`, and pass historical aliases on input |
| `Message.key` localization | Core guarantees only the `text` fallback; `key/args` needs Standard support (not per-field detectable via `supports()`; check the platform docs) |
| Non-canonical output strings | Core value domains have strict canonical output (R1/R2/R4/R5); do not assume arbitrary case/namespaces |
| Writes on read-only events | Only fields marked writable (and `cancelled`) are guaranteed to take effect; "standard field" caveats apply |

## Extension capabilities (probe before use)

These belong to the **Extension** tier; availability varies across platforms — always call `supports()` and degrade:

- Tasks: `server.getTps`, `player.setPlayerListName`, `player.setBorder`, `world.getWorldType`, `chunk.getSnapshot` / `chunk.getTopSnapshot`, `recipe.add` / `recipe.remove`, `player.getFlying` (compatibility alias of `player.isFlying`).
- Events: `blockFade`, `blockSpread`, `blockExplode`, `serverPing`, `projectileLaunch`, `playerResourcePackStatus`, `inventoryClick` (on some platforms only for custom menus).
- Protocol/service: `service.registerNative` (native subprocess) and the chunk snapshot format.

## Known approximations within Standard (reference runtimes)

These are clear, frequent capabilities, but platforms may approximate them differently; see the [capability matrix](../specifications/capability-matrix.md) and platform docs:

- Event cancellation: `entityExplode` (when the explosion cannot really be cancelled, its blocks are cleared), `inventoryOpen` (closed immediately), `playerInteract` (only some interaction types cancellable).
- Event derivation: `playerMove` / `playerToggleSneak` / `playerToggleFlight` / `foodLevelChange` on platforms without dedicated events use tick state-diffing (same-tick round trips may be missed); `entitySpawn` may fire repeatedly on chunk reloads; `blockGrow` may only cover feature growth.
- Scoreboard / BossBar / advancements / recipes: generally available on mainstream runtimes, but Folia cannot create global scoreboard objectives/teams; `recipe.add/remove` needs extra paths on datapack-driven platforms (Extension).
- `yaw`/`pitch` of world spawn / bed spawn / respawn locations: vanilla does not store facing; fixed to 0.

## FAQ

**Q: I want one plugin to support Paper, Folia and NeoForge. How?**
A: Keep functionality within Core. When you need platform features, probe with `supports('task:...')` / `supports('event:...')` and provide fallbacks.

**Q: Can I still use a task that `supports()` reports as `approx`?**
A: Yes, but accept the documented approximation (e.g. cancellation implemented as "zero damage" vs a true cancel); treat behavior-sensitive logic as possibly not fully effective.

**Q: `getEnv().spec.level` is `standard`; can I assume all Standard items are available?**
A: `level` is the highest contiguous implemented tier, but individual items may still be `approx`. Check `capabilities` / `supports()` and allow for approximations.

**Q: What does `Not implemented: <type>` (`code: not-implemented`) mean?**
A: The task type is unimplemented on the runtime (an Extension not done, or an unknown task). Check the error object's `code` instead of parsing platform wording.

**Q: Can `playerChat` still rewrite/cancel messages?**
A: **Yes** (Core contract): `e.message = …` and `e.cancelled = true` take effect on Paper/Folia (`AsyncChatEvent`) and NeoForge (`ServerChatEvent`). The `format` field is deprecated.

**Q: Can I use full MiniMessage for text styling?**
A: Core guarantees the subset; full MiniMessage (gradients, click, hover, fonts, etc.) is Standard, and live-data tags are Extension. Disabled effects degrade rather than exposing raw tags.

## Further reading

- [Three-Tier Specification](../specifications/tiers.md) — definitions and hard rules
- [Core Specification Checklist](../specifications/core.md) — full Core list
- [Value Appendix](../specifications/values.md) — value domains by tier and format rules
- [Capability Matrix](../specifications/capability-matrix.md) — per-item implementation by reference runtime
