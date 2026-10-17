// ── 只读快照（snap）────────────────────────────────────────────────
//
// 动机：删掉同步属性访问器之后，逐个读取（health / location / gamemode …）是 N 次 await =
// N 次跨线程往返。快照把常用状态**一次取回**，之后全部是本地字段读取——零往返、可直接序列化。
//
// 语义：
// - 快照是**某一时刻的副本**：之后的变化不会反映在对象上；写操作仍走对应 setter。
// - 字段与既有 getter 同形（`player.getHealth()` ⇄ `snap.health`），便于替换。
// - 对象**冻结**（`Object.freeze`）：只读是运行时保证，不只是类型标注。
//
// 与 chunk 的 `ChunkSnapshot` 命名一致：Snap = 一次取回、本地读取。

import { Location } from './location.js';
import type { LocationData } from './location.js';
import type { ItemStack } from './item.js';
// 包围盒/边界复用既有公开类型（避免在 barrel 导出里撞名）
import type { BoundingBox } from './entity.js';
import type { WorldBorderInfo } from './world.js';

/** 位置数据（协议形状）→ **冻结的** Location；缺字段容错为 0（对第三方运行时也安全）。 */
function loc(raw: LocationData | null | undefined): Location {
  if (!raw) return Object.freeze(new Location(0, 0, 0));
  return Object.freeze(
    new Location(raw.x ?? 0, raw.y ?? 0, raw.z ?? 0, raw.yaw ?? 0, raw.pitch ?? 0, raw.world),
  );
}

function dist(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// ══════════════════════════════════════════════════════════════════
// EntitySnapshot
// ══════════════════════════════════════════════════════════════════

/** `entity.snap` 的线缆形状；`health/maxHealth/isDead` 仅生物实体存在。 */
export interface EntitySnapshotData {
  uuid: string;
  type: string;
  name: string;
  customName: string;
  world: string;
  location: LocationData;
  isGlowing: boolean;
  isInvulnerable: boolean;
  isSilent: boolean;
  hasGravity: boolean;
  passengers: string[];
  vehicle: string | null;
  boundingBox: BoundingBox;
  velocity: { x: number; y: number; z: number };
  fireTicks: number;
  ticksLived: number;
  isOnGround: boolean;
  health?: number;
  maxHealth?: number;
  isDead?: boolean;
}

/** 实体只读快照；生物实体额外带 `health/maxHealth/isDead`。 */
export class EntitySnapshot {
  readonly uuid: string;
  readonly type: string;
  readonly name: string;
  readonly customName: string;
  readonly world: string;
  readonly location: Location;
  readonly isGlowing: boolean;
  readonly isInvulnerable: boolean;
  readonly isSilent: boolean;
  readonly hasGravity: boolean;
  readonly passengers: readonly string[];
  readonly vehicle: string | null;
  readonly boundingBox: BoundingBox;
  readonly velocity: { readonly x: number; readonly y: number; readonly z: number };
  readonly fireTicks: number;
  readonly ticksLived: number;
  readonly isOnGround: boolean;
  readonly health?: number;
  readonly maxHealth?: number;
  readonly isDead?: boolean;

  constructor(d: EntitySnapshotData) {
    this.uuid = d.uuid;
    this.type = d.type;
    this.name = d.name;
    this.customName = d.customName ?? '';
    this.world = d.world;
    this.location = loc(d.location);
    this.isGlowing = d.isGlowing;
    this.isInvulnerable = d.isInvulnerable;
    this.isSilent = d.isSilent;
    this.hasGravity = d.hasGravity;
    this.passengers = Object.freeze((d.passengers ?? []).slice());
    this.vehicle = d.vehicle ?? null;
    this.boundingBox = Object.freeze({ ...d.boundingBox });
    this.velocity = Object.freeze({ x: d.velocity?.x ?? 0, y: d.velocity?.y ?? 0, z: d.velocity?.z ?? 0 });
    this.fireTicks = d.fireTicks;
    this.ticksLived = d.ticksLived;
    this.isOnGround = d.isOnGround;
    this.health = d.health;
    this.maxHealth = d.maxHealth;
    this.isDead = d.isDead;
    // 子类（PlayerSnapshot）还要补字段：只有**基类自身被实例化**时才在此冻结。
    // 否则子类构造会在 "Cannot add property" 上失败。
    if (new.target === EntitySnapshot) Object.freeze(this);
  }

  /** 是否生物实体（快照带生命值）。 */
  isLiving(): boolean {
    return this.health !== undefined;
  }

  /** 与某点的直线距离（本地计算）。 */
  distanceTo(target: { x: number; y: number; z: number }): number {
    return dist(this.location, target);
  }

  /** 是否在半径内（含边界；本地计算）。 */
  isWithin(target: { x: number; y: number; z: number }, radius: number): boolean {
    return this.distanceTo(target) <= radius;
  }

  toObject(): EntitySnapshotData {
    const o: EntitySnapshotData = {
      uuid: this.uuid, type: this.type, name: this.name, customName: this.customName,
      world: this.world, location: this.location.toObject(),
      isGlowing: this.isGlowing, isInvulnerable: this.isInvulnerable, isSilent: this.isSilent,
      hasGravity: this.hasGravity, passengers: [...this.passengers], vehicle: this.vehicle,
      boundingBox: { ...this.boundingBox }, velocity: { ...this.velocity },
      fireTicks: this.fireTicks, ticksLived: this.ticksLived, isOnGround: this.isOnGround,
    };
    if (this.health !== undefined) {
      o.health = this.health;
      o.maxHealth = this.maxHealth;
      o.isDead = this.isDead;
    }
    return o;
  }

  toJSON(): EntitySnapshotData {
    return this.toObject();
  }
}

// ══════════════════════════════════════════════════════════════════
// PlayerSnapshot
// ══════════════════════════════════════════════════════════════════

/**
 * `player.snap` 的线缆形状：**实体字段的超集**（`EntitySnapshotData` + 玩家专有字段）。
 * 玩家本身就是实体，因此 `player.snap` 同时满足 `EntitySnapshot` 的结构。
 */
export interface PlayerSnapshotData extends EntitySnapshotData {
  online: boolean;
  ping: number;
  gamemode: string;
  food: number;
  saturation: number;
  exp: number;
  level: number;
  totalExperience: number;
  isOp: boolean;
  allowFlight: boolean;
  isFlying: boolean;
  isSneaking: boolean;
  isSprinting: boolean;
  walkSpeed: number;
  flySpeed: number;
  displayName: string;
  bedLocation: LocationData | null;
  mainHand: ItemStack | null;
  offHand: ItemStack | null;
}

/**
 * 玩家只读快照：**实体快照 + 玩家字段**（因此可以当 `EntitySnapshot` 用）。
 * `await player.snap()` 一次取回全部字段，之后是纯本地读取。
 *
 * ```ts
 * const s = await player.snap();
 * log.info(`${s.name} hp=${s.health}/${s.maxHealth} at ${s.location.world} ${s.location.x},${s.location.y},${s.location.z}`);
 * ```
 */
export class PlayerSnapshot extends EntitySnapshot {
  readonly online: boolean;
  readonly ping: number;
  readonly gamemode: string;
  readonly food: number;
  readonly saturation: number;
  readonly exp: number;
  readonly level: number;
  readonly totalExperience: number;
  readonly isOp: boolean;
  readonly allowFlight: boolean;
  readonly isFlying: boolean;
  readonly isSneaking: boolean;
  readonly isSprinting: boolean;
  readonly walkSpeed: number;
  readonly flySpeed: number;
  readonly displayName: string;
  readonly bedLocation: Location | null;
  readonly mainHand: ItemStack | null;
  readonly offHand: ItemStack | null;

  constructor(d: PlayerSnapshotData) {
    super(d); // 基类在 new.target !== EntitySnapshot 时**不**冻结，留到本类补完字段
    this.online = d.online ?? true;
    this.ping = d.ping ?? 0;
    this.gamemode = d.gamemode;
    this.food = d.food;
    this.saturation = d.saturation;
    this.exp = d.exp;
    this.level = d.level;
    this.totalExperience = d.totalExperience;
    this.isOp = d.isOp;
    this.allowFlight = d.allowFlight;
    this.isFlying = d.isFlying;
    this.isSneaking = d.isSneaking;
    this.isSprinting = d.isSprinting;
    this.walkSpeed = d.walkSpeed;
    this.flySpeed = d.flySpeed;
    this.displayName = d.displayName;
    this.bedLocation = d.bedLocation ? loc(d.bedLocation) : null;
    this.mainHand = d.mainHand ?? null;
    this.offHand = d.offHand ?? null;
    Object.freeze(this);
  }

  /** 是否存活（`health > 0`；玩家必有生命值，缺失按 0 处理）。 */
  isAlive(): boolean {
    return (this.health ?? 0) > 0;
  }

  toObject(): PlayerSnapshotData {
    return {
      ...super.toObject(),
      online: this.online, ping: this.ping, gamemode: this.gamemode,
      food: this.food, saturation: this.saturation, exp: this.exp, level: this.level,
      totalExperience: this.totalExperience, isOp: this.isOp, allowFlight: this.allowFlight,
      isFlying: this.isFlying, isSneaking: this.isSneaking, isSprinting: this.isSprinting,
      walkSpeed: this.walkSpeed, flySpeed: this.flySpeed, displayName: this.displayName,
      bedLocation: this.bedLocation ? this.bedLocation.toObject() : null,
      mainHand: this.mainHand, offHand: this.offHand,
    };
  }

  /** `JSON.stringify(snap)` 直接可用。 */
  toJSON(): PlayerSnapshotData {
    return this.toObject();
  }
}

// ══════════════════════════════════════════════════════════════════
// WorldSnapshot
// ══════════════════════════════════════════════════════════════════

/** `world.snap` 的线缆形状；`gameRules` 为 驼峰名 → 字符串值。 */
export interface WorldSnapshotData {
  name: string;
  time: number;
  fullTime: number;
  storm: boolean;
  thundering: boolean;
  difficulty: string;
  spawnLocation: LocationData;
  seed: number;
  environment: string;
  worldType: string | null;
  gameRules: Record<string, string>;
  border: WorldBorderInfo;
}

/** 世界只读快照（不含玩家/实体列表：那会随平台与运行时变化，代价也不恒定）。 */
export class WorldSnapshot {
  readonly name: string;
  readonly time: number;
  readonly fullTime: number;
  readonly storm: boolean;
  readonly thundering: boolean;
  readonly difficulty: string;
  readonly spawnLocation: Location;
  readonly seed: number;
  readonly environment: string;
  readonly worldType: string | null;
  readonly gameRules: Readonly<Record<string, string>>;
  readonly border: WorldBorderInfo;

  constructor(d: WorldSnapshotData) {
    this.name = d.name;
    this.time = d.time;
    this.fullTime = d.fullTime;
    this.storm = d.storm;
    this.thundering = d.thundering;
    this.difficulty = d.difficulty;
    this.spawnLocation = loc(d.spawnLocation);
    this.seed = d.seed;
    this.environment = d.environment;
    this.worldType = d.worldType ?? null;
    this.gameRules = Object.freeze({ ...(d.gameRules ?? {}) });
    this.border = Object.freeze({ ...d.border });
    Object.freeze(this);
  }

  /**
   * 取某条游戏规则的值（本地查表）。规则名宽松：`keepInventory` / `KEEP_INVENTORY` / 任意大小写均可。
   * 未知规则返回 `null`。值恒为字符串（与 `world.getGameRule` 同域），布尔/数字由调用方自行解释。
   */
  gameRule(name: string): string | null {
    const norm = (s: string) => s.replace(/_/g, '').toLowerCase();
    const want = norm(name);
    for (const k of Object.keys(this.gameRules)) {
      if (norm(k) === want) return this.gameRules[k];
    }
    return null;
  }

  /** 是否为下雨/雷暴（任一天气状态开启）。 */
  isRaining(): boolean {
    return this.storm || this.thundering;
  }

  toObject(): WorldSnapshotData {
    return {
      name: this.name, time: this.time, fullTime: this.fullTime,
      storm: this.storm, thundering: this.thundering, difficulty: this.difficulty,
      spawnLocation: this.spawnLocation.toObject(), seed: this.seed,
      environment: this.environment, worldType: this.worldType,
      gameRules: { ...this.gameRules }, border: { ...this.border },
    };
  }

  toJSON(): WorldSnapshotData {
    return this.toObject();
  }
}
