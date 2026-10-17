import { post } from './task.js';
import type { TaskOptions } from './task.js';
import { LivingEntity } from './entity.js';
import { Location, LocationData } from './location.js';
import type { ItemStack } from './item.js';
import { Block } from './block.js';
import type { Message } from './message.js';
import type { Permission } from './permission.js';
import type { AdvancementProgress } from './advancement.js';
import { Inventory } from './inventory.js';
import { PlayerSnapshot } from './snap.js';
import type { PlayerSnapshotData } from './snap.js';
import {
  get as pdcGet, set as pdcSet, has as pdcHas, remove as pdcRemove,
  keys as pdcKeys, getAll as pdcGetAll,
} from './pdc.js';

interface PlayerData {
  uuid: string;
  name: string;
}

export class Player extends LivingEntity {
  static get(identifier: string, options?: TaskOptions): Promise<Player | null> {
    return post<PlayerData>('player.get', { identifier }, options).then((d) => (d ? new Player(d.uuid, d.name) : null));
  }
  static getAll(options?: TaskOptions): Promise<Player[]> {
    return post<PlayerData[]>('player.getAll', {}, options).then((list) => list.map((r) => new Player(r.uuid, r.name)));
  }

  // uuid 由 Entity 基类持有（readonly）；本类扩展玩家特有字段。
  constructor(uuid: string, private _name?: string) {
    super(uuid);
  }

  /**
   * **只读快照**：一次往返取回该玩家的常用状态（姓名/生命/饥饿/经验/游戏模式/位置/朝向/
   * 手持物/飞行与潜行状态等），之后全部是本地字段读取。
   *
   * 比逐个 `await getXxx()` 少 N-1 次跨线程往返；代价是**快照是某一时刻的副本**
   * （之后的变化不会反映在对象上），写操作仍走对应 setter。
   */
  snap(options?: TaskOptions): Promise<PlayerSnapshot> {
    return post<PlayerSnapshotData>('player.snap', { uuid: this.uuid }, options)
      .then((d) => new PlayerSnapshot(d));
  }

  /**
   * 玩家名（**异步**）。构造时已知（`Player.get` / `Player.getAll` 返回的对象）则直接返回缓存值；
   * 未知时向运行时查询一次并缓存。
   *
   * 只是"顺手记日志"也要 `await`——这是移除同步属性访问器后唯一的取名方式；
   * 事件里需要大量字段时优先用 `await player.snap()`（一次往返拿全部）。
   */
  getName(options?: TaskOptions): Promise<string> {
    if (this._name !== undefined) return Promise.resolve(this._name);
    return post<PlayerData>('player.get', { identifier: this.uuid }, options)
      .then((d) => (this._name = d?.name ?? ''));
  }

  /** 玩家物品栏（统一 Inventory 容器抽象）。 */
  get inventory(): Inventory {
    return Inventory.ofPlayer(this.uuid);
  }

  getPing(options?: TaskOptions): Promise<number> { return post<number>('player.getPing', { uuid: this.uuid }, options); }

  getGamemode(options?: TaskOptions): Promise<string> { return post<string>('player.getGamemode', { uuid: this.uuid }, options); }
  setGamemode(v: string, options?: TaskOptions): Promise<void> { return post('player.setGamemode', { uuid: this.uuid, value: v }, options); }

  getHealth(options?: TaskOptions): Promise<number> { return post<number>('player.getHealth', { uuid: this.uuid }, options); }
  setHealth(v: number, options?: TaskOptions): Promise<void> { return post('player.setHealth', { uuid: this.uuid, value: v }, options); }

  getFood(options?: TaskOptions): Promise<number> { return post<number>('player.getFood', { uuid: this.uuid }, options); }
  setFood(v: number, options?: TaskOptions): Promise<void> { return post('player.setFood', { uuid: this.uuid, value: v }, options); }

  getExp(options?: TaskOptions): Promise<number> { return post<number>('player.getExp', { uuid: this.uuid }, options); }
  setExp(v: number, options?: TaskOptions): Promise<void> { return post('player.setExp', { uuid: this.uuid, value: v }, options); }

  getLevel(options?: TaskOptions): Promise<number> { return post<number>('player.getLevel', { uuid: this.uuid }, options); }
  setLevel(v: number, options?: TaskOptions): Promise<void> { return post('player.setLevel', { uuid: this.uuid, value: v }, options); }

  isOp(options?: TaskOptions): Promise<boolean> { return post<boolean>('player.isOp', { uuid: this.uuid }, options); }

  isOnline(options?: TaskOptions): Promise<boolean> { return post<boolean>('player.isOnline', { uuid: this.uuid }, options); }

  isFlying(options?: TaskOptions): Promise<boolean> { return post<boolean>('player.isFlying', { uuid: this.uuid }, options); }
  setFlying(v: boolean, options?: TaskOptions): Promise<void> { return post('player.setFlying', { uuid: this.uuid, value: v }, options); }

  isSneaking(options?: TaskOptions): Promise<boolean> { return post<boolean>('player.isSneaking', { uuid: this.uuid }, options); }
  isSprinting(options?: TaskOptions): Promise<boolean> { return post<boolean>('player.isSprinting', { uuid: this.uuid }, options); }

  getBedLocation(options?: TaskOptions): Promise<Location | null> {
    return post<LocationData>('player.getBedLocation', { uuid: this.uuid }, options).then((r) => (r ? Location.from(r) : null));
  }

  getAllowFlight(options?: TaskOptions): Promise<boolean> { return post<boolean>('player.getAllowFlight', { uuid: this.uuid }, options); }
  setAllowFlight(v: boolean, options?: TaskOptions): Promise<void> { return post('player.setAllowFlight', { uuid: this.uuid, value: v }, options); }

  getWalkSpeed(options?: TaskOptions): Promise<number> { return post<number>('player.getWalkSpeed', { uuid: this.uuid }, options); }
  setWalkSpeed(v: number, options?: TaskOptions): Promise<void> { return post('player.setWalkSpeed', { uuid: this.uuid, value: v }, options); }

  getFlySpeed(options?: TaskOptions): Promise<number> { return post<number>('player.getFlySpeed', { uuid: this.uuid }, options); }
  setFlySpeed(v: number, options?: TaskOptions): Promise<void> { return post('player.setFlySpeed', { uuid: this.uuid, value: v }, options); }

  getWorld(options?: TaskOptions): Promise<string> { return post<string>('player.getWorld', { uuid: this.uuid }, options); }

  getLocation(options?: TaskOptions): Promise<Location | null> {
    return post<LocationData>('player.getLocation', { uuid: this.uuid }, options).then((r) => (r ? Location.from(r) : null));
  }

  getDisplayName(options?: TaskOptions): Promise<string> { return post<string>('player.getDisplayName', { uuid: this.uuid }, options); }
  setDisplayName(v: string | null, options?: TaskOptions): Promise<void> { return post('player.setDisplayName', { uuid: this.uuid, value: v }, options); }

  getSaturation(options?: TaskOptions): Promise<number> { return post<number>('player.getSaturation', { uuid: this.uuid }, options); }

  getTotalExperience(options?: TaskOptions): Promise<number> { return post<number>('player.getTotalExperience', { uuid: this.uuid }, options); }

  sendMessage(msg: string | Message, options?: TaskOptions): Promise<void> { return post('player.sendMessage', { uuid: this.uuid, message: msg }, options); }
  kick(reason?: string, options?: TaskOptions): Promise<void> { return post('player.kick', { uuid: this.uuid, reason }, options); }
  sendTitle(title?: string, subtitle?: string, fadeIn?: number, stay?: number, fadeOut?: number, options?: TaskOptions): Promise<void> {
    return post('player.sendTitle', { uuid: this.uuid, title, subtitle, fadeIn, stay, fadeOut }, options);
  }
  playSound(sound: string, volume?: number, pitch?: number, options?: TaskOptions): Promise<void> {
    return post('player.playSound', { uuid: this.uuid, sound, volume, pitch }, options);
  }
  /** 停止播放指定音效。 */
  stopSound(sound: string, options?: TaskOptions): Promise<void> {
    return post('player.stopSound', { uuid: this.uuid, sound }, options);
  }
  /** 停止该玩家所有音效。 */
  stopAllSounds(options?: TaskOptions): Promise<void> {
    return post('player.stopAllSounds', { uuid: this.uuid }, options);
  }
  giveExp(amount: number, options?: TaskOptions): Promise<void> { return post('player.giveExp', { uuid: this.uuid, amount }, options); }
  /** 检查权限（经 Yeow 权限检查：`permissionCheck` 事件优先，无处理时回退 Bukkit）。node 可为权限节点对象。 */
  hasPermission(node: string | Permission, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('player.hasPermission', { uuid: this.uuid, permission: typeof node === 'string' ? { node } : { node: node.node } }, options);
  }
  /** 以玩家身份执行命令（**不含 `/` 前缀**，如 `say hi`；前缀会自动剥离；与服务器 `dispatchCommand`（控制台）相对）。 */
  performCommand(cmd: string, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('player.performCommand', { uuid: this.uuid, command: cmd.replace(/^\//, '') }, options);
  }
  /** 授予进度全部条件。 */
  grantAdvancement(key: string, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('advancement.grant', { uuid: this.uuid, key }, options);
  }
  /** 撤销进度全部条件。 */
  revokeAdvancement(key: string, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('advancement.revoke', { uuid: this.uuid, key }, options);
  }
  /** 查询进度完成情况。 */
  getAdvancementProgress(key: string, options?: TaskOptions): Promise<AdvancementProgress | null> {
    return post<AdvancementProgress | null>('advancement.getProgress', { uuid: this.uuid, key }, options);
  }
  /** 授予进度单个条件。 */
  awardCriteria(key: string, criteria: string, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('advancement.awardCriteria', { uuid: this.uuid, key, criteria }, options);
  }
  /** 撤销进度单个条件。 */
  revokeCriteria(key: string, criteria: string, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('advancement.revokeCriteria', { uuid: this.uuid, key, criteria }, options);
  }
  teleport(loc: Location, options?: TaskOptions): Promise<void> { return post('player.teleport', { uuid: this.uuid, ...loc.toObject() }, options); }
  /** 向玩家发送假方块变化（仅客户端视觉，不改变真实世界）。block 为 Block 对象或字符串（同 world.setBlock，字符串无状态）。 */
  sendBlockChange(location: Location, block: Block | string, options?: TaskOptions): Promise<void> {
    const p: Record<string, unknown> = { uuid: this.uuid, ...location.toObject() };
    if (typeof block === 'string') {
      p.blockType = block;
    } else {
      p.blockType = block.type;
      if (block.state && Object.keys(block.state).length > 0) p.state = block.state;
    }
    return post('player.sendBlockChange', p, options);
  }
  sendActionBar(message: string | Message, options?: TaskOptions): Promise<void> { return post('player.sendActionBar', { uuid: this.uuid, message }, options); }
  sendResourcePack(url: string, hash?: string, prompt?: string | Message, force?: boolean, options?: TaskOptions): Promise<void> {
    return post('player.sendResourcePack', { uuid: this.uuid, url, hash, prompt, force }, options);
  }
  getItemInMainHand(options?: TaskOptions): Promise<ItemStack | null> { return post<ItemStack | null>('player.getItemInMainHand', { uuid: this.uuid }, options); }
  getItemInOffHand(options?: TaskOptions): Promise<ItemStack | null> { return post<ItemStack | null>('player.getItemInOffHand', { uuid: this.uuid }, options); }

  /** 设置主手物品（完整 ItemStack 含 meta；传 null 清空）。 */
  setItemInMainHand(item: ItemStack | null, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('player.setItemInMainHand', { uuid: this.uuid, item }, options);
  }
  /** 设置副手物品（完整 ItemStack 含 meta；传 null 清空）。 */
  setItemInOffHand(item: ItemStack | null, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('player.setItemInOffHand', { uuid: this.uuid, item }, options);
  }

  /** 设置 Tab 列表 header/footer（MiniMessage；传 null 清空对应栏）。 */
  sendTabHeader(header: string | null, footer: string | null, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('player.sendTabHeader', { uuid: this.uuid, header, footer }, options);
  }

  /** 设置 Tab 列表显示名（传 null 恢复默认）。 */
  setPlayerListName(name: string | null, options?: TaskOptions): Promise<boolean> {
    return post<boolean>('player.setPlayerListName', { uuid: this.uuid, name }, options);
  }

  // ── PDC（玩家持久数据） ──

  /** 读取并 JSON 反序列化（无值返回 null；旧数据非 JSON 时原样返回字符串）。 */
  getPdc<T = unknown>(key: string, options?: TaskOptions): Promise<T | null> {
    return pdcGet(this.uuid, key, options);
  }

  /** 任意可 JSON 序列化的值自动序列化后写入。 */
  setPdc(key: string, value: unknown, options?: TaskOptions): Promise<boolean> {
    return pdcSet(this.uuid, key, value, options);
  }

  /** 键是否存在。 */
  hasPdc(key: string, options?: TaskOptions): Promise<boolean> {
    return pdcHas(this.uuid, key, options);
  }

  /** 移除键。 */
  removePdc(key: string, options?: TaskOptions): Promise<boolean> {
    return pdcRemove(this.uuid, key, options);
  }

  /** 全部键（完整 key 格式，含命名空间）。 */
  keysPdc(options?: TaskOptions): Promise<string[]> {
    return pdcKeys(this.uuid, options);
  }

  /** 全量读取本插件命名空间的键值（每个值 JSON 反序列化）。 */
  getAllPdc(options?: TaskOptions): Promise<Record<string, unknown>> {
    return pdcGetAll(this.uuid, options);
  }
}
