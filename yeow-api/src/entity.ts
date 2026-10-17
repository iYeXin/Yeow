import { post } from './task.js';
import type { TaskOptions } from './task.js';
import { Location, LocationData } from './location.js';
import type { PotionEffect } from './potion.js';
import { EntitySnapshot } from './snap.js';
import type { EntitySnapshotData } from './snap.js';

export interface BoundingBox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export class Entity {
  static get(uuid: string, options?: TaskOptions): Promise<Entity | null> {
    return post<{ uuid: string }>('entity.get', { uuid }, options).then((d) => (d ? new Entity(d.uuid) : null));
  }

  constructor(public readonly uuid: string) {}

  /**
   * **只读快照**：一次往返取回该实体的常用状态（类型/名称/位置/包围盒/速度/状态位…）。
   * 生物实体额外带 `health/maxHealth/isDead`。之后全部是本地字段读取。
   */
  snap(options?: TaskOptions): Promise<EntitySnapshot> {
    return post<EntitySnapshotData>('entity.snap', { uuid: this.uuid }, options)
      .then((d) => new EntitySnapshot(d));
  }

  getType(options?: TaskOptions): Promise<string> { return post<string>('entity.getType', { uuid: this.uuid }, options); }

  getName(options?: TaskOptions): Promise<string> { return post<string>('entity.getName', { uuid: this.uuid }, options); }

  getCustomName(options?: TaskOptions): Promise<string | null> { return post<string | null>('entity.getCustomName', { uuid: this.uuid }, options); }
  setCustomName(v: string | null, options?: TaskOptions): Promise<void> { return post('entity.setCustomName', { uuid: this.uuid, value: v }, options); }

  setCustomNameVisible(v: boolean, options?: TaskOptions): Promise<void> {
    return post('entity.setCustomNameVisible', { uuid: this.uuid, value: v }, options);
  }

  getWorld(options?: TaskOptions): Promise<string | null> { return post<string | null>('entity.getWorld', { uuid: this.uuid }, options); }

  getLocation(options?: TaskOptions): Promise<Location | null> {
    return post<LocationData>('entity.getLocation', { uuid: this.uuid }, options).then((r) => (r ? Location.from(r) : null));
  }

  isGlowing(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.isGlowing', { uuid: this.uuid }, options); }
  setGlowing(v: boolean, options?: TaskOptions): Promise<void> { return post('entity.setGlowing', { uuid: this.uuid, value: v }, options); }

  isInvulnerable(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.isInvulnerable', { uuid: this.uuid }, options); }
  setInvulnerable(v: boolean, options?: TaskOptions): Promise<void> { return post('entity.setInvulnerable', { uuid: this.uuid, value: v }, options); }

  isSilent(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.isSilent', { uuid: this.uuid }, options); }
  setSilent(v: boolean, options?: TaskOptions): Promise<void> { return post('entity.setSilent', { uuid: this.uuid, value: v }, options); }

  hasGravity(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.hasGravity', { uuid: this.uuid }, options); }
  setGravity(v: boolean, options?: TaskOptions): Promise<void> { return post('entity.setGravity', { uuid: this.uuid, value: v }, options); }

  getPassengers(options?: TaskOptions): Promise<string[]> { return post<string[]>('entity.getPassengers', { uuid: this.uuid }, options); }

  getVehicle(options?: TaskOptions): Promise<string | null> { return post<string | null>('entity.getVehicle', { uuid: this.uuid }, options); }

  getBoundingBox(options?: TaskOptions): Promise<BoundingBox> { return post<BoundingBox>('entity.getBoundingBox', { uuid: this.uuid }, options); }

  remove(options?: TaskOptions): Promise<void> { return post('entity.remove', { uuid: this.uuid }, options); }
  teleport(loc: Location, options?: TaskOptions): Promise<void> { return post('entity.teleport', { uuid: this.uuid, ...loc.toObject() }, options); }

  // ── 基础补齐（2026-08-13） ──

  /** 速度向量 { x, y, z }（方块/秒）。 */
  getVelocity(options?: TaskOptions): Promise<{ x: number; y: number; z: number }> { return post('entity.getVelocity', { uuid: this.uuid }, options); }
  setVelocity(v: { x: number; y: number; z: number }, options?: TaskOptions): Promise<void> { return post('entity.setVelocity', { uuid: this.uuid, x: v.x, y: v.y, z: v.z }, options); }

  /** 着火刻数（0 = 未着火）。 */
  getFireTicks(options?: TaskOptions): Promise<number> { return post<number>('entity.getFireTicks', { uuid: this.uuid }, options); }
  setFireTicks(v: number, options?: TaskOptions): Promise<void> { return post('entity.setFireTicks', { uuid: this.uuid, value: v }, options); }

  /** 已存活刻数。 */
  getTicksLived(options?: TaskOptions): Promise<number> { return post<number>('entity.getTicksLived', { uuid: this.uuid }, options); }
  setTicksLived(v: number, options?: TaskOptions): Promise<void> { return post('entity.setTicksLived', { uuid: this.uuid, value: v }, options); }

  /** 是否在地面上。 */
  isOnGround(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.isOnGround', { uuid: this.uuid }, options); }
}

export class LivingEntity extends Entity {
  /** 按 uuid 查找活体实体（返回 LivingEntity；目标非活体/不存在返回 null）。 */
  static get(uuid: string, options?: TaskOptions): Promise<LivingEntity | null> {
    return post<{ uuid: string }>('entity.get', { uuid }, options).then((d) => (d ? new LivingEntity(d.uuid) : null));
  }

  getHealth(options?: TaskOptions): Promise<number> { return post<number>('entity.getHealth', { uuid: this.uuid }, options); }
  setHealth(v: number, options?: TaskOptions): Promise<void> { return post('entity.setHealth', { uuid: this.uuid, value: v }, options); }

  getMaxHealth(options?: TaskOptions): Promise<number> { return post<number>('entity.getMaxHealth', { uuid: this.uuid }, options); }

  isDead(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.isDead', { uuid: this.uuid }, options); }

  /** 施加伤害（可带伤害来源实体 uuid）。 */
  damage(amount: number, damager?: string, options?: TaskOptions): Promise<void> {
    return post('entity.damage', { uuid: this.uuid, amount, damager }, options);
  }

  /**
   * 设置 AI 目标（**不保证必然生效**——取决于实体类型/寻路能力）。
   * 目标为实体（targetUuid）或位置（world+x+y+z，可带 speed）。
   */
  setTarget(target: { targetUuid: string } | { world: string; x: number; y: number; z: number; speed?: number }, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('entity.setTarget', { uuid: this.uuid, ...target }, options);
  }

  // ── 药水效果（实体级；Player 经继承自动获得） ──

  /** 添加药水效果。 */
  addPotionEffect(effect: PotionEffect, options?: TaskOptions): Promise<void> {
    return post('entity.addPotionEffect', { uuid: this.uuid, ...effect }, options);
  }

  /** 移除指定类型的药水效果。 */
  removePotionEffect(type: string, options?: TaskOptions): Promise<void> {
    return post('entity.removePotionEffect', { uuid: this.uuid, type }, options);
  }

  /** 清除全部药水效果。 */
  clearPotionEffects(options?: TaskOptions): Promise<void> {
    return post('entity.clearPotionEffects', { uuid: this.uuid }, options);
  }

  /** 当前生效的药水效果列表（与输入同结构）。 */
  getActivePotionEffects(options?: TaskOptions): Promise<PotionEffect[]> {
    return post<PotionEffect[]>('entity.getActivePotionEffects', { uuid: this.uuid }, options);
  }
}
