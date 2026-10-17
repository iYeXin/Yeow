# World API

> ⚠️ **不要使用 `*Sync` 方法**：同步调用会阻塞插件唯一的 JS 线程，而它**自己触发的事件**必须由这条线程处理 ⇒ 自锁到 5s 超时（Paper/Folia 皆然，与调用位置无关）。见 [事件重入死锁](../advanced/events.md#事件重入死锁)。

```js
import { World } from 'yeow-api';
```

## 静态方法

默认为异步（`Promise`），同步版本加 `Sync` 后缀。

| 方法 | 返回 | 说明 |
|------|------|------|
| `World.get(name)` | `Promise<World \| null>` | 按名字获取世界 |
| `World.getSync(name)` | `World \| null` | 同步版 |
| `World.getAll()` | `Promise<World[]>` | 所有已加载世界 |
| `World.getAllSync()` | `World[]` | 同步版 |

## 属性

| 属性 | 类型 | 读写 | 说明 |
|------|------|:----:|------|
| `name` | `string` | 只读 | 世界名 |
| `time` | `number` | 读写 | 游戏时间 0-24000 tick |
| `storm` | `boolean` | 读写 | 下雨 |
| `thundering` | `boolean` | 读写 | 打雷 |
| `difficulty` | `string` | 读写 | PEACEFUL / EASY / NORMAL / HARD |
| `spawnLocation` | `Location \| null` | 读写 | 世界出生点 |

> 难度取值（`difficulty`）见 [值域附录 · 直接维护的枚举清单](../specifications/values.md#二直接维护的枚举清单)；游戏规则键见 [值域附录 · 版本变迁域](../specifications/values.md#四版本变迁域规则--引用)。

## 方法

默认为异步（`Promise`），同步版本加 `Sync` 后缀。

### 游戏规则

```js
world.getGameRule(rule)             // Promise<string | null>
world.getGameRuleSync(rule)         // string | null
world.setGameRule(rule, value)      // Promise
world.setGameRuleSync(rule, value)
```
规则名为 **R3 驼峰格式**（值域附录，如 `keepInventory`、`doDaylightCycle`），大小写不敏感（入参宽松；出参严格驼峰）。

### 世界信息与 WorldBorder

```js
// 世界信息
world.seed                        // number — 世界种子
world.environment                 // string — NORMAL / NETHER / THE_END
world.worldType                   // string | null
world.gameRules                   // string[] — 全部游戏规则名
await world.getSeed(); await world.getEnvironment(); ...

// WorldBorder（服务端世界边界）
const border = await world.getBorder();  // { centerX, centerZ, size, damageAmount, damageBuffer, warningDistance, warningTime }
await world.setBorderCenter(x, z);
await world.setBorderSize(size);
await world.setBorderDamage(amount?, buffer?);
await world.setBorderWarning(distance?, time?);
await world.setBorderMoving(from, to, seconds);   // 平滑移动
```

玩家侧客户端边界 `player.setBorder` 已移除——仅保留服务端世界边界（`world.setBorder*`，对全体玩家生效）。

### 方块

```js
world.getBlock(x, y, z)             // Promise<Block | null>（含类型、状态与 location）
world.getBlockSync(x, y, z)         // Block | null
world.setBlock(x, y, z, blockType)  // Promise（blockType 为字符串，兼容，无状态）
world.setBlock(x, y, z, block)      // Promise（block 为 Block 描述符，可带状态；忽略其 location）
world.setBlockSync(x, y, z, block)
```

`Block` 对象上的方法：

```js
block.isSolid(): Promise<boolean>        // 材料级静态判断（委托 Material）
block.isSolidSync(): boolean
block.isAir(): Promise<boolean>          // 是否为空气
block.isAirSync(): boolean
block.breakNaturally(tool?): Promise<boolean>   // 自然破坏（含掉落物；需要 location）
block.breakNaturallySync(tool?): boolean
```

`Block` 统一表示方块：`type`/`state`/`location` 均为**获取时刻的快照**（需要最新状态请重新 `world.getBlock`）；`getBlock` 返回的 Block 带 `location`（yaw/pitch 恒为 0），`Block.of()` 构造的没有。`isSolid` 等为材料级静态判断，不查询世界。详见 [Block API](block.md)。

`tool` 为可选的 `ItemStack`（**数据快照**，模拟工具属性，不消耗真实物品耐久），用于模拟特定工具的挖掘效果（如 `{ type: 'minecraft:diamond_pickaxe', meta: { enchantments: { fortune: 3 } } }`）。详见 [ItemStack](item.md)。

### 生物群系与光照

```js
world.getBiome(x, y, z)             // Promise<string> 如 "minecraft:plains"
world.getBiomeSync(x, y, z)         // string
world.getHighestBlockY(x, z)        // Promise<number>
world.getHighestBlockYSync(x, z)    // number
world.getBlockLightLevel(x, y, z)   // Promise<number> (0-15)
world.getBlockLightLevelSync(x, y, z)
world.getSkyLightLevel(x, y, z)     // Promise<number> (0-15)
world.getSkyLightLevelSync(x, y, z)
```

### 区块

```js
world.getChunkAt(x, z)              // Promise<Chunk>（取区块，可能触发加载；含 x/z/world）
world.getChunkAtSync(x, z)          // Chunk
world.isChunkLoaded(x, z)           // Promise<boolean>
world.isChunkLoadedSync(x, z)       // boolean
world.isChunkGenerated(x, z)        // Promise<boolean>（区块已生成，未加载/未生成返回 false）
world.isChunkGeneratedSync(x, z)    // boolean
world.loadChunk(x, z)               // Promise<boolean>（强制加载）
world.loadChunkSync(x, z)           // boolean
world.unloadChunk(x, z)             // Promise<boolean>
world.unloadChunkSync(x, z)         // boolean
```

Chunk 对象的方块数据快照（批量读取，进阶场景）见 [Chunk API](chunk.md)。

### 实体查询

```js
world.getEntities()                       // Promise<string[]>
world.getEntitiesSync()                   // string[]
world.getPlayers()                        // Promise<string[]>
world.getPlayersSync()                    // string[]
world.getNearbyEntities(x, y, z, radius)  // Promise<string[]>
world.getNearbyEntitiesSync(x, y, z, radius)
```

### 世界操作

```js
world.dropItem(x, y, z, item, amount?)               // Promise — item 为 ItemStack 或材质名字符串（字符串 + amount 兼容旧式）
world.dropItemSync(x, y, z, item, amount?)
world.strikeLightning(x, y, z)                       // Promise
world.strikeLightningSync(x, y, z)
world.strikeLightningEffect(x, y, z)                 // Promise（仅效果）
world.strikeLightningEffectSync(x, y, z)
world.createExplosion(x, y, z, power?, fire?, breaks?)   // Promise
world.createExplosionSync(x, y, z, power?, fire?, breaks?)
```

### 实体生成

```js
world.spawnEntity(type, x, y, z)       // Promise<string | null> — 返回实体 UUID
world.spawnEntitySync(type, x, y, z)   // string | null
```

`type` 为 **minecraft 注册键**（如 `minecraft:zombie`、`minecraft:creeper`——与 `entity.type` 一致）；兼容旧式 Bukkit 枚举名（如 `ZOMBIE`）。

### 音效与粒子

```js
world.playSound(sound, x, y, z, volume?, pitch?)         // Promise
world.playSoundSync(sound, x, y, z, volume?, pitch?)
```

世界级音效。`sound` 为 Paper 系 Sound 枚举名（如 `block.note_block.pling`）。

粒子效果 API 参见 [Particle 文档](particle.md)。

## 只读快照（`snap()`）

一次往返取回该世界的常用状态，返回冻结的 `WorldSnapshot`。读取多个字段时用它替代
N 次 `await getXxx()`。

```ts
const s = await world.snap();
log.info(`time=${s.time}/${s.fullTime} rain=${s.isRaining()} border=${s.border.size}`);
const keepInv = s.gameRule('keepInventory');
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `name` | `string` | 世界名 |
| `time` / `fullTime` | `number` | 当日时间 / 绝对时间 |
| `storm` / `thundering` | `boolean` | 下雨 / 雷暴 |
| `difficulty` | `string` | `peaceful` \| `easy` \| `normal` \| `hard` |
| `spawnLocation` | `Location` | 出生点（本地构造、冻结） |
| `seed` | `number` | 种子 |
| `environment` | `string` | 维度（`NORMAL` / `NETHER` / `THE_END`） |
| `worldType` | `string \| null` | 世界类型 |
| `gameRules` | `Record<string, string>` | 驼峰规则名 → 字符串值（一次读全） |
| `border` | `WorldBorderInfo` | 边界（与 `getBorder()` 同形） |

辅助方法（本地计算，零往返）：

- `gameRule(name)` —— 取规则值（名称宽松：`keepInventory` / `KEEP_INVENTORY` 均可）；未知返回 `null`
- `isRaining()` —— `storm || thundering`
- `toObject()` / `toJSON()`

> **不含玩家/实体列表**：那会随平台与运行时变化，代价也不恒定（需要遍历区块）。
> 快照是某一时刻的副本。

## 示例

```js
const w = await World.get('world');
if (w) {
    w.time = 6000;                            // 正午（属性同步）
    w.storm = true;
    await w.setBlock(0, 65, 0, 'minecraft:diamond_block');
    w.strikeLightningSync(100, 64, 100);
    await w.createExplosion(10, 64, 10, 5);
}
```
