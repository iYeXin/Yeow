# Three-Tier Specification: Core / Standard / Extension

> This page defines the three-tier structure of the Yeow server specification: **Core**, **Standard**, and **Extension**.
> Every specification item (task, event, value domain, text feature, format) belongs to exactly one tier. Runtimes take on obligations according to the tier; plugins choose what they depend on accordingly.

## Why tiers

Yeow targets multiple platforms (Paper / Folia / NeoForge, and more MC versions and platforms in the future). Portability differs widely across capabilities:

- Paper's API surface (Bukkit enums `Sound` / `Material` / `ChatColor`, client-packet details, etc.) is not portable;
- some tasks are a single getter, others need menus/packets, datapack reloads, or accessor injection;
- some semantics can only be approximated cross-platform (state diffing, post-action rollback, uncancellable events);
- some events have no upstream hook on a platform and need mixins.

If every item were "the specification", a new platform would remain non-conformant until it implemented all 218 tasks and 41 events — every onboarding would enter deep water. The tiers provide a verifiable **interoperability floor**:

- **Core only** = a valid Yeow Core Runtime that runs every Core plugin and can validate a new platform;
- **Standard** = mainstream ready;
- **Extension** = platform-specific capabilities; plugins must feature-detect.

---

## Tier definitions

| Tier | Normative word | Criteria | Runtime obligation | Plugin may assume | Acceptance |
| --- | --- | --- | --- | --- | --- |
| **Core** | **MUST** | Simple to implement, clear semantics, consistent across platforms, high frequency | Must implement **fully**; no approximation / state diffing / mixin to patch semantics; protocol layer, core value domains, core formats and core text subset are consistent | A Core-only plugin runs on any conformant runtime **without capability checks** | Core conformance suite passes |
| **Standard** | **SHOULD** | Not overly complex to implement, semantics fairly clear, **or** very high frequency | Should implement as far as possible; unimplemented or approximated items must be declared in the capability table (never silent) | May rely on mainstream support; for cancellation semantics, exact fields, platform metrics check `supports` or tolerate declared approximations | Standard suite (approx per declaration) |
| **Extension** | **MAY** | Platform-specific, needs deep integration (mixin / accessor / client packets), heavy or low-frequency, or only exists on some platforms | Optional per item; must declare support level | Must feature-detect with `supports()` and provide fallback; no compatibility guarantee | Not part of conformance |

### Support level (orthogonal to tier)

Each implemented item also has a **support level**:

| Support | Meaning |
| --- | --- |
| `full` | Fully implemented, satisfies all semantics of the item |
| `approx` | Implemented with a documented approximation (Standard/Extension only) |
| `none` | Not implemented (not allowed for Core; must be declared for Standard/Extension) |

Capabilities are exposed via `getEnv()` (`spec.level` plus per-item `capabilities`); plugins can query `supports('task:<type>')` / `supports('event:<key>')`. `spec.level` is the highest contiguous **implemented** tier (no item with support `none`); per-item `full`/`approx`/`none` is authoritative in `capabilities`. A Core item reported as `approx` means strict Core conformance is not yet reached (align with the platform limitation docs); when an old runtime injects no capability fields, `supports()` falls back to Core-only.

---

## Hard rules

1. **One tier per item**. Composite objects may be **tiered per field**: `ItemStack.meta`, `world.snap`, event payloads, `Message` fields; the core contract covers only core fields.
2. **No approximable capability in Core**: anything a reference runtime can only do via tick-diffing, state diffing, mixins, post-action rollback, or close-after-open belongs to Standard/Extension. Two exceptions: rules 3 and 4.
3. **Core value domains stay neutral**: no platform-proprietary enum names (Paper `Sound` / `ChatColor` / `ClickType`, etc.). Core values = R1 registry keys, R2 lowercase canonical strings, R4 translation keys, a small set of platform-neutral fixed enums, color names/hex. Lenient input aliases (legacy enum names, omitted namespace, case) are allowed; **canonical output is required**. See [Value Appendix](values.md).
4. **Text degradation exception**: the Core MiniMessage subset allows incomplete style effects (e.g., unsupported gradients degrade to the nearest color/plain text; `<obfuscated>` may degrade), but **no tag may ever be shown to players as raw `<...>` markup** — runtimes must consume tags or render their plain text content. Standard = nearly complete MiniMessage rendering; Extension = tags requiring live data, interaction, or platform capabilities (`<score>` / `<nbt>` / `<selector>`, etc.).
5. **The protocol layer is Core as a whole**: package structure, `yeow.json`, `.yeow/main.js`, assets, load flow, lifecycle frames (INIT/LOAD/DISABLE/RELOAD), `$send`/`$hm` frames, callback system, permission model, and the `timer` / `log` / `env` / `debug` / `fs` / `http` / `assets` / `worker` / `service` channels are platform-neutral and must be implemented by every Yeow runtime. **`service.registerNative`** (native subprocesses: SHA-256 declaration, extraction, spawn, TCP frame protocol) is an **Extension** capability (it depends on whether the host permits spawning processes); runtimes may declare it per item. `worker` remains Core.
6. **Tiers are nested**: a runtime claiming Standard must fully satisfy Core; Extension items may be supported sparsely and are declared per item in the capability table. `spec.level` is the **highest contiguous implemented tier** (per-item support in `capabilities`; a Core item reported as `approx` is a declared deviation from Core conformance and must be noted in the platform docs).
7. **Tier changes**: Core only grows, never shrinks (demotion is breaking). Promotion Standard → Core requires all reference runtimes to reach `full` and pass the Core conformance suite. Before V1 tiers may still change, but every change must be synced to docs and the changelog.

---

## Current split (first version)

- **Tasks**: the specification metadata holds **233** task entries = **Core 110 / Standard 114 / Extension 9** (including 11 control frames — all Core — plus reference-only entries such as `material.*` and `player.getFlying`; `player.getFlying` is a compatibility alias of `player.isFlying` and is Extension). Each module page starts with a "Tiers" quick list; the full Core task checklist is [Core Specification Checklist](core.md).
- **Events**: 41 = **Core 21 / Standard 13 / Extension 7**. Per-item labels are in the [Event overview](event/index.md) and the [Core Specification Checklist](core.md).
- **Value domains**: see [Value Appendix](values.md) (Core format rules and fixed enums / Standard / Extension / version-varying domains).
- **Text / MiniMessage**: Core subset / nearly complete Standard / interactive & dynamic Extension.
- **Formats / protocol**: protocol layer is entirely Core; basic `ItemStack.meta` fields and core object shapes are Core; full `meta` and full MiniMessage are Standard; the chunk snapshot format and the `native-service` protocol are Extension.

> Concrete implementation lists and the reference-runtime support matrix are generated from implementations by build tooling and kept in sync with the docs.
