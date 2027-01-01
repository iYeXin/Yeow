import {
  Entity, LivingEntity, Location, Player, World, broadcast, dispatchCommand, eventOn, eventSubscribe, getEnv,
  getMaxPlayers, getMotd, getVersion, material, onPermissionCheck, registerCommand, registerPermission, supports,
} from 'yeow-api';
import type { EntityDamageEvent, EntityDeathEvent, PlayerChatEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import { emit } from '../lib/report.js';
import { sleep, waitFor } from '../lib/wait.js';
import { groundY } from '../lib/terrain.js';
import type { Suite } from '../lib/suite.js';

/**
 * 核心规范（Core）一致性套件 —— 只使用 **Core 档**任务/事件/值域/文本子集。
 *
 * 这是「新平台接入」的最小验收面：通过本套件即可宣告实现 Core 档。
 * 断言不得依赖标准/扩展条目（不要用 scoreboard、bossbar、自定义 Inventory、
 * snap、chunk、recipe、setPlayerListName 等）。
 *
 * 覆盖：协议基础（env/spec/supports）、server/player/world/entity/material/
 * inventory/pdc 核心任务、核心值域（注册键/枚举/颜色名/Message 对象）、
 * 核心 MiniMessage 子集发送（只验不抛错）、核心事件 entityDamage（含取消）/entityDeath/
 * playerChat（改写 + 取消，客户端协同）。
 */
export const coreSuite: Suite = {
  name: 'core',
  needsPlayer: true,

  async run({ rec }) {
    const env = getEnv();
    rec.check('core.env.spec', () => {
      if (!env.spec || !['none', 'core', 'standard', 'extension'].includes(env.spec.level)) {
        throw new Error(`env.spec.level missing/invalid: ${JSON.stringify(env.spec)}`);
      }
      if (env.spec.level === 'none') throw new Error('runtime spec.level is none');
      if (!env.capabilities || typeof env.capabilities.tasks !== 'object') throw new Error('env.capabilities missing');
      const before = supports('task:server.getVersion');
      if (before === 'none') throw new Error('supports(task:server.getVersion) = none');
      if (supports('task:e2e.core.does.not.exist') !== 'none') throw new Error('unknown task must be none');
      if (supports('event:coreNoSuchEvent') !== 'none') throw new Error('unknown event must be none');
      return `level=${env.spec.level} server.getVersion=${before}`;
    });

    await rec.checkAsync('core.server', async () => {
      const version = await getVersion();
      const max = await getMaxPlayers();
      const motd = await getMotd();
      if (typeof version !== 'string' || !version) throw new Error('server.getVersion empty');
      if (typeof max !== 'number' || max <= 0) throw new Error('server.getMaxPlayers invalid');
      if (typeof motd !== 'string') throw new Error('server.getMotd not string');
      await broadcast('Yeow core suite: broadcast probe');
      return `version=${version} max=${max}`;
    });

    await rec.checkAsync('core.material', async () => {
      if (!(await material.isAir('minecraft:air'))) throw new Error('air not air');
      if (await material.isAir('minecraft:stone')) throw new Error('stone is air');
      if (!(await material.isSolid('minecraft:stone'))) throw new Error('stone not solid');
      const dur = await material.getMaxDurability('minecraft:diamond_pickaxe');
      if (typeof dur !== 'number' || dur <= 0) throw new Error(`getMaxDurability = ${dur}`);
      return `air=ok solid=ok pickaxe durability=${dur}`;
    });

    // 核心文本：MiniMessage 子集 + Message 对象 {text}；只验证任务成功，不假设渲染效果
    await rec.checkAsync('core.text', async () => {
      await broadcast('<bold>Yeow</bold> <#ff8800>core</#ff8800> <gradient:red:blue>degrade</gradient> <not-a-real-tag>plain</not-a-real-tag>');
      await broadcast({ text: 'Yeow core text fallback' });
      return 'sent MiniMessage subset + Message {text}';
    });

    // 协议层 / 消息通道（全部 Core）：log 通道
    await rec.checkAsync('core.log', async () => {
      console.log('Yeow core suite: console.log probe');
      return 'console.log accepted';
    });

    // ── 控制帧（Core）：command.register + command.dispatch ─────────────────
    await rec.checkAsync('core.command.control', async () => {
      let seen: { label?: string; args?: string[]; sender?: string } | null = null;
      await registerCommand('e2ecorecmd', {
        description: 'core suite control-frame command',
        usage: '/e2ecorecmd <arg>',
        executor: (payload) => {
          seen = { label: payload.label, args: payload.args as string[], sender: typeof payload.sender === 'string' ? payload.sender : 'PLAYER' };
        },
      });
      const sent = await dispatchCommand('e2ecorecmd hello world');
      if (sent !== true) throw new Error(`command.dispatch returned ${String(sent)}`);
      const arrived = await waitFor(() => seen !== null, 3000);
      if (!arrived || !seen) throw new Error('command executor was not called');
      const s = seen as { label?: string; args?: string[]; sender?: string };
      if (s.label !== 'e2ecorecmd') throw new Error(`label = ${String(s.label)}`);
      if (s.args?.[0] !== 'hello' || s.args?.[1] !== 'world') throw new Error(`args = ${JSON.stringify(s.args)}`);
      return `command.register + command.dispatch ok (sender=${s.sender})`;
    });

    await rec.checkAsync('core.world', async () => {
      const worlds = await World.getAll();
      if (!worlds.length) throw new Error('world.getAll returned no worlds');
      const w = worlds[0];
      const time0 = await w.getTime();
      if (typeof time0 !== 'number') throw new Error('world.getTime not number');
      const storm = await w.getStorm();
      if (typeof storm !== 'boolean') throw new Error('world.getStorm not boolean');
      const thundering = await w.getThundering();
      if (typeof thundering !== 'boolean') throw new Error('world.getThundering not boolean');
      const diff = await w.getDifficulty();
      if (typeof diff !== 'string' || !diff) throw new Error('world.getDifficulty empty');
      const envName = await w.getEnvironment();
      if (typeof envName !== 'string' || !envName) throw new Error('world.getEnvironment empty');
      const seed = await w.getSeed();
      if (typeof seed !== 'number') throw new Error('world.getSeed not number');
      const spawn = await w.getSpawnLocation();
      if (!spawn || typeof spawn.x !== 'number') throw new Error('world.getSpawnLocation invalid');
      const players = await w.getPlayers();
      if (!Array.isArray(players)) throw new Error('world.getPlayers not array');

      // 方块读写 + 核心值域（注册键）往返 + 光照 + 群系 + 最高方块
      const x = 0, z = 0;
      const top = await w.getHighestBlockY(x, z);
      if (typeof top !== 'number') throw new Error('world.getHighestBlockY not number');
      const y = Math.max(top + 5, 100);
      await w.setBlock(x, y, z, 'minecraft:stone');
      const block = await w.getBlock(x, y, z);
      if (!block || block.type !== 'minecraft:stone') throw new Error(`setBlock/getBlock mismatch: ${JSON.stringify(block)}`);
      if (await block.isAir()) throw new Error('stone reported as air');
      const light = await w.getBlockLightLevel(x, y, z);
      if (typeof light !== 'number' || light < 0 || light > 15) throw new Error(`getBlockLightLevel=${light}`);
      const sky = await w.getSkyLightLevel(x, y, z);
      if (typeof sky !== 'number' || sky < 0 || sky > 15) throw new Error(`getSkyLightLevel=${sky}`);
      const biome = await w.getBiome(x, y, z);
      if (typeof biome !== 'string' || !biome.includes(':')) throw new Error(`getBiome=${biome}`);

      // 时间/天气/难度/出生点可写任务往返（恢复原值）
      await w.setTime(time0 + 1000);
      if (typeof (await w.getTime()) !== 'number') throw new Error('world.getTime after set failed');
      await w.setTime(time0);
      await w.setStorm(storm);
      await w.setThundering(thundering);
      await w.setDifficulty(diff);
      await w.setSpawnLocation(spawn);
      // 游戏规则：输出规范化 camelCase；入参兼容历史别名（doDaylightCycle 在所有受支持版本都应可解析）
      const rules = await w.getGameRules();
      if (!Array.isArray(rules) || !rules.includes('keepInventory')) throw new Error(`getGameRules missing keepInventory: ${JSON.stringify(rules?.slice(0, 5))}`);
      const underscore = rules.find((r) => r.includes('_'));
      if (underscore) throw new Error(`game rule output not camelCase: ${underscore}`);
      const legacyRule = await w.getGameRule('doDaylightCycle');
      if (legacyRule === null || legacyRule === undefined) throw new Error('historical game rule alias doDaylightCycle was not accepted');
      return `world=${w.name} env=${envName} diff=${diff} top=${top} light=${light}/${sky} biome=${biome}`;
    });
  },

  async onJoin({ rec }) {
    const p = state.player;
    if (!p) throw new Error('core: player not available');
    const wName = (await p.getWorld()) as string;
    const w = await World.get(wName);
    if (!w) throw new Error(`player world not found: ${wName}`);
    const playerLoc = await p.getLocation();
    if (!playerLoc) throw new Error('player.getLocation returned null');

    // ── 控制帧（Core）：permission.register + permission.subscribeCheck/complete ──
    await rec.checkAsync('core.permission.control', async () => {
      await registerPermission({ node: 'yeow.core.probe.permission', default: 'all' });
      const sub = onPermissionCheck((check) => {
        if (check.node === 'yeow.core.probe.allowed') return { allowed: true };
        return undefined;
      });
      await sub.ready;
      try {
        // Folia 的 permission.subscribeCheck 在 region 线程异步落地；subscribe 返回后第一次
        // hasPermission 可能仍走 Bukkit 回退（CI 慢机更容易命中），给订阅一个短暂生效窗口。
        let allowed = await p.hasPermission('yeow.core.probe.allowed');
        for (let i = 0; i < 20 && allowed !== true; i++) {
          await sleep(50);
          allowed = await p.hasPermission('yeow.core.probe.allowed');
        }
        if (allowed !== true) throw new Error(`permission check handler result not applied: ${String(allowed)}`);
        return 'permission.register + onPermissionCheck(complete) ok';
      } finally {
        try { sub(); } catch { /* ignore */ }
      }
    });

    // ── 核心文本（定向消息）──────────────────────────────────────────
    await rec.checkAsync('core.text.message', async () => {
      await p.sendMessage('<bold>Yeow</bold> <#ff8800>core</#ff8800> <gradient:red:blue>degrade</gradient> <not-a-real-tag>plain</not-a-real-tag>');
      await p.sendMessage({ text: 'Yeow core text fallback' } as unknown as string);
      await p.sendActionBar('<green>core action bar</green>');
      await p.sendTitle('<gold>core title</gold>', '<gray>core subtitle</gray>');
      await p.sendTabHeader('<yellow>core header</yellow>', '<yellow>core footer</yellow>');
      return 'MiniMessage subset + Message {text} accepted by text tasks';
    });

    await rec.checkAsync('core.player.read', async () => {
      const name = await p.getName();
      if (typeof name !== 'string' || !name) throw new Error('player.getName');
      const all = await Player.getAll();
      if (!Array.isArray(all) || !all.some((x) => x.uuid === p.uuid)) throw new Error('player.getAll missing self');
      const found = await Player.get(p.uuid);
      if (!found || found.uuid !== p.uuid) throw new Error('player.get(uuid) failed');
      const foundByName = await Player.get(name);
      if (!foundByName || foundByName.uuid !== p.uuid) throw new Error('player.get(name) failed');
      if ((await p.isOnline()) !== true) throw new Error('player.isOnline != true');
      const loc = await p.getLocation();
      if (!loc || typeof loc.x !== 'number' || typeof loc.y !== 'number' || typeof loc.z !== 'number') throw new Error('getLocation invalid');
      const world = await p.getWorld();
      if (typeof world !== 'string' || !world) throw new Error('getWorld empty');
      const ping = await p.getPing();
      if (typeof ping !== 'number') throw new Error('getPing not number');
      if (typeof (await p.isSneaking()) !== 'boolean') throw new Error('isSneaking not boolean');
      if (typeof (await p.isSprinting()) !== 'boolean') throw new Error('isSprinting not boolean');
      for (const perm of ['yeow.core.probe.permission', 'yeow.core.probe.other']) {
        if (typeof (await p.hasPermission(perm)) !== 'boolean') throw new Error(`hasPermission(${perm}) not boolean`);
      }
      const players = await w.getPlayers();
      if (!players.includes(p.uuid)) throw new Error(`world.getPlayers did not include the player (${JSON.stringify(players)})`);
      return `name=${name} ping=${ping} world=${world}`;
    });

    await rec.checkAsync('core.player.mutate', async () => {
      const health0 = await p.getHealth();
      await p.setHealth(17);
      const health = await p.getHealth();
      if (Math.abs(health - 17) > 0.01) throw new Error(`setHealth(17) → ${health}`);
      await p.setHealth(health0);

      const food0 = await p.getFood();
      await p.setFood(18);
      if ((await p.getFood()) !== 18) throw new Error('setFood(18) did not round-trip');
      await p.setFood(food0);

      const level0 = await p.getLevel();
      await p.setLevel(7);
      if ((await p.getLevel()) !== 7) throw new Error('setLevel(7) did not round-trip');
      await p.setLevel(level0);

      const exp0 = await p.getExp();
      await p.setExp(0.5);
      const exp = await p.getExp();
      if (Math.abs(exp - 0.5) > 0.01) throw new Error(`setExp(0.5) → ${exp}`);
      await p.setExp(exp0);

      const gm0 = await p.getGamemode();
      if (typeof gm0 !== 'string') throw new Error('getGamemode not string');
      await p.setGamemode('survival');
      if ((await p.getGamemode()) !== 'survival') throw new Error('setGamemode(survival) failed');
      await p.setGamemode(gm0);

      const dn0 = await p.getDisplayName();
      await p.setDisplayName('YeowCoreProbe');
      const dn = await p.getDisplayName();
      if (dn !== 'YeowCoreProbe') throw new Error(`getDisplayName → ${dn}`);
      await p.setDisplayName(dn0);

      const main0 = await p.getItemInMainHand();
      const off0 = await p.getItemInOffHand();
      await p.setItemInMainHand({ type: 'minecraft:diamond_pickaxe', amount: 1 });
      const main = await p.getItemInMainHand();
      if (main?.type !== 'minecraft:diamond_pickaxe') throw new Error(`main hand → ${JSON.stringify(main)}`);
      await p.setItemInOffHand({ type: 'minecraft:shield', amount: 1 });
      const off = await p.getItemInOffHand();
      if (off?.type !== 'minecraft:shield') throw new Error(`off hand → ${JSON.stringify(off)}`);
      await p.setItemInMainHand(main0);
      await p.setItemInOffHand(off0);
      return 'health/food/level/exp/gamemode/displayName/hand round-trips ok';
    });

    await rec.checkAsync('core.inventory.player', async () => {
      const inv = p.inventory;
      const type = await inv.getType();
      if (type !== 'PLAYER') throw new Error(`inventory.getType = ${type}`);
      const size = await inv.getSize();
      if (typeof size !== 'number' || size <= 0) throw new Error(`inventory.getSize = ${size}`);
      const slot0 = await inv.getItem(0);
      const contents = await inv.getContents();
      if (!Array.isArray(contents) || contents.length !== size) throw new Error('getContents length != size');
      await inv.setItem(0, { type: 'minecraft:diamond', amount: 3 });
      const got = await inv.getItem(0);
      if (got?.type !== 'minecraft:diamond' || got?.amount !== 3) throw new Error(`setItem/getItem → ${JSON.stringify(got)}`);
      if (typeof (await inv.addItem({ type: 'minecraft:diamond', amount: 2 })) !== 'number') throw new Error('addItem not number');
      if (typeof (await inv.removeItem({ type: 'minecraft:diamond', amount: 5 })) !== 'number') throw new Error('removeItem not number');
      await inv.clear(0);
      if ((await inv.getItem(0)) !== null) throw new Error('clear(0) did not empty slot');
      await inv.setItem(0, slot0);
      return `size=${size} type=${type} set/clear/add/remove ok`;
    });

    await rec.checkAsync('core.pdc', async () => {
      await p.removePdc('yeow_core_probe');
      await p.setPdc('yeow_core_probe', { n: 1, nested: { ok: true }, list: [1, 'a'] });
      if ((await p.hasPdc('yeow_core_probe')) !== true) throw new Error('pdc.has false after set');
      const val = await p.getPdc<{ n?: number; list?: unknown[] }>('yeow_core_probe');
      if (!val || val.n !== 1 || val.list?.[1] !== 'a') throw new Error(`pdc.get → ${JSON.stringify(val)}`);
      const keys = await p.keysPdc();
      if (!Array.isArray(keys) || !keys.some((k) => String(k).endsWith('yeow_core_probe'))) throw new Error(`pdc.keys → ${JSON.stringify(keys)}`);
      await p.removePdc('yeow_core_probe');
      if (await p.hasPdc('yeow_core_probe')) throw new Error('pdc key still present after remove');
      return 'set/has/get/keys/remove ok';
    });

    // ── 实体 + 事件（核心事件 entityDamage 取消 / entityDeath）────────────
    const spot = { x: Math.floor(playerLoc.x) + 4, z: Math.floor(playerLoc.z) + 4 };
    const ground = await groundY(w, spot.x, spot.z);
    const uuid = await w.spawnEntity('minecraft:pig', spot.x + 0.5, ground + 1, spot.z + 0.5);
    if (!uuid) throw new Error('spawnEntity returned null');
    const pig = new LivingEntity(uuid);

    let damageEvent: Partial<EntityDamageEvent> | null = null;
    let deathEvent: Partial<EntityDeathEvent> | null = null;
    let cancelProbe = false;

    const dmgSub = eventOn('entityDamage', (e) => {
      if (e.entity !== uuid) return;
      damageEvent = { entity: e.entity, damage: e.damage, cause: e.cause, entityType: e.entityType };
      if (cancelProbe) e.cancelled = true;
    });
    const deathSub = eventSubscribe('entityDeath', (e) => {
      if (e.entity === uuid) deathEvent = { entity: e.entity, entityType: e.entityType, entityName: e.entityName };
    });
    await Promise.all([dmgSub.ready, deathSub.ready]);

    await rec.checkAsync('core.entity', async () => {
      const found = await Entity.get(uuid);
      if (!found || found.uuid !== uuid) throw new Error('entity.get failed');
      const type = await found.getType();
      if (type !== 'minecraft:pig') throw new Error(`getType = ${type}`);
      const name = await found.getName();
      if (typeof name !== 'string' || !name) throw new Error('getName empty');
      const world = await found.getWorld();
      if (typeof world !== 'string' || !world) throw new Error('getWorld empty');
      const loc = await found.getLocation();
      if (!loc || typeof loc.x !== 'number') throw new Error('getLocation invalid');
      await found.setCustomName('YeowCorePig');
      const custom = await found.getCustomName();
      if (custom !== 'YeowCorePig') throw new Error(`getCustomName = ${custom}`);
      const health0 = await pig.getHealth();
      const max = await pig.getMaxHealth();
      if (typeof health0 !== 'number' || typeof max !== 'number' || max <= 0) throw new Error('health/maxHealth invalid');
      await pig.setVelocity({ x: 0.1, y: 0.2, z: -0.1 });
      const vel = await pig.getVelocity();
      if (!vel || typeof vel.x !== 'number') throw new Error('getVelocity invalid');

      // 取消语义（Core 合同）：打断这一次伤害后生命值不变
      cancelProbe = true;
      const before = await pig.getHealth();
      await pig.damage(4);
      const afterCancel = await pig.getHealth();
      cancelProbe = false;
      if (Math.abs(afterCancel - before) > 0.01) throw new Error(`cancelled damage still applied: ${before} → ${afterCancel}`);
      if (!damageEvent || damageEvent.entity !== uuid) throw new Error('entityDamage event missing payload');
      if (!String(damageEvent.entityType).includes('pig')) throw new Error('entityDamage.entityType wrong');
      if (typeof damageEvent.cause !== 'string') throw new Error('entityDamage.cause missing');

      // 非取消：正常伤害生效
      await pig.damage(2);
      const afterDamage = await pig.getHealth();
      if (!(afterDamage < before)) throw new Error(`damage did not reduce health: ${before} → ${afterDamage}`);

      // 传送 / 致死 / 死亡事件
      const here = { x: loc.x, y: loc.y, z: loc.z };
      await pig.teleport(new Location(here.x + 1, here.y, here.z, loc.yaw ?? 0, loc.pitch ?? 0, world as string));
      const loc2 = await pig.getLocation();
      if (!loc2 || Math.abs(loc2.x - (here.x + 1)) > 1.5) throw new Error(`teleport not reflected: ${here.x} → ${loc2?.x}`);
      await pig.damage(1000);
      const sawDeath = await waitFor(() => deathEvent !== null, 3000);
      if (!sawDeath) throw new Error('entityDeath event not delivered after lethal damage');
      if (deathEvent!.entity !== uuid) throw new Error('entityDeath.entity mismatch');
      dashSubCleanup([dmgSub, deathSub]);
      if (await Entity.get(uuid)) {
        await pig.remove();
      }
      return `pig uuid=${uuid} cancel/damage/health/teleport/death ok`;
    });

    await rec.checkAsync('core.event.block', async () => {
      const x = Math.floor(playerLoc.x) - 4;
      const z = Math.floor(playerLoc.z) - 4;
      const gy = await groundY(w, x, z);
      const y = gy + 3;
      await w.setBlock(x, y, z, 'minecraft:stone');
      const b = await w.getBlock(x, y, z);
      if (!b) throw new Error('block missing');
      await b.breakNaturally();
      const after = await w.getBlock(x, y, z);
      if (after && after.type !== 'minecraft:air') throw new Error(`breakNaturally left ${after.type}`);
      return 'block.breakNaturally ok';
    });

    // ── 核心事件：playerQuit（假客户端断开时触发）──────────────────────
    const quitSub = eventSubscribe('playerQuit', () => {
      if (state.observed.coreQuit) return;
      state.observed.coreQuit = true;
      rec.pass('core.player.quit', 'playerQuit delivered on disconnect');
    });
    await quitSub.ready;

    // ── 核心文本：MiniMessage 核心子集必须被解析（客户端协同断言不得收到原始标签）──
    await broadcast('<bold>E2E-CORE-TEXT</bold> <#ff8800>color</#ff8800>');

    // ── playerChat（改写 + 取消）：客户端协同见 interactions.mjs（suite=core）────
    const chatSub = eventOn('playerChat', (e: PlayerChatEvent) => {
      if (typeof e.message === 'string' && e.message.includes('E2E-CORE-REWRITE')) {
        e.message = e.message.replace('E2E-CORE-REWRITE', 'E2E-CORE-REWRITTEN');
        state.observed.coreChatRewrite = true;
        emit(state.ep, 'coreChatRewrite', { message: e.message });
      } else if (typeof e.message === 'string' && e.message.includes('E2E-CORE-CANCEL')) {
        e.cancelled = true;
        state.observed.coreChatCancel = true;
        emit(state.ep, 'coreChatCancel', { message: e.message });
      }
    });
    await chatSub.ready;
  },

  finalize({ rec }) {
    rec.check('core.chat.rewrite-handled', () => {
      if (!state.observed.coreChatRewrite) throw new Error('playerChat rewrite handler never ran (client core-chat-rewrite did not reach the plugin)');
      return 'rewrite marker handled';
    });
    rec.check('core.chat.cancel-handled', () => {
      if (!state.observed.coreChatCancel) throw new Error('playerChat cancel handler never ran (client core-chat-cancel did not reach the plugin)');
      return 'cancel marker handled';
    });
    rec.requireRecorded('core.player.quit', 'playerQuit was not delivered when the fake client disconnected');
  },
};

/** 清理事件订阅（忽略退订错误）。 */
function dashSubCleanup(subs: Array<() => void>): void {
  for (const off of subs) {
    try { off(); } catch { /* ignore */ }
  }
}
