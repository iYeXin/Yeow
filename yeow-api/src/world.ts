import { post } from './task.js';
import type { TaskOptions } from './task.js';
import { Location, LocationData } from './location.js';
import { Block } from './block.js';
import type { BlockState } from './block.js';
import type { ItemStack } from './item.js';
import { Chunk, ChunkData } from './chunk.js';
import { WorldSnapshot } from './snap.js';
import type { WorldSnapshotData } from './snap.js';

interface WorldData {
  name: string;
}

/** 世界边界快照。 */
export interface WorldBorderInfo {
  centerX: number;
  centerZ: number;
  size: number;
  damageAmount: number;
  damageBuffer: number;
  warningDistance: number;
  warningTime: number;
}

export class World {
  static get(name: string, options?: TaskOptions): Promise<World | null> {
    return post<WorldData>('world.get', { name }, options).then((d) => (d ? new World(d.name) : null));
  }
  static getAll(options?: TaskOptions): Promise<World[]> {
    return post<WorldData[]>('world.getAll', {}, options).then((list) => list.map((r) => new World(r.name)));
  }

  constructor(public readonly name: string) {}

  /**
   * **只读快照**：一次往返取回该世界的常用状态（时间/天气/难度/出生点/种子/环境/游戏规则/边界）。
   * 不含玩家/实体列表（随平台与运行时变化，代价也不恒定）。
   */
  snap(options?: TaskOptions): Promise<WorldSnapshot> {
    return post<WorldSnapshotData>('world.snap', { world: this.name }, options)
      .then((d) => new WorldSnapshot(d));
  }

  // ── 时间 / 天气 / 难度 / 出生点（异步；与 world.* 状态任务一一对应）──

  /** 世界当日时间（tick，0-23999）。 */
  getTime(options?: TaskOptions): Promise<number> { return post<number>('world.getTime', { world: this.name }, options); }
  /** 设置当日时间（tick）。 */
  setTime(value: number, options?: TaskOptions): Promise<void> { return post('world.setTime', { world: this.name, value }, options); }

  /** 是否下雨。 */
  getStorm(options?: TaskOptions): Promise<boolean> { return post<boolean>('world.getStorm', { world: this.name }, options); }
  setStorm(value: boolean, options?: TaskOptions): Promise<void> { return post('world.setStorm', { world: this.name, value }, options); }

  /** 是否雷暴。 */
  getThundering(options?: TaskOptions): Promise<boolean> { return post<boolean>('world.getThundering', { world: this.name }, options); }
  setThundering(value: boolean, options?: TaskOptions): Promise<void> { return post('world.setThundering', { world: this.name, value }, options); }

  /** 难度：`peaceful` / `easy` / `normal` / `hard`。 */
  getDifficulty(options?: TaskOptions): Promise<string> { return post<string>('world.getDifficulty', { world: this.name }, options); }
  setDifficulty(value: string, options?: TaskOptions): Promise<void> { return post('world.setDifficulty', { world: this.name, value }, options); }

  /** 出生点。 */
  getSpawnLocation(options?: TaskOptions): Promise<Location> {
    return post<LocationData>('world.getSpawnLocation', { world: this.name }, options).then((d) => Location.from(d));
  }
  /** 设置出生点（传 `Location` 或 `{x,y,z}`；整数方块坐标）。 */
  setSpawnLocation(location: Location | { x: number; y: number; z: number }, options?: TaskOptions): Promise<void> {
    return post('world.setSpawnLocation', {
      world: this.name,
      x: Math.trunc(location.x),
      y: Math.trunc(location.y),
      z: Math.trunc(location.z),
    }, options);
  }


  getHighestBlockY(x: number, z: number, options?: TaskOptions): Promise<number> {
    return post<number>('world.getHighestBlockY', { world: this.name, x, z }, options);
  }

  // ── 世界信息（2026-08-13） ──

  /** 世界种子。 */
  getSeed(options?: TaskOptions): Promise<number> { return post<number>('world.getSeed', { world: this.name }, options); }

  /** 环境：NORMAL / NETHER / THE_END。 */
  getEnvironment(options?: TaskOptions): Promise<string> { return post<string>('world.getEnvironment', { world: this.name }, options); }

  /** 世界类型（可能返回 null——平台不支持时）。 */
  getWorldType(options?: TaskOptions): Promise<string | null> { return post<string | null>('world.getWorldType', { world: this.name }, options); }

  /** 全部游戏规则名。 */
  getGameRules(options?: TaskOptions): Promise<string[]> { return post<string[]>('world.getGameRules', { world: this.name }, options); }

  // ── WorldBorder（2026-08-13） ──

  /** 世界边界快照。 */
  getBorder(options?: TaskOptions): Promise<WorldBorderInfo> {
    return post<WorldBorderInfo>('world.getBorder', { world: this.name }, options);
  }
  /** 边界中心。 */
  setBorderCenter(x: number, z: number, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('world.setBorderCenter', { world: this.name, x, z }, options);
  }
  /** 边界半径（方块）。 */
  setBorderSize(size: number, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('world.setBorderSize', { world: this.name, size }, options);
  }
  /** 边界伤害（amount 每秒伤害；buffer 无伤缓冲距离）。 */
  setBorderDamage(amount?: number, buffer?: number, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('world.setBorderDamage', { world: this.name, amount, buffer }, options);
  }
  /** 边界警告（distance 方块距离；time 秒）。 */
  setBorderWarning(distance?: number, time?: number, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('world.setBorderWarning', { world: this.name, distance, time }, options);
  }
  /** 边界平滑移动（from → to，seconds 秒）。 */
  setBorderMoving(from: number, to: number, seconds: number, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('world.setBorderMoving', { world: this.name, from, to, seconds }, options);
  }
  getChunkAt(x: number, z: number, options?: TaskOptions): Promise<Chunk> {
    return post<ChunkData>('world.getChunkAt', { world: this.name, x, z }, options).then((d) => Chunk.from(d));
  }
  isChunkLoaded(x: number, z: number, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('world.isChunkLoaded', { world: this.name, x, z }, options);
  }
  isChunkGenerated(x: number, z: number, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('world.isChunkGenerated', { world: this.name, x, z }, options);
  }
  loadChunk(x: number, z: number, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('world.loadChunk', { world: this.name, x, z }, options);
  }
  unloadChunk(x: number, z: number, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('world.unloadChunk', { world: this.name, x, z }, options);
  }
  getBlockLightLevel(x: number, y: number, z: number, options?: TaskOptions): Promise<number> {
    return post<number>('world.getBlockLightLevel', { world: this.name, x, y, z }, options);
  }
  getSkyLightLevel(x: number, y: number, z: number, options?: TaskOptions): Promise<number> {
    return post<number>('world.getSkyLightLevel', { world: this.name, x, y, z }, options);
  }
  getGameRule(rule: string, options?: TaskOptions): Promise<string | null> {
    return post<string | null>('world.getGameRule', { world: this.name, rule }, options);
  }
  setGameRule(rule: string, value: string, options?: TaskOptions): Promise<boolean> {
    return post('world.setGameRule', { world: this.name, rule, value }, options);
  }
  getBiome(x: number, y: number, z: number, options?: TaskOptions): Promise<string> {
    return post<string>('world.getBiome', { world: this.name, x, y, z }, options);
  }
  getBlock(x: number, y: number, z: number, options?: TaskOptions): Promise<Block | null> {
    return post<{ world: string; x: number; y: number; z: number; type: string; state: BlockState }>('world.getBlock', { world: this.name, x, y, z }, options)
      .then((r) => (r ? new Block(r.type, r.state, new Location(r.x, r.y, r.z, 0, 0, r.world)) : null));
  }
  setBlock(x: number, y: number, z: number, block: Block | string, options?: TaskOptions): Promise<void> {
    const p: Record<string, unknown> = { world: this.name, x, y, z };
    if (typeof block === 'string') {
      p.blockType = block;
    } else {
      p.blockType = block.type;
      if (block.state && Object.keys(block.state).length > 0) p.state = block.state;
    }
    return post('world.setBlock', p, options);
  }
  getEntities(options?: TaskOptions): Promise<string[]> {
    return post<string[]>('world.getEntities', { world: this.name }, options);
  }
  getPlayers(options?: TaskOptions): Promise<string[]> {
    return post<string[]>('world.getPlayers', { world: this.name }, options);
  }
  getNearbyEntities(x: number, y: number, z: number, radius: number, options?: TaskOptions): Promise<string[]> {
    return post<string[]>('world.getNearbyEntities', { world: this.name, x, y, z, radius }, options);
  }
  /** 在指定位置掉落物品（`item` 为 ItemStack 数据快照或材质名字符串；字符串时可用 `amount` 指定数量——旧式参数兼容）。 */
  dropItem(x: number, y: number, z: number, item: ItemStack | string, amount?: number, options?: TaskOptions): Promise<void> {
    const it: Record<string, unknown> = typeof item === 'string' ? { type: item } : { ...item };
    if (typeof item === 'string' && amount !== undefined) it.amount = amount;
    return post('world.dropItem', { world: this.name, x, y, z, item: it }, options);
  }
  strikeLightning(x: number, y: number, z: number, options?: TaskOptions): Promise<void> {
    return post('world.strikeLightning', { world: this.name, x, y, z }, options);
  }
  strikeLightningEffect(x: number, y: number, z: number, options?: TaskOptions): Promise<void> {
    return post('world.strikeLightningEffect', { world: this.name, x, y, z }, options);
  }
  createExplosion(x: number, y: number, z: number, power?: number, fire?: boolean, breaks?: boolean, options?: TaskOptions): Promise<void> {
    return post('world.createExplosion', { world: this.name, x, y, z, power, setFire: fire, breakBlocks: breaks }, options);
  }
  spawnEntity(type: string, x: number, y: number, z: number, options?: TaskOptions): Promise<string | null> {
    return post<string | null>('world.spawnEntity', { world: this.name, type, x, y, z }, options);
  }
  playSound(sound: string, x: number, y: number, z: number, volume?: number, pitch?: number, options?: TaskOptions): Promise<void> {
    return post('world.playSound', { world: this.name, sound, x, y, z, volume, pitch }, options);
  }
}
