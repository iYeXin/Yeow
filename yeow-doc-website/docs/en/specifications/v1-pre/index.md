---
title: Pre-V1 Planning
---

# Pre-V1 Planning (v1-pre)

> **Planning only — this page is not an implementation commitment and requires no runtime work.**
> Before V1, the foundation (task/event protocol, payload shapes, cancellation semantics, platform capability model)
> may still change in breaking ways. Adding more tasks/events to the spec now would only create
> unnecessary complexity and migration cost. This directory therefore **adds no normative entries**;
> it records the candidate pool and rationale to revisit after V1 is frozen.

## Scope and principles

- **v1-pre is a candidate pool**: any item may be changed, merged, or dropped before V1. Plugins **must not** rely on anything here.
- **Fix the foundation before broadening**: an item enters the spec only when it is "implementable across platforms + cancellable semantics can be expressed + payload can be neutralized".
- **Three things we do not do**: no new `task` / `event` entries; no changes to existing request/response/event signatures; no platform-specific enums (Bukkit `Material` / `ChatColor` / `Sound`, etc.) in core value domains.
- **Entry bar (post-V1)**: a normative entry + **at least two platform implementations** + e2e assertions + capability-matrix annotation.

## Event planning

### 1. Unify what "cancelled" means

Today `cancelled` conflates "prevent the action" (`blockBreak`), "rewrite the result" (`playerRespawn`) and "roll back after the fact" (`entityDeath`), while platforms differ in what they can actually cancel. The V1 spec revision should layer it as follows:

| Treatment | Events |
| --- | --- |
| **Keep cancellation** (pre-action) | `blockBreak` / `blockPlace`, `playerInteract` (incl. future entity interaction), `inventoryClick`, `playerDropItem`, `playerPickupItem`, `playerTeleport`, `playerCommand`, `playerChat`, `playerItemConsume` (move to `UseItem.Start`), `entityDamage` (`LivingIncomingDamageEvent`), `entityTarget`, `entityRegainHealth`, `entitySpawn`, `projectileHit`, `projectileLaunch`, `entityTame` / `entityBreed` / `entityMount`, `entityShootBow`, `blockDrops`, `blockFertilize`, `piston` |
| **Remove cancellation** (post-action / informational) | `playerJoin`, `playerQuit`, `inventoryClose`, `playerAdvancementDone`, `serverPing`, `playerResourcePackStatus` |
| **Turn into writable fields** (do not express result changes via `cancelled`) | `playerRespawn` (`respawnLocation`), `playerDeath` / `entityDeath` (`drops` / `xp`), `serverPing` (`motd` / counts), `playerChat` (`message`) |
| **Read-only** (no reliable cancellation) | `playerToggleSneak`, `playerToggleFlight`, `foodLevelChange`, `playerMove` (or explicit opt-in + throttling) |

### 2. Neutralize payloads

- `cause` / `deathType` / `damageType` become **namespaced keys** (e.g. `minecraft:player_attack`); stop mixing enum names and `msgId`.
- `joinMessage` / `quitMessage` leave the core events (writability differs by platform); if needed, move to a `messages` extension.
- `deathMessage` becomes a Message object (`{key, args, text}`), not just `text`.
- `inventoryType` becomes a container-kind enum (`CHEST` / `FURNACE` / …), not a platform registry key.
- `playerTeleport.cause` must be the real source (`PLUGIN` / `COMMAND` / `PORTAL` …), never hardcoded `PLUGIN`.
- Entity events gain `damager` / `sourceEntity` (damage attribution).
- `entitySpawn`: exactly one event per spawn (no duplicates from chunk loads / dimension changes).

### 3. Candidate events (evaluated after V1, by value)

| Priority | Events |
| --- | --- |
| **P0** | `playerInteractEntity`, `blockDrops`, `entityPickupItem`, `playerItemHeld`, `playerItemBreak`, `playerSwapHandItems`, `entityShootBow`, `blockFertilize` |
| **P1** | `playerBedEnter` / `playerBedLeave`, `entityTame`, `entityBreed`, `entityMount` / `entityDismount`, `entityTeleport`, `entityChangeBlock`, `blockPistonExtend` / `blockPistonRetract`, `playerCraftItem` / `playerSmeltItem`, `playerEnchant`, `playerTrade`, `entityTransform`, `playerChangedWorld`, `worldLoad` / `worldUnload` / `worldSave`, `timeSkip`, `gameRuleChange`, `difficultyChange`, `statAward`, `playerRespawnPosition` |
| **P2** | The rest (`playerHarvestCheck`, `playerBreakSpeed`, `livingFall`, `livingKnockback`, `livingBreathe`, `livingShieldBlock`, `livingUseTotem`, `mobEffectAdded` / `Removed`, `equipmentChange`, `explosionPrime`, `entityStruckByLightning`, `entityMobGriefing`, `chunkLoad` / `chunkUnload`, …) |

### 4. Strategy for events with no upstream hook

| Event | Strategy | Note |
| --- | --- | --- |
| `projectileLaunch` | **mixin** | Cross-platform value (block arrows, modify velocity); must be done after V1 |
| `inventoryClick` (vanilla containers) | **mixin** | Cross-platform value (menus, anti-dupe); custom GUIs already work |
| `blockExplode` | **synthesize** | `ExplosionEvent.Detonate` with no entity source; no mixin needed |
| `serverPing` | mixin or platform extension | Very platform-specific, medium value |
| `playerResourcePackStatus` | platform extension | Low frequency |
| `blockFade` / `blockSpread` | mixin or Paper extension | Low frequency, strongly Paper-bound |

### 5. Capability metadata (partially landed 2026-12; remainder after V1)

Landed (see [Three-Tier Specification](../tiers.md)):
- Three-tier definitions (Core/Standard/Extension), tier metadata `spec-tiers.json` and the generated [capability matrix](../capability-matrix.md) (validated by `consistency`);
- Runtime capability declaration: `getEnv().spec.level`, `getEnv().capabilities.tasks/events` (`full` / `approx` / `none`), `supports('task:<type>')` / `supports('event:<key>')`;
- Error semantics: error object `code` (`not-implemented` / `platform-unsupported` / `permission-denied` / `invalid-argument` / `error`); unimplemented unified as `Not implemented: <type>`;
- Core conformance suite `node tests/run.mjs core` (Core-only; the onboarding acceptance surface).

Still planning (after V1): per-event `EventSpec` (`cancellable` / `cancelSemantics` / `frequency`, etc. — currently expressed by tiers + the platform approximation override table + platform limitation docs), cross-platform per-field conformance e2e, machine-readable `mixin` support status:

```ts
type Support = 'full' | 'approx' | 'mixin' | 'none';

interface EventSpec {
  key: string;
  platforms: Record<'paper' | 'folia' | 'neoforge', Support>;
  cancellable: 'always' | 'platform' | 'never';
  cancelSemantics?: 'prevent' | 'rollback' | 'suppress-result' | 'none';
  frequency: 'low' | 'high';
}
```

- Generated by a `coverage`-style tool from "spec × platform × implementation", never hand-written.
- `cancellable: 'platform'` means capabilities differ; plugins must consult `cancelSemantics` for the actual effect.

## Task planning

### 1. De-Bukkit the value domains

- `Material` → block/item registry keys (keep enum aliases for compatibility).
- `ChatColor` / `Sound` / `InventoryType` / `DisplaySlot` / `ItemFlag` → unified keys or platform-neutral enums.
- `ItemStack.meta` should cover `enchantments` / `customModelData` / `potionEffects` / `attributeModifiers` (current implementations cover only 4 fields).

### 2. Candidate tasks (evaluated after V1)

| Priority | Tasks |
| --- | --- |
| **P0** | `block.getDrops`, `entity.getAttributes` / `setAttribute`, `player.getAttackCooldown` |
| **P1** | `player.getClientBrand` / `getLocale`, `server.getMotd`, `entity.getPose`, `world.getWeather` (if not covered) |
| **P2** | Remaining platform capabilities (advanced chunk operations, etc.) |

### 3. Non-portable capabilities (declare honestly, do not fake support)

`recipe.add` / `recipe.remove` (define asynchronous "datapack + reload" semantics), `player.setPlayerListName` (accessor/mixin), `player.setBorder` (removed), `world.getWorldType` (no equivalent), custom scoreboard persistence, per-player boards (packet-based), world-level PDC (JSON file).

## Spec mechanics (partially landed)

- **Capability matrix**: `platforms` × `cancellable` × `support`, generated from implementations and validated with the coverage docs — **landed** (three tiers + platform approximation override table, checked by `consistency`).
- **Error semantics**: distinguish `not-implemented` from `approximated` so plugins can choose a fallback — **landed** (error object `code`; approximations are declared per item in the capability table, not returned per call).
- **Cross-platform consistency e2e**: assert the same field set for the same event on multiple platforms — **Core suite landed** (`node tests/run.mjs core`); a per-field cross-platform matrix is still pending.

## Explicitly out of scope before V1

- No new `task` / `event` entries.
- No signature changes to existing requests/responses/events.
- No mixins for platform-specific events.
- The candidate list here is **not** a compatibility promise.

## Suggested V1 gates

1. Task/event protocol frozen (including cancellation semantics and payload fields).
2. Capability matrix generated and enforced in CI (same pipeline as the spec-drift check).
3. Cancellation semantics consistent across the three platforms, or platform differences explicitly declared.
4. Cross-platform payload consistency e2e covering P0 events.
