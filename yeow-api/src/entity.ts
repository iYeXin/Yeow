import { call, post } from './task.js';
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
  static getSync(uuid: string, options?: TaskOptions): Entity | null {
    const d = call<{ uuid: string }>('entity.get', { uuid }, options);
    return d ? new Entity(d.uuid) : null;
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

  get type(): string { return call<string>('entity.getType', { uuid: this.uuid }); }
  getType(options?: TaskOptions): Promise<string> { return post<string>('entity.getType', { uuid: this.uuid }, options); }

  get name(): string { return call<string>('entity.getName', { uuid: this.uuid }); }
  getName(options?: TaskOptions): Promise<string> { return post<string>('entity.getName', { uuid: this.uuid }, options); }

  get customName(): string | null { return call<string | null>('entity.getCustomName', { uuid: this.uuid }); }
  set customName(v: string | null) { call('entity.setCustomName', { uuid: this.uuid, value: v }); }
  getCustomName(options?: TaskOptions): Promise<string | null> { return post<string | null>('entity.getCustomName', { uuid: this.uuid }, options); }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  setCustomName(v: string | null, options?: TaskOptions): Promise<void> { return post('entity.setCustomName', { uuid: this.uuid, value: v }, options); }

  setCustomNameVisible(v: boolean, options?: TaskOptions): Promise<void> {
    return post('entity.setCustomNameVisible', { uuid: this.uuid, value: v }, options);
  }
  setCustomNameVisibleSync(v: boolean, options?: TaskOptions): void {
    call('entity.setCustomNameVisible', { uuid: this.uuid, value: v }, options);
  }

  get world(): string | null { return call<string | null>('entity.getWorld', { uuid: this.uuid }); }
  getWorld(options?: TaskOptions): Promise<string | null> { return post<string | null>('entity.getWorld', { uuid: this.uuid }, options); }

  get location(): Location | null {
    const r = call<LocationData>('entity.getLocation', { uuid: this.uuid });
    return r ? Location.from(r) : null;
  }
  getLocation(options?: TaskOptions): Promise<Location | null> {
    return post<LocationData>('entity.getLocation', { uuid: this.uuid }, options).then((r) => (r ? Location.from(r) : null));
  }

  get isGlowing(): boolean { return call<boolean>('entity.isGlowing', { uuid: this.uuid }); }
  set isGlowing(v: boolean) { call('entity.setGlowing', { uuid: this.uuid, value: v }); }
  isGlowingAsync(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.isGlowing', { uuid: this.uuid }, options); }
  setGlowing(v: boolean, options?: TaskOptions): Promise<void> { return post('entity.setGlowing', { uuid: this.uuid, value: v }, options); }

  get isInvulnerable(): boolean { return call<boolean>('entity.isInvulnerable', { uuid: this.uuid }); }
  set isInvulnerable(v: boolean) { call('entity.setInvulnerable', { uuid: this.uuid, value: v }); }
  isInvulnerableAsync(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.isInvulnerable', { uuid: this.uuid }, options); }
  setInvulnerable(v: boolean, options?: TaskOptions): Promise<void> { return post('entity.setInvulnerable', { uuid: this.uuid, value: v }, options); }

  get isSilent(): boolean { return call<boolean>('entity.isSilent', { uuid: this.uuid }); }
  set isSilent(v: boolean) { call('entity.setSilent', { uuid: this.uuid, value: v }); }
  isSilentAsync(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.isSilent', { uuid: this.uuid }, options); }
  setSilent(v: boolean, options?: TaskOptions): Promise<void> { return post('entity.setSilent', { uuid: this.uuid, value: v }, options); }

  get hasGravity(): boolean { return call<boolean>('entity.hasGravity', { uuid: this.uuid }); }
  set hasGravity(v: boolean) { call('entity.setGravity', { uuid: this.uuid, value: v }); }
  hasGravityAsync(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.hasGravity', { uuid: this.uuid }, options); }
  setGravity(v: boolean, options?: TaskOptions): Promise<void> { return post('entity.setGravity', { uuid: this.uuid, value: v }, options); }

  get passengers(): string[] { return call<string[]>('entity.getPassengers', { uuid: this.uuid }); }
  getPassengers(options?: TaskOptions): Promise<string[]> { return post<string[]>('entity.getPassengers', { uuid: this.uuid }, options); }

  get vehicle(): string | null { return call<string | null>('entity.getVehicle', { uuid: this.uuid }); }
  getVehicle(options?: TaskOptions): Promise<string | null> { return post<string | null>('entity.getVehicle', { uuid: this.uuid }, options); }

  get boundingBox(): BoundingBox {
    return call<BoundingBox>('entity.getBoundingBox', { uuid: this.uuid });
  }
  getBoundingBox(options?: TaskOptions): Promise<BoundingBox> { return post<BoundingBox>('entity.getBoundingBox', { uuid: this.uuid }, options); }

  remove(options?: TaskOptions): Promise<void> { return post('entity.remove', { uuid: this.uuid }, options); }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  removeSync(options?: TaskOptions): void { call('entity.remove', { uuid: this.uuid }, options); }
  teleport(loc: Location, options?: TaskOptions): Promise<void> { return post('entity.teleport', { uuid: this.uuid, ...loc.toObject() }, options); }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  teleportSync(loc: Location, options?: TaskOptions): void { call('entity.teleport', { uuid: this.uuid, ...loc.toObject() }, options); }

  // ── 基础补齐（2026-08-13） ──

  /** 速度向量 { x, y, z }（方块/秒）。 */
  get velocity(): { x: number; y: number; z: number } { return call<{ x: number; y: number; z: number }>('entity.getVelocity', { uuid: this.uuid }); }
  set velocity(v: { x: number; y: number; z: number }) { call('entity.setVelocity', { uuid: this.uuid, x: v.x, y: v.y, z: v.z }); }
  getVelocity(options?: TaskOptions): Promise<{ x: number; y: number; z: number }> { return post('entity.getVelocity', { uuid: this.uuid }, options); }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  setVelocity(v: { x: number; y: number; z: number }, options?: TaskOptions): Promise<void> { return post('entity.setVelocity', { uuid: this.uuid, x: v.x, y: v.y, z: v.z }, options); }

  /** 着火刻数（0 = 未着火）。 */
  get fireTicks(): number { return call<number>('entity.getFireTicks', { uuid: this.uuid }); }
  set fireTicks(v: number) { call('entity.setFireTicks', { uuid: this.uuid, value: v }); }
  getFireTicks(options?: TaskOptions): Promise<number> { return post<number>('entity.getFireTicks', { uuid: this.uuid }, options); }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  setFireTicks(v: number, options?: TaskOptions): Promise<void> { return post('entity.setFireTicks', { uuid: this.uuid, value: v }, options); }

  /** 已存活刻数。 */
  get ticksLived(): number { return call<number>('entity.getTicksLived', { uuid: this.uuid }); }
  set ticksLived(v: number) { call('entity.setTicksLived', { uuid: this.uuid, value: v }); }
  getTicksLived(options?: TaskOptions): Promise<number> { return post<number>('entity.getTicksLived', { uuid: this.uuid }, options); }
  setTicksLived(v: number, options?: TaskOptions): Promise<void> { return post('entity.setTicksLived', { uuid: this.uuid, value: v }, options); }

  /** 是否在地面上。 */
  get isOnGround(): boolean { return call<boolean>('entity.isOnGround', { uuid: this.uuid }); }
  isOnGroundAsync(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.isOnGround', { uuid: this.uuid }, options); }
}

export class LivingEntity extends Entity {
  /** 按 uuid 查找活体实体（返回 LivingEntity；目标非活体/不存在返回 null）。 */
  static get(uuid: string, options?: TaskOptions): Promise<LivingEntity | null> {
    return post<{ uuid: string }>('entity.get', { uuid }, options).then((d) => (d ? new LivingEntity(d.uuid) : null));
  }
  static getSync(uuid: string, options?: TaskOptions): LivingEntity | null {
    const d = call<{ uuid: string }>('entity.get', { uuid }, options);
    return d ? new LivingEntity(d.uuid) : null;
  }

  get health(): number { return call<number>('entity.getHealth', { uuid: this.uuid }); }
  set health(v: number) { call('entity.setHealth', { uuid: this.uuid, value: v }); }
  getHealth(options?: TaskOptions): Promise<number> { return post<number>('entity.getHealth', { uuid: this.uuid }, options); }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  setHealth(v: number, options?: TaskOptions): Promise<void> { return post('entity.setHealth', { uuid: this.uuid, value: v }, options); }

  get maxHealth(): number { return call<number>('entity.getMaxHealth', { uuid: this.uuid }); }
  getMaxHealth(options?: TaskOptions): Promise<number> { return post<number>('entity.getMaxHealth', { uuid: this.uuid }, options); }

  get isDead(): boolean { return call<boolean>('entity.isDead', { uuid: this.uuid }); }
  isDeadAsync(options?: TaskOptions): Promise<boolean> { return post<boolean>('entity.isDead', { uuid: this.uuid }, options); }

  /** 施加伤害（可带伤害来源实体 uuid）。 */
  damage(amount: number, damager?: string, options?: TaskOptions): Promise<void> {
    return post('entity.damage', { uuid: this.uuid, amount, damager }, options);
  }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  damageSync(amount: number, damager?: string, options?: TaskOptions): void {
    call('entity.damage', { uuid: this.uuid, amount, damager }, options);
  }

  /**
   * 设置 AI 目标（**不保证必然生效**——取决于实体类型/寻路能力）。
   * 目标为实体（targetUuid）或位置（world+x+y+z，可带 speed）。
   */
  setTarget(target: { targetUuid: string } | { world: string; x: number; y: number; z: number; speed?: number }, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('entity.setTarget', { uuid: this.uuid, ...target }, options);
  }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  setTargetSync(target: { targetUuid: string } | { world: string; x: number; y: number; z: number; speed?: number }, options?: TaskOptions): boolean {
    return call<boolean>('entity.setTarget', { uuid: this.uuid, ...target }, options);
  }

  // ── 药水效果（实体级；Player 经继承自动获得） ──

  /** 添加药水效果。 */
  addPotionEffect(effect: PotionEffect, options?: TaskOptions): Promise<void> {
    return post('entity.addPotionEffect', { uuid: this.uuid, ...effect }, options);
  }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  addPotionEffectSync(effect: PotionEffect, options?: TaskOptions): void {
    call('entity.addPotionEffect', { uuid: this.uuid, ...effect }, options);
  }

  /** 移除指定类型的药水效果。 */
  removePotionEffect(type: string, options?: TaskOptions): Promise<void> {
    return post('entity.removePotionEffect', { uuid: this.uuid, type }, options);
  }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  removePotionEffectSync(type: string, options?: TaskOptions): void {
    call('entity.removePotionEffect', { uuid: this.uuid, type }, options);
  }

  /** 清除全部药水效果。 */
  clearPotionEffects(options?: TaskOptions): Promise<void> {
    return post('entity.clearPotionEffects', { uuid: this.uuid }, options);
  }
  /**
   * @yeow-sync-warning
   *
   * ⚠️ **同步 API：会阻塞插件唯一的 JS 线程，可能导致自锁（5s 超时）。**
   *
   * 该操作会在服务端触发事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`）。若本插件订阅了该事件，
   * 运行时必须把事件派发给**这条 JS 线程**并等它归还——而这条线程此刻正阻塞在本调用上，于是事件永远无法
   * 完成，直到 5s 超时（Folia 上还会出现 watchdog 报告）。
   *
   * **与调用位置无关**：事件 handler、命令回调、定时器、`await` 续体、worker 消息回调，甚至 `onLoad`/
   * `onEnable` 期间的初始化代码，只要该操作触发的事件已被本插件订阅，就会自锁。**Paper 与 Folia 同样适用。**
   *
   * 请改用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
   */
  clearPotionEffectsSync(options?: TaskOptions): void {
    call('entity.clearPotionEffects', { uuid: this.uuid }, options);
  }

  /** 当前生效的药水效果列表（与输入同结构）。 */
  getActivePotionEffects(options?: TaskOptions): Promise<PotionEffect[]> {
    return post<PotionEffect[]>('entity.getActivePotionEffects', { uuid: this.uuid }, options);
  }
  getActivePotionEffectsSync(options?: TaskOptions): PotionEffect[] {
    return call<PotionEffect[]>('entity.getActivePotionEffects', { uuid: this.uuid }, options);
  }
}
