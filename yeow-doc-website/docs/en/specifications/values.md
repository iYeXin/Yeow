# Value Appendix: Enums and Set Rules (Three Tiers)

> Scope: enum/set values in task payloads and events. See [Three-Tier Specification](tiers.md) for the tier definitions.
>
> This appendix is maintained in three tiers: **Core / Standard / Extension**. Core value domains must be implemented by every Yeow runtime; Standard domains should be implemented as far as possible (declared approximations allowed); Extension domains are optional.
>
> **Core value rule**: no platform-proprietary enum names (e.g. Paper `Sound` / `ChatColor` / `ClickType`); registry keys always follow R1; input lenient, output strict.

---

## I. Format Rules

| Rule | Canonical Format | Tier | Applicable Domains |
| --- | --- | --- | --- |
| **R1 Registry Key** | `namespace:path` lowercase (e.g., `minecraft:zombie`) | Core | Blocks/Items/Materials, Entity Types, Biomes, Sounds, Particles, Enchantments, Potion Effects, Attributes, Damage Types, Advancement Keys, Recipe Keys |
| **R2 Lowercase Canonical String** | Lowercase (e.g., `survival`) | Core | Gamemode, Difficulty |
| **R3 Vanilla Naming (version-dependent)** | The running MC version's official rule identifier; camelCase on 1.20/1.21 (e.g., `keepInventory`), snake_case on 26.x with some renames (e.g., `advanceTime`) | Standard | Game Rules |
| **R4 Translation Key** | Vanilla translation key, lowercase dot-separated (e.g., `death.attack.lava`) | Core | `Message.key` |
| **R5 Reserved Enum** | UPPERCASE with underscores (e.g., `CHEST`) | Core / Standard / Extension | See the fixed-enum lists of each tier |

**Direction Rule (Core)**: inputs should accept multiple formats (1. omitting the `minecraft` namespace; 2. case-insensitive); outputs must strictly follow the rules above.

**Runtime Dynamic Enums**: `server.getBlocks` / `server.getItems` / `server.getMaterials` (blocks/items/materials, Standard), `world.getGameRules` (game rules, Standard), `world.getBiome(x, y, z)` (single-point biome, Core). Values of dynamic enums change with the Minecraft version and are **not enumerated by this specification**; they follow the registry of the runtime's game version.

**R3 note (Standard)**: game rules are a version-dependent value domain. Inputs must accept common historical aliases (e.g., `doDaylightCycle` is accepted for `advanceTime`, `doWeatherCycle` for `advanceWeather`); outputs use the running version's canonical rule identifier. Plugins must not treat a version's rule name as a cross-version constant.

---

## II. Value Domain Summary

| Value Domain | Canonical Format | Tier | Output |
| --- | --- | --- | --- |
| Block / Item / Material (`type`, `blockType`, `item.type`) | R1 Key | Core | R1 Key |
| Entity Type (`entity.getType`, `spawnEntity.type`, event `entityType`/`projectileType`) | R1 Key | Core | R1 Key |
| Biome (`world.getBiome`) | R1 Key | Core | R1 Key |
| Damage Type (`playerDeath.deathType`) | R1 Key | Core | R1 Key |
| Gamemode / Difficulty | R2 lowercase | Core | R2 lowercase |
| Environment (`world.getEnvironment`) | R5 UPPERCASE | Core | R5 UPPERCASE |
| Inventory Type (`inventory.getType`, event `inventoryType`) | R5 UPPERCASE (normalized container kind) | Core | R5 UPPERCASE |
| Text Color (Message / MiniMessage / legacy text) | 16 lowercase color names + `#RRGGBB` | Core | — (text parsing only) |
| `Message.key` | R4 Translation Key | Core | — (input only) |
| Block State (`world.getBlock` `state`) | Keys lowercase, values preserve type (number/boolean/string) | Core | strictly lowercase, values preserve type |
| Sound (`sound`) | R1 Key | Standard | — (input only) |
| Particle (`spawnParticle.particle`) | R1 Key | Standard | — (input only) |
| Enchantment (`meta.enchantments` key) | R1 Key | Standard | R1 Key |
| Potion Effect (`type`) | R1 Key (e.g., `minecraft:speed`) | Standard | R1 Key |
| Attribute (`meta.attributeModifiers[].attribute`) | R1 Key (e.g., `minecraft:attack_damage`) | Standard | R1 Key |
| Advancement Key (`advancement.*` `key`) | R1 Key | Standard | — (input only) |
| Recipe Key (`recipe.*` `key`) | R1 Key | Standard | R1 Key |
| Game Rules | R3 vanilla naming (version-dependent) | Standard | R3 current-version canonical name |
| Player Interaction Action (`playerInteract.action`) | R5 UPPERCASE | Standard | R5 UPPERCASE |
| Scoreboard Display Slot (`scoreboard.setObjectiveDisplay`) | R5 UPPERCASE | Standard | R5 UPPERCASE |
| Team Color (`scoreboard.setTeamColor`) | R5 UPPERCASE | Standard | R5 UPPERCASE |
| Team Options (`scoreboard.setTeamOption`) | R5 UPPERCASE | Standard | R5 UPPERCASE |
| BossBar `color` / `style` / `flag` | R5 UPPERCASE | Standard | R5 UPPERCASE |
| `ItemStack.meta.itemFlags` | R5 UPPERCASE | Standard | R5 UPPERCASE |
| `entityDamage.cause` (damage type) | R1 Key (e.g., `minecraft:fall`) | Standard | R1 Key |
| `playerTeleport.cause` / `entityRegainHealth.reason` | R5 UPPERCASE (normalized reason enum) | Standard | R5 UPPERCASE |
| World Type (`world.getWorldType`) | R5 UPPERCASE | Extension | R5 UPPERCASE (`null` when unsupported) |
| Resource Pack Status (`playerResourcePackStatus.status`) | R5 UPPERCASE | Extension | R5 UPPERCASE |
| Click Action (`inventoryClick.action`) | R5 UPPERCASE | Extension | R5 UPPERCASE |

> Platform-proprietary enum names (Paper `Sound` enum, `Material` enum names, `ChatColor`, etc.) are **not part of the specification's value domains**. Runtimes may accept them as compatibility input (the direction rule permits lenient input), but canonical output must use the formats in the table.

---

## III. Core Fixed Enums (Core)

Core fixed enums are maintained by this specification and **must be fully implemented by every Yeow runtime**:

### Gamemode (`player.getGamemode` / `setGamemode`)

`survival` / `creative` / `adventure` / `spectator`

### Difficulty (`world.getDifficulty` / `setDifficulty`)

`peaceful` / `easy` / `normal` / `hard`

### Environment (`world.getEnvironment`)

`NORMAL` / `NETHER` / `THE_END` / `CUSTOM`

### Inventory Type (`inventory.getType`, event `inventoryType`)

`CHEST` / `DISPENSER` / `DROPPER` / `FURNACE` / `WORKBENCH` / `CRAFTING` / `ENCHANTING` / `BREWING` / `PLAYER` / `CREATIVE` / `MERCHANT` / `ENDER_CHEST` / `ANVIL` / `SMITHING` / `BEACON` / `HOPPER` / `SHULKER_BOX` / `BARREL` / `BLAST_FURNACE` / `LECTERN` / `SMOKER` / `LOOM` / `CARTOGRAPHY` / `GRINDSTONE` / `STONECUTTER` / `COMPOSTER` / `CHISELED_BOOKSHELF` / `JUKEBOX` / `DECORATED_POT` / `CRAFTER` / `SMITHING_NEW`

> Custom Inventory is `CUSTOM`; player inventory is `PLAYER`. These names are **normalized container kinds**, not a literal dependency on Paper's `InventoryType` enum; `PLAYER` / `CUSTOM` are Yeow-reserved.

### Text Color (Message / MiniMessage / legacy)

`black` `dark_blue` `dark_green` `dark_aqua` `dark_red` `dark_purple` `gold` `gray` `dark_gray` `blue` `green` `aqua` `red` `light_purple` `yellow` `white`

- Also supports `#RRGGBB` hex colors (MiniMessage syntax, e.g. `<#ff8800>` or `<color:#ff8800>`).
- Text **format tags** (bold/italic/underlined/strikethrough/obfuscated/reset) belong to the core MiniMessage subset; the Core tier allows style effects to degrade, but **raw tag markup must never be shown to players**.

---

## IV. Standard Value Domains (Standard)

Standard value domains apply to mainstream runtimes; declared approximations or implementation-order differences are allowed.

### Game Rules (`world.getGameRules` / `getGameRule` / `setGameRule`)

- R3 vanilla naming, **version-dependent**: camelCase on 1.20/1.21 (e.g., `keepInventory`, `doDaylightCycle`); snake_case on 26.x with some rules renamed (e.g., `advanceTime`).
- Inputs must accept common historical aliases (lenient input); outputs use the running version's canonical rule identifier.
- Dynamic enum: `world.getGameRules`.
- Rule values are always strings (e.g., `"true"` / `"false"` / `"3"`).

### Player Interaction Action (`playerInteract.action`)

`LEFT_CLICK_BLOCK` / `RIGHT_CLICK_BLOCK` / `LEFT_CLICK_AIR` / `RIGHT_CLICK_AIR` / `PHYSICAL`

### Team Color (`scoreboard.setTeamColor`)

`BLACK` `DARK_BLUE` `DARK_GREEN` `DARK_AQUA` `DARK_RED` `DARK_PURPLE` `GOLD` `GRAY` `DARK_GRAY` `BLUE` `GREEN` `AQUA` `RED` `LIGHT_PURPLE` `YELLOW` `WHITE`

> Color names match the core text colors; here they are UPPERCASE per R5.

### Scoreboard Display Slot (`scoreboard.setObjectiveDisplay`)

`BELOW_NAME` / `PLAYER_LIST` / `SIDEBAR` / `SIDEBAR_TEAM_BLACK` / `SIDEBAR_TEAM_DARK_BLUE` / `SIDEBAR_TEAM_DARK_GREEN` / `SIDEBAR_TEAM_DARK_AQUA` / `SIDEBAR_TEAM_DARK_RED` / `SIDEBAR_TEAM_DARK_PURPLE` / `SIDEBAR_TEAM_GOLD` / `SIDEBAR_TEAM_GRAY` / `SIDEBAR_TEAM_DARK_GRAY` / `SIDEBAR_TEAM_BLUE` / `SIDEBAR_TEAM_GREEN` / `SIDEBAR_TEAM_AQUA` / `SIDEBAR_TEAM_RED` / `SIDEBAR_TEAM_LIGHT_PURPLE` / `SIDEBAR_TEAM_YELLOW` / `SIDEBAR_TEAM_WHITE` (`null` clears the display)

### Team Options (`scoreboard.setTeamOption`)

| Field | Values |
| --- | --- |
| `option` | `NAME_TAG_VISIBILITY` / `DEATH_MESSAGE_VISIBILITY` / `COLLISION_RULE` |
| `value` | `ALWAYS` / `NEVER` / `FOR_OTHER_TEAMS` / `FOR_OWN_TEAM` |

### BossBar (`bossbar.*`)

| Field | Values |
| --- | --- |
| `color` | `PINK` / `BLUE` / `RED` / `GREEN` / `YELLOW` / `PURPLE` / `WHITE` (default `PURPLE`) |
| `style` | `SOLID` / `SEGMENTED_6` / `SEGMENTED_10` / `SEGMENTED_12` / `SEGMENTED_20` (default `SOLID`) |
| `flag` | `DARKEN_SKY` / `PLAY_BOSS_MUSIC` / `CREATE_FOG` |

### ItemFlag (`ItemStack.meta.itemFlags`)

`HIDE_ENCHANTS` / `HIDE_ATTRIBUTES` / `HIDE_UNBREAKABLE` / `HIDE_DESTROYS` / `HIDE_PLACED_ON` / `HIDE_ADDITIONAL_TOOLTIP` / `HIDE_DYE` / `HIDE_ARMOR_TRIM` / `HIDE_STORED_ENCHANTS` / `HIDE_ITEM_SPECIFICS`

### Damage Type (`entityDamage.cause`)

- R1 damage type key (e.g., `minecraft:fall`, `minecraft:player_attack`); use `minecraft:generic` when indeterminate.
- Legacy R5 uppercase enum names (e.g., `FALL`) are **compatibility input only**; the specification no longer maintains their full list.

### Teleport Cause / Heal Reason (`playerTeleport.cause` / `entityRegainHealth.reason`)

- R5 uppercase normalized enums:
  - `playerTeleport.cause`: `PLUGIN` / `COMMAND` / `NETHER_PORTAL` / `END_PORTAL` / `ENDER_PEARL` / `CHORUS_FRUIT` / `UNKNOWN`
  - `entityRegainHealth.reason`: `MAGIC` / `REGEN` / `SATIATED` / `EATING` / `ENDER_PEARL` / `WITHER`
- Platforms may return additional approximation values (e.g., `CUSTOM`); plugins should tolerate unknown values.

---

## V. Extension Value Domains (Extension)

Extension domains are optional per platform; plugins must feature-detect before use.

### World Type (`world.getWorldType`)

`NORMAL` / `FLAT` / `LARGE_BIOMES` / `AMPLIFIED` (`null` when unsupported by the platform)

### Resource Pack Status (`playerResourcePackStatus.status`)

`SUCCESSFULLY_LOADED` / `DECLINED` / `FAILED_DOWNLOAD` / `ACCEPTED` / `DOWNLOADED` / `INVALID_URL` / `FAILED_RELOAD` / `DISCARDED`

### Click Action (`inventoryClick.action`)

`LEFT` / `SHIFT_LEFT` / `RIGHT` / `SHIFT_RIGHT` / `WINDOW_BORDER_LEFT` / `WINDOW_BORDER_RIGHT` / `MIDDLE` / `NUMBER_KEY` / `DOUBLE_CLICK` / `DROP` / `CONTROL_DROP` / `CREATIVE` / `SWAP_OFFHAND` / `UNKNOWN`

---

## VI. Version-Varying Domains (Rules + References)

The following domains change with the Minecraft version. This specification does not enumerate their concrete values; runtimes must implement the format rules and provide the correct dynamic values for the current version.

### Block / Item / Material (Core)

R1 Key, lowercase (e.g., `minecraft:stone`, `minecraft:diamond_pickaxe`); block states are key-value objects (`state`, values preserve type; see below). Dynamic enums: `server.getBlocks` / `server.getItems` / `server.getMaterials` (Standard-tier APIs). [Minecraft Wiki – Blocks](https://minecraft.wiki/w/Java_Edition_data_values#Blocks) · [Items](https://minecraft.wiki/w/Java_Edition_data_values#Items)

### Block State (Core)

**Implementations should keep common key names and their value semantics stable** (e.g., `axis` / `facing` / `waterlogged` / `level`). **The complete key set changes with versions and is not enumerated here**; it follows the runtime's current block-state definitions and [Minecraft Wiki – Block states](https://minecraft.wiki/w/Block_states). Runtimes can expose the actual keys via `world.getBlock`'s `state`.

**Common key value rules** (key names and value semantics below are guaranteed stable):

| Key | Type | Allowed Values |
| --- | --- | --- |
| `waterlogged` / `lit` / `powered` / `open` / `snowy` / `hanging` / `enabled` / `attached` / `natural` | Boolean | `true` / `false` |
| `axis` | Enum | `x` / `y` / `z` (logs/hay blocks/chorus plants, etc.) |
| `facing` | Enum | `north` / `south` / `east` / `west` / `up` / `down`; some blocks only four directions: `north` / `south` / `east` / `west` (e.g., levers, buttons, pistons) |
| `half` | Enum | `top` / `bottom` (doors, slabs, double-height plants; doors also have `upper`/`lower`) |
| `face` | Enum | `floor` / `wall` / `ceiling` (buttons, levers) |
| `type` | Enum | Varies by block: double slabs `top` / `bottom` / `double`, tall plants `upper` / `lower`, note block `note`, cactus `top` / `middle` / `bottom` |
| `level` | Integer | Upper limit varies by block: water `0`–`15`, cauldron `0`–`3`; snow layers see `layers` (`1`–`8`) |
| `age` | Integer | Starting at `0`, upper limit varies by crop (e.g., wheat `0`–`7`) |
| `rotation` | Integer | `0`–`15` (skulls, item displays) |
| `north` / `south` / `east` / `west` / `up` / `down` | Boolean or Enum | Connection: mostly boolean `true` / `false`; walls are `none` / `low` / `tall`; glass panes/iron bars are boolean |

> Other keys (e.g., `vault_state`, `trial_spawner_state`, and other special block-specific keys) vary by version/block; follow the runtime and the Minecraft Wiki.

### Entity Type (Core)

R1 Key (e.g., `minecraft:zombie`); [Minecraft Wiki – Entities](https://minecraft.wiki/w/Java_Edition_data_values#Entities) · [Mob List](https://minecraft.wiki/w/Mob)

### Biome (Core)

R1 Key (e.g., `minecraft:plains`). [Minecraft Wiki – Biome](https://minecraft.wiki/w/Biome)

### Damage Type (Core: `playerDeath.deathType`; Standard: `entityDamage.cause`)

R1 Key (e.g., `minecraft:fall`, `minecraft:mob_attack`); use `minecraft:generic` when indeterminate. [Minecraft Wiki – Damage type](https://minecraft.wiki/w/Damage_type)

### Sound (Standard)

R1 Key (e.g., `minecraft:block.note_block.pling`, `minecraft:entity.creeper.primed`). **Not** a Paper `Sound` enum name; runtimes may accept legacy enum names or the namespace-omitted form as compatibility input. [Minecraft Wiki – Sounds.json](https://minecraft.wiki/w/Sounds.json)

### Particle (Standard)

R1 Key (e.g., `minecraft:flame`). [Minecraft Wiki – Particle](https://minecraft.wiki/w/Particle)

### Enchantment (Standard)

R1 Key (e.g., `minecraft:fortune`). [Minecraft Wiki – Enchanting](https://minecraft.wiki/w/Enchanting)

### Potion Effect (Standard)

R1 Key (e.g., `minecraft:speed`); [Minecraft Wiki – Status effect](https://minecraft.wiki/w/Status_effect)

### Attribute (Standard)

R1 Key (e.g., `minecraft:attack_damage`); [Minecraft Wiki – Attribute](https://minecraft.wiki/w/Attribute)

### Advancement Key (Standard)

R1 Key (e.g., `minecraft:story/root`). Dynamic source: the datapack advancement definitions of the runtime's version.

### Recipe Key (Standard)

R1 Key (e.g., `minecraft:iron_sword`). Dynamic source: the recipe registry of the runtime's version.

### Game Rules (Standard)

R3 vanilla naming, version-dependent; inputs accept historical aliases, outputs use the current version's canonical name. Dynamic enum: `world.getGameRules`.

### Translation Keys (Core)

R4 vanilla translation keys, lowercase dot-separated (e.g., `death.attack.lava`, `item.minecraft.diamond`); the vanilla lang files are authoritative; custom keys require resource packs. [Minecraft Wiki – Language](https://minecraft.wiki/w/Language)

---

## VII. Changes from the Previous Value Appendix (Migration)

1. **Game rules (R3) are no longer fixed camelCase**: they are a version-dependent Standard domain; 26.x renames some rules (e.g., `doDaylightCycle` → `advanceTime`) and inputs must accept historical aliases.
2. **Sound** is an explicit R1 registry key (`minecraft:block.note_block.pling`); Paper `Sound` enum names are no longer specification values.
3. **`entityDamage.cause`** is now an R1 damage type key; `playerTeleport.cause` / `entityRegainHealth.reason` stay R5 normalized enums (platforms may return approximation values such as `CUSTOM`); legacy R5 damage enum lists are no longer maintained (compatibility input only).
4. **`inventoryType` (normalized container enum), Environment, Gamemode, Difficulty, and color names** are explicitly **Core** fixed enums; scoreboard/BossBar/ItemFlag/interaction actions are **Standard**; `world.getWorldType`, `playerResourcePackStatus.status`, and `ClickType` are **Extension**.
5. **The exhaustive block-state key list** is no longer hard-coded (it is an endless version-dependent list); the spec keeps "common key rules + the running version / game wiki".
6. Indeterminate damage type changed from `UNKNOWN` to `minecraft:generic` (keeps R1 format).
