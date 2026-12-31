# Entity Events

<!-- spec-tiers:start -->
> **Tiers**: Core — `entityDamage`, `entityDeath`, `entityRegainHealth`, `entityTarget`; Standard — `entitySpawn`, `entityExplode`, `projectileHit`; Extension — `projectileLaunch`
<!-- spec-tiers:end -->

> **Field tiers**: fields marked "standard field" are not part of the event's Core contract (Core runtimes may treat them as read-only, return an empty string, or provide an approximation); unmarked fields belong to the event's tier contract.

## `entityDamage`

| Field        | Type          | Description |
|--------------|---------------|-------------|
| `entity`     | string (UUID) | The damaged entity |
| `damage`     | number        | The damage amount (**writable**: `mods.damage` overrides the damage amount; Bukkit-style raw damage) |
| `cause`      | string        | The damage type (**standard field**; R1 key such as `minecraft:player_attack`, `minecraft:fall`; `minecraft:generic` when indeterminate) |
| `entityType` | string        | The entity type (Minecraft registry key, e.g. `minecraft:zombie`) |

> **Core contract**: `entity`, `damage` (writable) and cancellation (`cancelled`; a cancelled hit deals no damage); `cause` is a standard field.

## `entityDeath`

| Field        | Type          | Description |
|--------------|---------------|-------------|
| `entity`     | string (UUID) | The entity that died |
| `entityType` | string        | The entity type (Minecraft registry key, e.g. `minecraft:zombie`) |
| `entityName` | string        | The entity name |

## `entitySpawn`

| Field        | Type          | Description |
|--------------|---------------|-------------|
| `entity`     | string (UUID) | The spawned entity |
| `entityType` | string        | The entity type (Minecraft registry key, e.g. `minecraft:zombie`) |
| `x`          | number        | X coordinate |
| `y`          | number        | Y coordinate |
| `z`          | number        | Z coordinate |
| `world`      | string        | World name |

## `entityExplode`

| Field        | Type          | Description |
|--------------|---------------|-------------|
| `entity`     | string (UUID) | The exploding entity |
| `entityType` | string        | The entity type (Minecraft registry key, e.g. `minecraft:zombie`) |
| `x`          | number        | X coordinate |
| `y`          | number        | Y coordinate |
| `z`          | number        | Z coordinate |
| `blockCount` | number        | The estimated number of blocks to be destroyed |

## `entityRegainHealth`

| Field    | Type          | Description |
|----------|---------------|-------------|
| `entity` | string (UUID) | The entity that regained health |
| `amount` | number        | The amount of health regained (**writable**: `mods.amount` overrides the regained amount) |
| `reason` | string        | The reason for regaining health (**standard field**; normalized enum such as `SATIATED`, `REGEN`, `EATING`; platforms may return approximation values such as `CUSTOM`) |

## `entityTarget`

| Field    | Type          | Description |
|----------|---------------|-------------|
| `entity` | string (UUID) | The entity that changed target |
| `target` | string \| null | The target entity UUID (**writable**: `mods.target` is the target UUID or `null` (clears the target); `null` means cancel the target) |

---

## Projectile Events

### `projectileLaunch`

| Field          | Type          | Description |
|----------------|---------------|-------------|
| `entity`       | string (UUID) | The projectile entity |
| `projectileType` | string      | The projectile type (Minecraft registry key, e.g. `minecraft:arrow`, `minecraft:snowball`) |
| `shooter`      | string \| undefined | The shooter's UUID (only present when launched by a living entity) |

### `projectileHit`

| Field          | Type          | Description |
|----------------|---------------|-------------|
| `entity`       | string (UUID) | The projectile entity |
| `projectileType` | string      | The projectile type (Minecraft registry key) |
| `hitEntity`    | string \| null | The UUID of the hit entity |
| `hitBlock`     | object \| null | `{ "x": <int>, "y": <int>, "z": <int>, "type": "<key>" }` |
