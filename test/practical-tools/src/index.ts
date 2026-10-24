/**
 * practical-tools —— Yeow 实用工具插件（0.9.0 / `yeow-api` 直接指向源码）
 *
 * 命令
 *   /rtp [最小距离] [最大距离]   随机传送到远处安全落点（默认 500–2500，夹在 16–10000）
 *   /back                        回到上一次传送 / 死亡的位置
 *   /sethome [名字]              设置家（默认 `home`，默认上限 5 个）
 *   /home [名字]                 回家
 *   /delhome [名字]              删除家
 *   /homes                       列出所有家
 *   /heal [玩家]                 治疗自己或他人（他人需要权限）
 *
 * 连锁挖矿
 *   潜行破坏原木 / 矿石（或拥有 `practical.chainmine` 权限）时，连锁破坏相连的同类方块，
 *   单次最多 24 个；连锁产生的破坏不会再触发连锁（防递归）。
 *
 * 数据
 *   全部存玩家 PDC：`back`（上一次位置）、`home:<名字>`（家）。裸 key 由运行时按插件名加命名空间。
 */
import {
  Block,
  Location,
  Player,
  World,
  eventOn,
  log,
  pdcGetAll,
  registerCommand,
} from 'yeow-api';
import type { CommandPayload } from 'yeow-api';

// ── 常量 ────────────────────────────────────────────────────────────

const HOME_PREFIX = 'home:';
const DEFAULT_HOME = 'home';
const MAX_HOMES = 5;
const CHAIN_MAX = 24;
const RTP_TRIES = 16;

/** `{x,y,z,yaw,pitch,world}`——PDC 里存的结构（纯 JSON）。 */
interface StoredLocation {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  world: string;
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0], [-1, 0, 0],
  [0, 1, 0], [0, -1, 0],
  [0, 0, 1], [0, 0, -1],
];

// ── 小工具 ──────────────────────────────────────────────────────────

/** 命令发送者里的玩家；控制台返回 null（命令里给出提示）。 */
function senderPlayer(payload: CommandPayload): Player | null {
  return payload.sender === 'CONSOLE' ? null : payload.sender;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function parseNumber(raw: string | undefined, fallback: number): number {
  const n = raw === undefined ? NaN : Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** 家名：小写、只留 `[a-z0-9_-]`，空则回落 `home`。 */
function homeName(raw: string | undefined): string {
  const cleaned = (raw ?? DEFAULT_HOME).toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 24) : DEFAULT_HOME;
}

function toStored(loc: Location, world: string): StoredLocation {
  return {
    x: loc.x,
    y: loc.y,
    z: loc.z,
    yaw: loc.yaw ?? 0,
    pitch: loc.pitch ?? 0,
    world,
  };
}

function toLocation(s: StoredLocation): Location {
  return new Location(s.x, s.y, s.z, s.yaw ?? 0, s.pitch ?? 0, s.world);
}

async function worldOf(player: Player): Promise<string> {
  const loc = await player.getLocation();
  return loc?.world ?? (await player.getWorld());
}

/** 记录 `/back` 的目标（传送/死亡前调用）。 */
async function rememberBack(player: Player): Promise<void> {
  const loc = await player.getLocation();
  if (!loc) return;
  await player.setPdc('back', toStored(loc, loc.world ?? (await player.getWorld())));
}

/** 传送到目标，并把当前位置写进 `/back`。 */
async function teleportKeepingBack(player: Player, target: Location): Promise<void> {
  await rememberBack(player);
  await player.teleport(target);
}

/** 该类型是否算「可连锁」：原木/菌柄/矿石/远古残骸。 */
function chainable(type: string): boolean {
  return (
    /(_log|_wood|_stem|_hyphae)$/.test(type) ||
    /_ore$/.test(type) ||
    type === 'minecraft:ancient_debris'
  );
}

/** 家列表（PDC 键去掉 `home:` 前缀）。 */
async function homeNames(player: Player): Promise<string[]> {
  const all = await pdcGetAll(player.uuid);
  return Object.keys(all)
    .filter((k) => k.startsWith(HOME_PREFIX))
    .map((k) => k.slice(HOME_PREFIX.length))
    .sort();
}

/**
 * 在 (x, z) 附近找一个「脚下实心 + 两格空气」的落点。
 * 从高度图上方往下探几格，避开液体；找不到返回 null。
 */
async function findStandable(world: World, x: number, z: number): Promise<number | null> {
  const top = await world.getHighestBlockY(x, z);
  for (let dy = 2; dy >= -4; dy--) {
    const y = top + dy;
    const ground = await world.getBlock(x, y - 1, z);
    const feet = await world.getBlock(x, y, z);
    const head = await world.getBlock(x, y + 1, z);
    if (!ground || !feet || !head) continue;
    if (!(await ground.isSolid())) continue;
    if (!(await feet.isAir()) || !(await head.isAir())) continue;
    if (/water|lava|fire|magma/.test(ground.type)) continue;
    return y;
  }
  return null;
}

// ── /rtp ───────────────────────────────────────────────────────────

registerCommand('rtp', {
  description: '随机传送到远处安全位置',
  usage: '/rtp [最小距离] [最大距离]',
  permission: { node: 'practical.rtp', default: 'all' },
  executor: async (payload) => {
    const player = senderPlayer(payload);
    if (!player) return;
    const from = await player.getLocation();
    if (!from) {
      await player.sendMessage('<red>拿不到你的位置');
      return;
    }
    const min = clamp(parseNumber(payload.args[0], 500), 16, 8000);
    const max = clamp(parseNumber(payload.args[1], Math.max(min + 400, 2500)), min + 16, 10000);
    const worldName = from.world ?? (await player.getWorld());
    const world = await World.get(worldName);
    if (!world) {
      await player.sendMessage(`<red>世界不可用：${worldName}`);
      return;
    }
    await player.sendMessage(`<gray>正在寻找落点（${min}–${max} 格）…`);
    for (let i = 0; i < RTP_TRIES; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = min + Math.random() * (max - min);
      const x = Math.floor(from.x + Math.cos(angle) * dist);
      const z = Math.floor(from.z + Math.sin(angle) * dist);
      const y = await findStandable(world, x, z);
      if (y === null) continue;
      await teleportKeepingBack(
        player,
        new Location(x + 0.5, y, z + 0.5, from.yaw, from.pitch, worldName),
      );
      await player.sendMessage(
        `<green>已传送：<white>${x} ${y} ${z}</white>（${Math.round(dist)} 格）<gray>用 /back 返回`,
      );
      return;
    }
    await player.sendMessage('<red>没找到安全落点，换个范围再试');
  },
});

// ── /back ──────────────────────────────────────────────────────────

registerCommand('back', {
  description: '回到上一次传送或死亡的位置',
  usage: '/back',
  permission: { node: 'practical.back', default: 'all' },
  executor: async (payload) => {
    const player = senderPlayer(payload);
    if (!player) return;
    const stored = await player.getPdc<StoredLocation>('back');
    if (!stored) {
      await player.sendMessage('<red>没有可返回的位置');
      return;
    }
    await player.teleport(toLocation(stored));
    await player.sendMessage('<green>已返回上一次的位置');
  },
});

// ── /sethome /home /delhome /homes ─────────────────────────────────

registerCommand('sethome', {
  description: '设置家',
  usage: '/sethome [名字]',
  permission: { node: 'practical.sethome', default: 'all' },
  executor: async (payload) => {
    const player = senderPlayer(payload);
    if (!player) return;
    const name = homeName(payload.args[0]);
    const loc = await player.getLocation();
    if (!loc) {
      await player.sendMessage('<red>拿不到你的位置');
      return;
    }
    if (!(await player.hasPdc(HOME_PREFIX + name))) {
      const names = await homeNames(player);
      if (names.length >= MAX_HOMES && !(await player.hasPermission('practical.homes.unlimited'))) {
        await player.sendMessage(
          `<red>家数量已达上限（${MAX_HOMES}），先 /delhome 删一个`,
        );
        return;
      }
    }
    await player.setPdc(HOME_PREFIX + name, toStored(loc, loc.world ?? (await player.getWorld())));
    await player.sendMessage(`<green>已设置家 <white>${name}</white>`);
  },
});

registerCommand('home', {
  description: '回家',
  usage: '/home [名字]',
  permission: { node: 'practical.home', default: 'all' },
  executor: async (payload) => {
    const player = senderPlayer(payload);
    if (!player) return;
    const name = homeName(payload.args[0]);
    const stored = await player.getPdc<StoredLocation>(HOME_PREFIX + name);
    if (!stored) {
      await player.sendMessage(`<red>没有叫 <white>${name}</white> 的家（用 /sethome 设置）`);
      return;
    }
    await teleportKeepingBack(player, toLocation(stored));
    await player.sendMessage(`<green>已回到家 <white>${name}</white>`);
  },
});

registerCommand('delhome', {
  description: '删除家',
  usage: '/delhome [名字]',
  permission: { node: 'practical.delhome', default: 'all' },
  executor: async (payload) => {
    const player = senderPlayer(payload);
    if (!player) return;
    const name = homeName(payload.args[0]);
    if (!(await player.hasPdc(HOME_PREFIX + name))) {
      await player.sendMessage(`<red>没有叫 <white>${name}</white> 的家`);
      return;
    }
    await player.removePdc(HOME_PREFIX + name);
    await player.sendMessage(`<green>已删除家 <white>${name}</white>`);
  },
});

registerCommand('homes', {
  description: '列出所有家',
  usage: '/homes',
  permission: { node: 'practical.homes', default: 'all' },
  executor: async (payload) => {
    const player = senderPlayer(payload);
    if (!player) return;
    const names = await homeNames(player);
    if (names.length === 0) {
      await player.sendMessage('<gray>还没有家，用 /sethome 设置一个');
      return;
    }
    await player.sendMessage(`<gray>你的家（${names.length}/${MAX_HOMES}）：<white>${names.join('</white>, <white>')}`);
  },
});

// ── /heal ──────────────────────────────────────────────────────────

registerCommand('heal', {
  description: '治疗自己或指定玩家',
  usage: '/heal [玩家]',
  permission: { node: 'practical.heal', default: 'all' },
  executor: async (payload) => {
    const self = senderPlayer(payload);
    const who = payload.args[0];
    let target: Player | null = self;
    if (who) {
      target = await Player.get(who);
      if (!target) {
        await self?.sendMessage(`<red>玩家不在线：${who}`);
        return;
      }
      if (self && target.uuid !== self.uuid && !(await self.hasPermission('practical.heal.others'))) {
        await self.sendMessage('<red>你没有治疗其他玩家的权限');
        return;
      }
    }
    if (!target) return;
    const max = await target.getMaxHealth();
    await target.setHealth(max);
    await target.setFood(20);
    const name = await target.getName();
    await target.sendMessage(`<green>已回满生命与饱食度`);
    if (self && self.uuid !== target.uuid) {
      await self.sendMessage(`<green>已治疗 <white>${name}</white>`);
    }
  },
});

// ── 连锁挖矿 ───────────────────────────────────────────────────────

/** 正在连锁的玩家（防 breakNaturally 触发的事件递归）。 */
const chaining = new Set<string>();

eventOn('blockBreak', async (event) => {
  const player = event.player;
  if (!player) return;
  if (chaining.has(player.uuid)) return;
  if (!chainable(event.block)) return;
  const allowed = (await player.isSneaking()) || (await player.hasPermission('practical.chainmine'));
  if (!allowed) return;
  const worldName = event.location.world ?? (await worldOf(player));
  const world = await World.get(worldName);
  if (!world) return;

  chaining.add(player.uuid);
  let broken = 0;
  try {
    const seen = new Set<string>();
    const queue: Array<{ x: number; y: number; z: number }> = [
      { x: event.location.x, y: event.location.y, z: event.location.z },
    ];
    seen.add(`${event.location.x},${event.location.y},${event.location.z}`);
    while (queue.length > 0 && broken < CHAIN_MAX) {
      const cur = queue.shift();
      if (!cur) break;
      for (const [dx, dy, dz] of DIRS) {
        if (broken >= CHAIN_MAX) break;
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        const nz = cur.z + dz;
        const key = `${nx},${ny},${nz}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const block = await world.getBlock(nx, ny, nz);
        if (!block || block.type !== event.block) continue;
        await block.breakNaturally();
        broken++;
        queue.push({ x: nx, y: ny, z: nz });
      }
    }
  } finally {
    chaining.delete(player.uuid);
  }
  if (broken > 0) {
    await player.sendMessage(`<gray>连锁挖掘：<white>${broken}</white> 个方块`);
  }
});

// ── 死亡点进 /back ─────────────────────────────────────────────────

eventOn('playerDeath', async (event) => {
  const player = event.player;
  if (!player) return;
  // 死亡瞬间玩家实体可能已处于「待重生」状态：取位置失败是正常竞态，降级为告警即可
  try {
    const loc = await player.getLocation();
    if (!loc) return;
    await player.setPdc('back', toStored(loc, loc.world ?? (await worldOf(player))));
  } catch (e) {
    log.warn('记录死亡点失败（玩家实体状态已变化）：' + (e instanceof Error ? e.message : String(e)));
  }
});

// ── 加载提示 ───────────────────────────────────────────────────────

log.info(
  'practical-tools 已加载：/rtp /back /sethome /home /delhome /homes /heal · 连锁挖矿（潜行破坏原木/矿石）',
);
