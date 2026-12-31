import { post, postNoReply } from './task.js';
import { Player } from './player.js';
import { Location } from './location.js';
import { reportWarning } from './report.js';
import type { ItemStack } from './item.js';
import type { Message } from './message.js';

// ── Event Data Interfaces ──────────────────────────────────────────

// 约定：字段标 `readonly` ⇔ **运行时不会应用该字段的赋值**。
// 回写白名单的唯一来源是 `applyMods`（Paper/Folia 两侧），并与文档「支持回写的字段」表交叉校验
// （见 `tests/consistency.mjs`）；此处标注只是把这件事实前移到类型层——此前只读字段没有 `readonly`，
// 写 `e.newLevel = 5` 能通过类型检查，运行时却被静默忽略。

export interface PlayerJoinEvent {
  readonly player: Player;
  joinMessage: string;
  cancelled?: boolean;
}
export interface PlayerQuitEvent {
  readonly player: Player;
  quitMessage: string;
  cancelled?: boolean;
}
export interface PlayerChatEvent {
  readonly player: Player;
  message: string;
  /**
   * @deprecated 已废弃字段：Paper/Folia 桥接 `AsyncChatEvent` 后不再提供，写入被忽略。
   * 仍保留为可选字段以兼容旧插件代码。
   */
  format?: string;
  cancelled?: boolean;
}
export interface PlayerMoveEvent {
  readonly player: Player;
  readonly from: Location;
  to: Location;
  cancelled?: boolean;
}
export interface PlayerInteractEvent {
  readonly player: Player;
  readonly action: string;
  readonly material: string | null;
  readonly block: { location: Location; type: string } | null;
  cancelled?: boolean;
}
export interface PlayerCommandEvent {
  readonly player: Player;
  message: string;
  cancelled?: boolean;
}
export interface PlayerDeathEvent {
  readonly player: Player;
  /** 死亡消息（Message 对象）：`{key, args}` 可翻译组件（客户端本地化）+ `{text}` 纯文本兜底，同时传递。 */
  deathMessage: Message;
  readonly deathType: string;
  cancelled?: boolean;
}
export interface PlayerRespawnEvent {
  readonly player: Player;
  respawnLocation: Location;
  cancelled?: boolean;
}
export interface PlayerDropItemEvent {
  readonly player: Player;
  readonly item: ItemStack;
  cancelled?: boolean;
}
export interface PlayerPickupItemEvent {
  readonly player: Player;
  readonly item: ItemStack;
  cancelled?: boolean;
}
export interface PlayerBucketFillEvent {
  readonly player: Player;
  readonly bucket: string;
  cancelled?: boolean;
}
export interface PlayerBucketEmptyEvent {
  readonly player: Player;
  readonly bucket: string;
  cancelled?: boolean;
}
export interface PlayerExpChangeEvent {
  readonly player: Player;
  readonly amount: number;
  cancelled?: boolean;
}
export interface PlayerLevelChangeEvent {
  readonly player: Player;
  readonly oldLevel: number;
  readonly newLevel: number;
  cancelled?: boolean;
}
export interface PlayerGameModeChangeEvent {
  readonly player: Player;
  readonly newGameMode: string;
  cancelled?: boolean;
}
export interface FoodLevelChangeEvent {
  readonly player: Player;
  readonly oldFoodLevel: number;
  newFoodLevel: number;
  cancelled?: boolean;
}
export interface EntityDamageEvent {
  readonly entity: string;
  damage: number;
  readonly cause: string;
  readonly entityType: string;
  cancelled?: boolean;
}
export interface EntityDeathEvent {
  readonly entity: string;
  readonly entityType: string;
  readonly entityName: string;
  cancelled?: boolean;
}
export interface EntitySpawnEvent {
  readonly entity: string;
  readonly entityType: string;
  readonly location: Location;
  cancelled?: boolean;
}
export interface ProjectileLaunchEvent {
  readonly entity: string;
  readonly projectileType: string;
  readonly shooter?: string;
  cancelled?: boolean;
}
export interface BlockBreakEvent {
  readonly player: Player;
  readonly block: string;
  readonly location: Location;
  cancelled?: boolean;
}
export interface BlockPlaceEvent {
  readonly player: Player;
  readonly block: string;
  readonly blockAgainst: string;
  readonly location: Location;
  cancelled?: boolean;
}
export interface InventoryOpenEvent {
  readonly player: Player;
  readonly inventoryType: string;
  readonly title: string;
  cancelled?: boolean;
}
export interface InventoryCloseEvent {
  readonly player: Player;
  readonly inventoryType: string;
  /** 若关闭的是 Yeow 自定义 Inventory（Inventory.create 创建）：该 Inventory 的句柄 id（inventory.toString()）；否则缺省。 */
  readonly inventoryId?: string;
  cancelled?: boolean;
}
export interface ServerPingEvent {
  readonly address: string;
  /** 当前在线人数。handler 可返回 `{ numPlayers: <number> }` 覆盖该次 ping 响应显示的在线人数——**不建议修改**（伪装在线人数可能违反服务器列表政策）。 */
  numPlayers: number;
  /** 最大玩家数。handler 可返回 `{ maxPlayers: <number> }` 覆盖该次 ping 响应显示的最大玩家数——**不建议修改**（仅影响显示，不改变实际进入限制）。 */
  maxPlayers: number;
  /** MOTD 文本。handler 可返回 `{ motd: "<text>" }` 覆盖该次 ping 响应的 MOTD。 */
  motd: string;
  cancelled?: boolean;
  /**
   * handler 可返回 `{ icon: "<PNG base64>" }` 修改服务器列表图标
   * （自动缩放至 64×64；无效图片忽略，保持原图标）。
   */
  icon?: string;
}
export interface PlayerTeleportEvent {
  readonly player: Player;
  readonly from: Location;
  to: Location;
  readonly cause: string;
  cancelled?: boolean;
}
export interface PlayerItemConsumeEvent {
  readonly player: Player;
  readonly item: ItemStack;
  cancelled?: boolean;
}
export interface PlayerAdvancementDoneEvent {
  readonly player: Player;
  readonly advancement: string;
  /** 进度标题（Message 对象，`{text}` 纯文本；隐藏进度时缺失）。 */
  readonly title?: Message;
  /** 进度描述（Message 对象，`{text}` 纯文本；隐藏进度时缺失）。 */
  readonly description?: Message;
}
export interface PlayerToggleSneakEvent {
  readonly player: Player;
  readonly sneaking: boolean;
}
export interface PlayerToggleFlightEvent {
  readonly player: Player;
  readonly flying: boolean;
}
export interface EntityExplodeEvent {
  readonly entity: string;
  readonly entityType: string;
  readonly location: Location;
  readonly blockCount: number;
  cancelled?: boolean;
}
export interface EntityRegainHealthEvent {
  readonly entity: string;
  amount: number;
  readonly reason: string;
  cancelled?: boolean;
}
export interface EntityTargetEvent {
  readonly entity: string;
  target: string | null;
  cancelled?: boolean;
}
export interface ProjectileHitEvent {
  readonly entity: string;
  readonly projectileType: string;
  readonly hitEntity: string | null;
  readonly hitBlock: { location: Location; type: string } | null;
  cancelled?: boolean;
}
export interface BlockFadeEvent {
  readonly block: string;
  readonly location: Location;
  cancelled?: boolean;
}
export interface BlockGrowEvent {
  readonly block: string;
  readonly location: Location;
  cancelled?: boolean;
}
export interface BlockSpreadEvent {
  readonly block: string;
  readonly location: Location;
  cancelled?: boolean;
}
export interface BlockExplodeEvent {
  readonly block: string;
  readonly location: Location;
  cancelled?: boolean;
}
export interface ServerCommandEvent {
  readonly command: string;
  readonly sender: string;
  cancelled?: boolean;
}

export interface InventoryClickEvent {
  readonly player: Player;
  readonly slot: number;
  readonly hotbarKey: number;
  readonly action: string;
  readonly inventoryType: string;
  readonly isLeftClick: boolean;
  readonly isRightClick: boolean;
  readonly isShiftClick: boolean;
  clickedItem: ItemStack | null;
  cursorItem: ItemStack | null;
  /** 若点击发生在 Yeow 自定义 Inventory（Inventory.create 创建）：该 Inventory 的句柄 id（inventory.toString()）；否则缺省。 */
  readonly inventoryId?: string;
  cancelled?: boolean;
}
export interface PlayerResourcePackStatusEvent {
  readonly player: Player;
  readonly status: string;
  readonly hash: string;
  cancelled?: boolean;
}

type EventMap = {
  playerJoin: PlayerJoinEvent;
  playerQuit: PlayerQuitEvent;
  playerChat: PlayerChatEvent;
  playerMove: PlayerMoveEvent;
  playerInteract: PlayerInteractEvent;
  playerCommand: PlayerCommandEvent;
  playerDeath: PlayerDeathEvent;
  playerRespawn: PlayerRespawnEvent;
  playerDropItem: PlayerDropItemEvent;
  playerPickupItem: PlayerPickupItemEvent;
  playerBucketFill: PlayerBucketFillEvent;
  playerBucketEmpty: PlayerBucketEmptyEvent;
  playerExpChange: PlayerExpChangeEvent;
  playerLevelChange: PlayerLevelChangeEvent;
  playerGameModeChange: PlayerGameModeChangeEvent;
  playerAdvancementDone: PlayerAdvancementDoneEvent;
  playerToggleSneak: PlayerToggleSneakEvent;
  playerToggleFlight: PlayerToggleFlightEvent;
  foodLevelChange: FoodLevelChangeEvent;
  entityDamage: EntityDamageEvent;
  entityDeath: EntityDeathEvent;
  entitySpawn: EntitySpawnEvent;
  entityExplode: EntityExplodeEvent;
  entityRegainHealth: EntityRegainHealthEvent;
  entityTarget: EntityTargetEvent;
  projectileLaunch: ProjectileLaunchEvent;
  projectileHit: ProjectileHitEvent;
  blockBreak: BlockBreakEvent;
  blockPlace: BlockPlaceEvent;
  blockFade: BlockFadeEvent;
  blockGrow: BlockGrowEvent;
  blockSpread: BlockSpreadEvent;
  blockExplode: BlockExplodeEvent;
  inventoryOpen: InventoryOpenEvent;
  inventoryClose: InventoryCloseEvent;
  serverPing: ServerPingEvent;
  serverCommand: ServerCommandEvent;
  playerTeleport: PlayerTeleportEvent;
  playerItemConsume: PlayerItemConsumeEvent;
  inventoryClick: InventoryClickEvent;
  playerResourcePackStatus: PlayerResourcePackStatusEvent;
};

type RawEvent = Record<string, unknown> & { _cancellable?: boolean };

function loc(raw: Record<string, unknown> | null): Location | null {
  if (!raw) return null;
  return new Location(
    raw.x as number, raw.y as number, raw.z as number,
    (raw.yaw as number) ?? 0, (raw.pitch as number) ?? 0, raw.world as string,
  );
}

function adaptEvent<K extends keyof EventMap>(type: K, data: RawEvent): { event: EventMap[K]; mods: Record<string, unknown> } {
  // 初始值：原始数据（跳过 _ 前缀内部字段），player/from/to/respawnLocation 适配为对象
  const initial: Record<string, unknown> = {};
  for (const key of Object.keys(data)) {
    if (key.startsWith('_')) continue;
    initial[key] = data[key];
  }
  const hasPlayer = [
    'playerJoin', 'playerQuit', 'playerChat', 'playerMove',
    'playerInteract', 'playerCommand', 'playerDeath', 'playerRespawn',
    'playerTeleport', 'playerItemConsume',
    'playerDropItem', 'playerPickupItem', 'playerBucketFill',
    'playerBucketEmpty', 'playerExpChange', 'playerLevelChange',
    'playerGameModeChange', 'foodLevelChange', 'blockBreak',
    'blockPlace', 'inventoryOpen', 'inventoryClose',
    'playerAdvancementDone', 'playerToggleSneak', 'playerToggleFlight',
    'inventoryClick', 'playerResourcePackStatus',
  ] as K[];
  // 直接以 uuid 构造 Player（本地构造，零往返）；载荷不含玩家名，取名需 await getName()
  if (hasPlayer.includes(type) && data.player) initial.player = new Player(data.player as string);
  if (data.from) initial.from = loc(data.from as Record<string, unknown>);
  if (data.to) initial.to = loc(data.to as Record<string, unknown>);
  if (data.respawnLocation) initial.respawnLocation = loc(data.respawnLocation as Record<string, unknown>);

  // 平铺坐标事件（entitySpawn / blockBreak 等）→ 统一 `location: Location`（与 from/to 同形；
  // 原始 x/y/z/world 字段保留在事件对象上，兼容旧代码读取）。
  if (typeof data.x === 'number' && typeof data.y === 'number' && typeof data.z === 'number') {
    initial.location = loc(data);
  }
  // 嵌套方块坐标 → `{ location, type }`
  if (type === 'playerInteract' && data.block && typeof data.block === 'object') {
    const b = data.block as Record<string, unknown>;
    initial.block = { type: b.type as string, location: loc(b) };
  }
  if (type === 'projectileHit' && data.hitBlock && typeof data.hitBlock === 'object') {
    const b = data.hitBlock as Record<string, unknown>;
    initial.hitBlock = { type: b.type as string, location: loc(b) };
  }
  // 物品事件字段统一为 ItemStack（{type, amount} 数据快照；原始 itemType/amount 保留）
  if ((type === 'playerDropItem' || type === 'playerPickupItem') && data.itemType) {
    initial.item = { type: data.itemType as string, amount: (data.amount as number) ?? 1 };
  }
  if (type === 'playerItemConsume' && data.itemType) {
    initial.item = { type: data.itemType as string };
  }

  // 修改收集：所有字段经 getter/setter——handler 直接赋值（e.xxx = ...）即记录为回写 mods。
  // cancelled 单独处理（仅可取消事件暴露；读取语义保持原状：未设置时返回 false）。
  const mods: Record<string, unknown> = {};
  const wrap: Record<string, unknown> = {};
  for (const key of Object.keys(initial)) {
    if (key === 'cancelled') continue;
    Object.defineProperty(wrap, key, {
      get: () => (key in mods ? mods[key] : initial[key]),
      set: (v: unknown) => { mods[key] = v; },
      enumerable: true,
      configurable: true,
    });
  }
  if (data._cancellable) {
    Object.defineProperty(wrap, 'cancelled', {
      get: () => (mods.cancelled as boolean) || false,
      set: (v: boolean) => { mods.cancelled = v; },
      enumerable: true,
      configurable: true,
    });
  }
  return { event: wrap as unknown as EventMap[K], mods };
}

// ── Event Subscription ─────────────────────────────────────────────

/** 订阅处理器（`event.subscribe`）：拿到**只读**事件——不修改事件，运行时也**不等待**它。 */
export type SubscribeHandler<K extends keyof EventMap> = (e: Readonly<EventMap[K]>) => unknown;
/** 默认处理器（`event.on`）：可写（`e.cancelled = true`、`e.deathMessage = …`）；运行时**等待**它归还事件。 */
export type OnHandler<K extends keyof EventMap> = (e: EventMap[K]) => unknown;
/** 手动处理器（`event.manual`）：自己调用 `complete(...)` 决定何时归还事件。 */
export type ManualHandler<K extends keyof EventMap> = (
  e: EventMap[K],
  complete: (result?: Record<string, unknown>) => void,
) => void;

/**
 * 订阅句柄：调用它以退订；`ready` 在运行时登记完成后 resolve。
 *
 * 订阅是**异步控制请求**（不阻塞 JS 线程）。如果同一段代码里"先订阅、紧接着触发该事件"，
 * 请 `await sub.ready` —— 否则触发任务可能先于订阅被应用**跨调度目标**执行
 * （Folia 上订阅走全局 region、游戏操作走目标 region，两者没有 FIFO 保证）。
 */
export type EventSubscription = (() => void) & { readonly ready: Promise<void> };

/**
 * 事件写回的自检辅助（模块级：`_registerEvent` 的每次分发都会用到，避免逐事件创建闭包）。
 * 只做"事件结束后是否又写了字段"的判定，不参与正常回写路径。
 */
function _isThenable(v: unknown): v is Promise<unknown> {
  return !!v && typeof (v as { then?: unknown }).then === 'function';
}

/** 普通对象（字面量）才算 mods 载荷：数组 / Location / Date 之类不是回写。 */
function _isPlainObject(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** 释放前后 `mods` 的差异键（值用引用相等比较：足够发现"又写了一次"）。 */
function _changedKeys(mods: Record<string, unknown>, snap: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of Object.keys(mods)) {
    if (!(k in snap) || snap[k] !== mods[k]) out.push(k);
  }
  return out;
}

/**
 * 注册实现。
 *
 * - `watch=false`：**默认模式**（`event.on` / `event.manual`）——运行时等待 handler 归还事件
 *   （`event.complete`）；`manualComplete=false` 时由 API 在 handler 返回后立即归还
 *   （**返回 Promise 也不等待**，同步段写入的字段照样生效）。
 * - `watch=true`：订阅模式（`event.subscribe`）——只读、不归还、运行时不等待。
 */
function _registerEvent<K extends keyof EventMap>(
  eventType: K,
  handler: OnHandler<K> | ManualHandler<K> | SubscribeHandler<K>,
  watch: boolean,
  manualComplete: boolean,
): EventSubscription {
  const pluginName = __plugin?.name || 'unknown';
  // 注册点调用栈（dev-server 定位用）：事件结束后的写入发生在异步续体里，
  // 单看那次写入的栈指不回用户代码——注册点才是可操作的位置。
  const regStack = (() => { try { return new Error().stack || ''; } catch { return ''; } })();
  // 每个 handler 每种告警只上报一次：写错事件的 handler 通常每个事件都会命中，不能刷屏
  const warned = new Set<string>();
  const reportOnce = (code: string, message: string, details: Record<string, unknown>) => {
    if (warned.has(code)) return;
    warned.add(code);
    reportWarning(code, message, { eventType: String(eventType), ...details }, regStack);
  };

  const cbId = _registerCallback((data: RawEvent) => {
    const { event: wrapped, mods: mutatedMods } = adaptEvent(eventType, data);

    // ── 订阅（subscribe）：只读，**不释放事件**（运行时不等待本回调，也不会应用回写）──
    if (watch) {
      const ret = (handler as SubscribeHandler<K>)(wrapped as Readonly<EventMap[K]>);
      // 只读观察：任何字段写入都不会生效——同步段与 await 之后都检查（每个 handler 只报一次）
      const checkReadonly = () => {
        const fields = Object.keys(mutatedMods);
        if (fields.length > 0) {
          reportOnce('event.write-readonly',
            `event.subscribe 是只读观察：事件 ${String(eventType)} 的字段写入不会生效`,
            { fields, mode: 'subscribe' });
        }
      };
      checkReadonly();
      if (_isThenable(ret)) {
        // 返回值交给回调包装：async handler 的 rejection 因此进入 reportError（不再是静默未处理拒绝）
        ret.then(() => checkReadonly(), () => { /* rejection 由回调包装统一上报 */ });
      }
      return ret;
    }

    const eventId = data?._eventId;
    // 释放事件（event.complete）。处理器抛错时也必须释放——否则事件桥等待 complete
    // 直到超时，每次抛错都会卡住该事件并产生 event.timeout 噪音。
    // **无回执**（noReply）：这是通知，不是请求——JS 线程不为每个事件阻塞一次往返。
    const release = (mods?: Record<string, unknown>) => {
      try {
        postNoReply('event.complete', { eventId, mods });
      } catch { /* 桥故障：保留原始错误（若有），事件由 Java 侧超时兜底 */ }
    };

    /** 事件已归还后又产生的写入：不会生效，自动上报（每个 handler 一次）。 */
    const reportAfterRelease = (snap: Record<string, unknown>, via: string, returned?: unknown) => {
      const fields = _changedKeys(mutatedMods, snap);
      // 只有"普通对象"才当作 mods（数组/日期/Location 之类不是回写载荷，避免误报）
      const returnedFields = _isPlainObject(returned)
        ? Object.keys(returned).filter((k) => !fields.includes(k)) : [];
      if (fields.length === 0 && returnedFields.length === 0) return;
      reportOnce('event.write-after-release',
        `试图在事件结束后应用修改：事件 ${String(eventType)} 已归还，之后的改动不会生效`,
        { fields, returnedFields, via, mode: manualComplete ? 'manual' : 'on' });
    };

    if (manualComplete) {
      // complete() 的参数与 handler 内直接赋值（e.cancelled = true …）合并后再回写：
      // 两者是**同一个事件**的两条回写来源，后写的字段赋值优先（与 `event.on` 的规则一致）。
      let released = false;
      let releasedSnap: Record<string, unknown> = {};
      const complete = (result?: Record<string, unknown>) => {
        if (released) {                       // complete 只生效一次；重复调用（含 mods）不会生效
          reportAfterRelease(releasedSnap, 'complete-again', result);
          return;
        }
        released = true;
        release({ ...(result ?? {}), ...mutatedMods });
        releasedSnap = { ...mutatedMods };
      };
      try {
        const ret = (handler as ManualHandler<typeof eventType>)(wrapped, complete);
        if (released) reportAfterRelease(releasedSnap, 'after-complete');   // complete() 之后仍在同步段写字段
        if (_isThenable(ret)) {
          ret.then(() => { if (released) reportAfterRelease(releasedSnap, 'after-complete-async'); },
            () => { /* rejection 由回调包装统一上报 */ });
        }
      } catch (e) {
        release(); // 处理器同步抛错：立即释放（complete 幂等，重复调用无副作用）
        throw e;
      }
      return;
    }

    // ── 默认模式（event.on）：立即归还事件，**不等待** handler 返回的 Promise ──
    let result: unknown;
    let releaseSnap: Record<string, unknown> = {};
    try {
      result = (handler as OnHandler<typeof eventType>)(wrapped);
    } finally {
      // 回写合并：返回值（mods）与事件参数直接赋值（e.xxx = …）合并，**字段赋值优先**——
      // 与手动模式同一规则。返回 Promise 时同步段写入的字段照样生效（Promise 本身不展开）。
      // finally 保证处理器抛错时也释放事件。
      const mods: Record<string, unknown> = {
        ...(result && typeof result === 'object' ? result : {}),
        ...mutatedMods,
      };
      release(mods);
      releaseSnap = { ...mutatedMods };
    }
    if (_isThenable(result)) {
      // 事件已归还，但仍等 Promise 结束以**检测**之后的写法错误：
      // await 之后写事件字段、或 Promise resolve 出 mods 对象——都不会生效。
      result.then(
        (resolved) => reportAfterRelease(releaseSnap, 'promise', resolved),
        () => { /* rejection 由回调包装（init.js `_registerCallback`）统一上报 */ },
      );
    }
    // 把 Promise 交回回调包装以统一上报 rejection；事件已经归还，异步工作继续在后台跑。
    return result;
  }, { persistent: true });

  const gh = globalThis as any;
  if (!gh.__yeowEventHandlers) gh.__yeowEventHandlers = {};
  if (!gh.__yeowEventHandlers[eventType]) gh.__yeowEventHandlers[eventType] = [];
  gh.__yeowEventHandlers[eventType].push({ cbId, handler, manualComplete, watch });

  const payload: Record<string, unknown> = { pluginName, eventType, callbackId: String(cbId) };
  if (watch) payload.mode = 'watch';
  const ready: Promise<void> = post('event.subscribe', payload)
    .then(() => undefined)
    .catch((e) => { reportError(e); });
  const sub = (() => eventOff(eventType, handler as Function)) as EventSubscription;
  Object.defineProperty(sub, 'ready', { value: ready, enumerable: false });
  return sub;
}

/**
 * **监听**事件（默认方式）：运行时**等待** handler 处理完（`event.complete`）再继续派发。
 *
 * - handler 拿到的是**可写**事件对象：直接赋值（`e.cancelled = true`、`e.deathMessage = …`）
 *   或 `return { ... }` 的字段会在事件完成时被应用（同名字段以**直接赋值**为准）；
 * - handler 在**游戏线程的事件派发窗口**内执行——保持同步、别在里面做耗时的事；
 * - **handler 返回 Promise 时事件立即结束**：同步段写入的字段照样生效，`await` 之后的工作
 *   在后台继续（此后对事件对象的赋值不再生效）。需要"异步查完再决定"请用 {@link eventManual}。
 *
 * ```ts
 * eventOn('blockBreak', (e) => { if (e.block === 'minecraft:bedrock') e.cancelled = true; });
 * ```
 */
export function eventOn<K extends keyof EventMap>(eventType: K, handler: OnHandler<K>): EventSubscription;
export function eventOn(eventType: any, handler: any): EventSubscription {
  return _registerEvent(eventType, handler, false, false);
}

/**
 * **手动结束**事件（按需使用）：handler 收到 `(event, complete)`，由你决定何时归还事件。
 *
 * 适合"必须异步拿到结果才能决定"的场景（查数据库、等另一个插件/服务回复……）：
 * `complete(result?)` 的参数与 handler 内的字段赋值**合并**回写（同名字段以直接赋值为准）。
 * 注意事件桥会一直等 `complete()`——别把它攥在手里做无关的事。
 *
 * ```ts
 * eventManual('blockBreak', (e, complete) => {
 *   checkAsync((allowed) => { e.cancelled = !allowed; complete(); });
 * });
 * ```
 */
export function eventManual<K extends keyof EventMap>(eventType: K, handler: ManualHandler<K>): EventSubscription;
export function eventManual(eventType: any, handler: any): EventSubscription {
  return _registerEvent(eventType, handler, false, true);
}

/**
 * **订阅**事件（进阶、按需使用）：只读观察，**完全不阻塞**——运行时不等待它，也不应用任何回写。
 *
 * - handler 拿到的是**只读**事件对象（字段赋值不会生效，想改事件请用 {@link eventOn}）；
 * - 运行时投递后立即继续，观察者不会让游戏线程自旋，也不会拖到事件超时；
 * - 适合日志、统计、转发等"看过就算"的用途。
 *
 * ```ts
 * eventSubscribe('playerJoin', async (e) => log.info(`${await e.player.getName()} joined`));
 * ```
 */
export function eventSubscribe<K extends keyof EventMap>(eventType: K, handler: SubscribeHandler<K>): EventSubscription;
export function eventSubscribe(eventType: any, handler: any): EventSubscription {
  return _registerEvent(eventType, handler, true, false);
}

/** 退订：按 `(事件类型, handler)` 匹配（与注册时传入的是同一个函数引用）。 */
export function eventOff(eventType: string, handler: Function): void {
  const gh = globalThis as any;
  const entries = gh.__yeowEventHandlers?.[eventType];
  if (!entries) return;
  const idx = entries.findIndex((e: any) => e.handler === handler);
  if (idx !== -1) {
    const removed = entries.splice(idx, 1)[0];
    if (removed.cbId) _unregisterCallback(removed.cbId);
  }
  if (entries.length === 0) {
    delete gh.__yeowEventHandlers[eventType];
    void post('event.unsubscribe', {
      pluginName: __plugin?.name || 'unknown',
      eventType,
    }).catch(reportError);
  }
}

/**
 * 事件命名空间：`event.on` / `event.manual` / `event.subscribe` / `event.off`。
 *
 * 与顶层导出（{@link eventOn} / {@link eventManual} / {@link eventSubscribe} / {@link eventOff}）
 * 是**同一个函数**，两种写法等价。
 */
export const event = {
  on: eventOn,
  manual: eventManual,
  subscribe: eventSubscribe,
  off: eventOff,
};
