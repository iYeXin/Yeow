import { eventManual, eventSubscribe, LivingEntity, Location, World } from 'yeow-api';
import type { PlayerMoveEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import { emit } from '../lib/report.js';
import { sleep, tickScaledMs, tpsText, waitAdaptive, waitAdaptiveAsync, waitForAsync } from '../lib/wait.js';
import { groundY, safeStand, spawnBlockText } from '../lib/terrain.js';
import type { Suite } from '../lib/suite.js';
// 生成点：紧邻玩家（处于 entity-ticking 区块，`entity.get` 可查到；y=-59 为地面高度）。
// 用**被动生物**（猪）——敌对生物会攻击假玩家（死亡会关闭窗口并冻结移动，破坏后续协同断言）。
// 生成点：紧邻玩家（处于 entity-ticking 区块）。**高度从世界推导**——测试世界每次运行都用随机种子
// 重新生成（level-type=normal），硬编码 y 在某些种子上是虚空，实体会掉出世界且不触发死亡事件。
const PIG_X = 6.5, PIG_Z = 6.5;
// TNT 也要落在**被服务端 tick 的区块**里：引信/爆炸靠 tick 推进，远离玩家/出生点的区块不 tick，
// 会表现为"TNT 生成了但永不爆炸"。这里与已通过的猪同区块（世界出生点附近）。
const TNT_X = 10.5, TNT_Z = 10.5;

// 探针实体坐标：与首只猪、TNT 都错开（TNT 在 (10.5,10.5) 附近爆炸，会把同处的猪带走）。
const PROBE_X = 2.5, PROBE_Z = 2.5;

interface MoveObs { x: number; y: number; z: number; world: string }

function recordMove(obs: MoveObs): void {
  const moves = (state.observed.moves as MoveObs[] | undefined) ?? [];
  if (moves.length < 200) moves.push(obs);
  state.observed.moves = moves;
}

/**
 * 事件桥（客户端协同 + 插件自触发）：
 *   playerMove / playerQuit —— 由假客户端驱动
 *   entitySpawn / entityDamage / entityDeath —— 插件生成僵尸并击杀
 *   entityExplode —— 插件点燃 TNT（验证载荷的 `location.world`）
 */
export const eventsSuite: Suite = {
  name: 'events',
  needsPlayer: true,
  async onJoin({ rec }) {
    const moveSub = eventSubscribe('playerMove', async (e: PlayerMoveEvent) => {
      recordMove({ x: e.to.x, y: e.to.y, z: e.to.z, world: (e.to as unknown as { world?: string }).world ?? '' });
    });

    // 插件侧 teleport（下方的移动驱动）会触发 PlayerTeleportEvent——它是 PlayerMoveEvent 的子类。
    // 订阅是异步的：**先 await ready 再触发**（Folia 上订阅走全局 region，与传送不同队列）。
    const tpSub = eventSubscribe('playerTeleport', async (e) => {
      emit(state.ep, 'playerTeleport', { cause: e.cause });
      if (state.observed.teleport) return;
      state.observed.teleport = { to: { x: e.to?.x, z: e.to?.z }, cause: e.cause };
    });
    await Promise.all([moveSub.ready, tpSub.ready]);

    // PlayerMoveEvent 的**精确**驱动：插件侧 teleport 到确定坐标，并**在此 await 完成**——
    // 这样传送发生在 interactSuite 打开自定义库存**之前**，不会因窗口同步打断后续的点击协同。
    // （假客户端的位置包会被服务端校正/回拉——观测到的坐标不是它发的那一步，无法作为精确依据；
    //   客户端侧另有 smoke 断言 client:move-sent 只证明包已发出。teleport 触发 PlayerTeleportEvent，
    //   它是 PlayerMoveEvent 的子类，因此本监听器会收到，`to` 即目标坐标。）
    const p = state.player;
    const from = p ? await p.getLocation() : null;
    if (p && from) {
      const target = { x: from.x + 3.5, y: from.y, z: from.z + 1.5, world: from.world };
      state.observed.moveTarget = target;
      try {
        await p.teleport(new Location(target.x, target.y, target.z, from.yaw ?? 0, from.pitch ?? 0, target.world));
        // Folia 的传送是 teleportAsync（任务即刻返回、实际生效在稍后）：轮询确认落到目标附近，
        // 才能保证 (a) 移动事件确实产生、(b) 传送发生在 interactSuite 打自定义库存**之前**。
        const arrived = await waitForAsync(async () => {
          const loc = await p.getLocation();
          return !!loc && Math.abs(loc.x - target.x) <= 1.0 && Math.abs(loc.z - target.z) <= 1.0;
        }, 5000);
        if (!arrived) throw new Error(`teleport did not take effect within 5s (now ${JSON.stringify(await p.getLocation())})`);
      } catch (e) {
        rec.fail('player-move-trigger', e);
      }
    }

    eventSubscribe('playerQuit', async (e) => {
      if (state.observed.playerQuit) return;
      const name = e.player ? await e.player.getName() : '';
      state.observed.playerQuit = { name };
      rec.pass('player.quit-event', `name=${name}`);
      emit(state.ep, 'playerQuit', { name });
    });

    eventSubscribe('entitySpawn', async (e) => {
      const list = (state.observed.entitySpawns as Array<Record<string, unknown>> | undefined) ?? [];
      // 我们生成的那只猪**必须记录**（否则世界里的环境生成——沙砾/苦力怕等——会把 10 条上限占满，
      // 让断言看起来像"根本没生成"）；其它实体只留少量用于诊断。
      const isTarget = String(e.entityType).includes('pig');
      if (isTarget || list.length < 10) {
        list.push({ entity: e.entity, entityType: e.entityType, world: (e.location as unknown as { world?: string })?.world ?? '' });
        state.observed.entitySpawns = list;
      }
    });

    eventSubscribe('entityDamage', async (e) => {
      if (state.observed.entityDamage) return;
      if (state.observed.spawnedUuid && e.entity !== state.observed.spawnedUuid) return;
      state.observed.entityDamage = { entity: e.entity, damage: e.damage, cause: e.cause };
    });

    eventSubscribe('entityDeath', async (e) => {
      if (state.observed.entityDeath) return;
      if (state.observed.spawnedUuid && e.entity !== state.observed.spawnedUuid) return;
      state.observed.entityDeath = { entity: e.entity, entityType: e.entityType };
    });

    eventSubscribe('entityExplode', async (e) => {
      if (state.observed.entityExplode) return;
      state.observed.entityExplode = { entity: e.entity, blockCount: e.blockCount, world: (e as unknown as { location?: { world?: string } }).location?.world ?? null };
    });

    // ── 手动完成（eventManual）的字段回写回归 ────────────────────────────
    // `complete()` 的参数必须与 handler 内的**字段赋值**合并后回写：这里用 `e.damage = 0` 表达
    // "这一击无效"，然后调用**不带参数**的 complete()。旧实现只回传 complete() 的参数，
    // 字段赋值被整体丢弃 ⇒ 探针实体照常掉血 ⇒ 本用例失败（0.9.0 起 complete() 与字段赋值合并回写）。
    // 只对探针实体改写；其余伤害事件原样释放（空 mods ⇒ 行为不变），不干扰本套件的击杀断言。
    eventManual('entityDamage', (e, complete) => {
      if (state.observed.mergeProbeUuid && e.entity === state.observed.mergeProbeUuid) {
        state.observed.mergeProbeSeen = true;
        e.damage = 0;
      }
      complete();
    });

    // 插件自触发：在玩家附近生成猪（被动，不会攻击玩家）→ 击杀 → damage/death 事件
    void (async () => {
      try {
        const w = await World.get('world');
        if (!w) throw new Error('world not found');
        const pigSpot = await safeStand(w, PIG_X, PIG_Z);
        const uuid = await w.spawnEntity('minecraft:pig', pigSpot.x, pigSpot.y, pigSpot.z);
        if (!uuid) throw new Error('spawnEntity returned null');
        state.observed.spawnedUuid = uuid;

        // 实体查询 API：Entity.get 返回基类（无 damage）；伤害走 LivingEntity
        const ent = await waitAdaptiveAsync(async () => await LivingEntity.get(uuid), 10000);
        if (!ent) {
          const all = await w.getEntities().catch(() => [] as string[]);
          throw new Error(`LivingEntity.get(${uuid}) returned null after wait; world entities=${all.length} contains=${all.includes(uuid)}; ${tpsText()}`);
        }
        rec.pass('entity-get', `uuid=${uuid}`);
        await ent.damage(1000);
      } catch (e) {
        rec.fail('entity-trigger', e);
      }
    })();

    // 插件自触发：点燃 TNT（4s 引信）→ EntityExplodeEvent
    void (async () => {
      try {
        const w = await World.get('world');
        // TNT 引信需要 **tick 推进**：锚点优先取**玩家附近**（必定在被 tick 的区块里），
        // 固定坐标 (10.5,10.5) 在随机种子下可能是海洋/河流 → safeStand 只能 fallback 到水面，
        // 引信不推进或炸药被冲走（实测表现为"9s 内没有 EntityExplodeEvent"，而 TPS 正常）。
        const ploc = state.player ? await state.player.getLocation() : null;
        let tntSpot = ploc
          ? await safeStand(w!, ploc.x + 4.5, ploc.z + 4.5)
          : await safeStand(w!, TNT_X, TNT_Z);
        if (/fallback/.test(tntSpot.note) && ploc) {
          // 玩家另一侧再试一次；仍不行就用它并如实记录（失败信息里能看到 note）
          tntSpot = await safeStand(w!, ploc.x - 4.5, ploc.z - 4.5);
        }
        // 记录择地结果：失败信息里必须能区分"引信没走完"与"地形不对"。
        state.observed.tntSpot = `${tntSpot.note}; ${await spawnBlockText(w!, tntSpot.x, tntSpot.y, tntSpot.z)}`;
        const uuid = await w!.spawnEntity('minecraft:tnt', tntSpot.x, tntSpot.y, tntSpot.z);
        if (!uuid) throw new Error('spawnEntity(tnt) returned null');
      } catch (e) {
        rec.fail('entity-explode-trigger', e);
      }
    })();

    // 插件自触发：手动拦截探针——生成一只独立的猪，给它一次 6 点伤害；
    // 拦截器（上面注册）把 `e.damage` 写成 0 并用无参 complete() 归还 ⇒ 生命值必须**不变**。
    // 与 TNT 的爆炸点错开（PROBE_X/Z），避免爆炸伤害污染断言。
    void (async () => {
      try {
        const w = await World.get('world');
        if (!w) throw new Error('world not found');
        const spot = await safeStand(w, PROBE_X, PROBE_Z);
        const uuid = await w.spawnEntity('minecraft:pig', spot.x, spot.y, spot.z);
        if (!uuid) throw new Error('spawnEntity(probe pig) returned null');
        state.observed.mergeProbeUuid = uuid;
        const ent = await waitAdaptiveAsync(async () => await LivingEntity.get(uuid), 10000);
        if (!ent) throw new Error(`probe LivingEntity.get(${uuid}) returned null; spot=${spot.note}`);
        // 基准要**稳定**才可用：出生瞬间的坠落伤害会让读数漂移（探针测的是"这一击不生效"，
        // 不是"生命值恰好是 20"）。等两次相邻读数一致再取基准。
        let before = await ent.getHealth();
        for (let i = 0; i < 20; i++) {
          await sleep(150);
          const now = await ent.getHealth();
          if (now === before) break;
          before = now;
        }
        await ent.damage(6);
        await sleep(600); // 事件回写经游戏线程应用，留一点余量再读
        const after = await ent.getHealth();
        state.observed.mergeProbe = { before, after, seen: state.observed.mergeProbeSeen === true };
      } catch (e) {
        rec.fail('intercept-merge-trigger', e);
      }
    })();
  },

  async finalize({ rec, cfg }) {
    rec.check('entity-spawn-event', () => {
      const list = (state.observed.entitySpawns as Array<{ entityType: string; world: string }> | undefined) ?? [];
      const o = list.find((x) => String(x.entityType).includes('pig'));
      if (!o) throw new Error(`EntitySpawnEvent not observed for the spawned pig (saw ${list.length}: ${list.map((x) => x.entityType).join(',')})`);
      if (o.world !== 'world') throw new Error(`location.world = ${JSON.stringify(o.world)} (expected "world")`);
      return `entityType=${o.entityType} world=${o.world} (of ${list.length} spawns)`;
    });

    // 僵尸被击杀 → 摔落/伤害（entityDamage）+ 死亡（entityDeath）；有界等待
    await waitAdaptive(() => !!state.observed.entityDeath, 12000);
    rec.check('entity-damage-event', () => {
      const o = state.observed.entityDamage as { damage: number; cause: string } | undefined;
        if (!o) throw new Error(`EntityDamageEvent not observed for the spawned entity (${tpsText()})`);
      if (o.damage <= 0) throw new Error(`damage = ${o.damage}`);
      return `damage=${o.damage} cause=${o.cause}`;
    });

    rec.check('entity-death-event', () => {
      const o = state.observed.entityDeath as { entityType: string } | undefined;
        if (!o) throw new Error(`EntityDeathEvent not observed for the spawned entity (${tpsText()})`);
      return `entityType=${o.entityType}`;
    });

    // TNT 引信 4s（80 tick）——有界等待爆炸事件
    const exploded = await waitAdaptive(() => !!state.observed.entityExplode, 9000);
    rec.check('entity-explode-event', () => {
      const o = state.observed.entityExplode as { blockCount: number; world: string | null } | undefined;
        if (!exploded || !o) throw new Error(`EntityExplodeEvent not observed within ${tickScaledMs(9000)}ms (TNT fuse, ${tpsText()}, tnt=${String(state.observed.tntSpot ?? 'n/a')})`);
      if (o.world !== 'world') throw new Error(`location.world = ${JSON.stringify(o.world)} (expected "world")`);
      return `blockCount=${o.blockCount} world=${o.world}`;
    });

    // 移动事件：断言确实收到指向**插件指定坐标**的 PlayerMoveEvent（精确，两平台同一口径）
    rec.check('player-move-event', () => {
      const moves = (state.observed.moves as MoveObs[] | undefined) ?? [];
      const t = state.observed.moveTarget as { x: number; y: number; z: number } | undefined;
      if (!t) throw new Error('move target was never set (player missing at onJoin?)');
      if (moves.length === 0) throw new Error('PlayerMoveEvent not observed');
      const hit = moves.find((m) => Math.abs(m.x - t.x) <= 1.0 && Math.abs(m.z - t.z) <= 1.0);
      if (!hit) {
        const seen = moves.slice(0, 4).map((m) => `(${m.x.toFixed(1)},${m.y.toFixed(1)},${m.z.toFixed(1)})`).join(' ');
        throw new Error(`no move to the teleport target (${t.x.toFixed(1)},${t.z.toFixed(1)}) among ${moves.length} moves; first: ${seen}`);
      }
      if (hit.world !== 'world') throw new Error(`move world = ${JSON.stringify(hit.world)}`);
      const dx = hit.x - t.x, dz = hit.z - t.z;
      return `target (${t.x.toFixed(1)},${t.z.toFixed(1)}) reached at (${hit.x.toFixed(1)}, ${hit.y.toFixed(1)}, ${hit.z.toFixed(1)}) Δ(${dx.toFixed(2)},${dz.toFixed(2)}) world=${hit.world} · ${moves.length} moves`;
    });

    rec.requireRecorded('player.quit-event', 'PlayerQuitEvent never fired (fake client did not disconnect cleanly)');

    // 手动拦截的字段回写：complete() 无参也必须带上 handler 里写入的 `damage = 0`
    rec.check('event-manual-merge', () => {
      const o = state.observed.mergeProbe as { before: number; after: number; seen: boolean } | undefined;
      if (!o) throw new Error('eventManual merge probe never completed (entity spawn/damage failed)');
      if (!o.seen) throw new Error('eventManual handler was never invoked for the probe entity');
      if (Math.abs(o.after - o.before) > 0.001) {
        throw new Error(`complete() dropped the field write: health ${o.before} -> ${o.after} (expected unchanged with damage=0)`);
      }
      return `health ${o.before} -> ${o.after} (e.damage=0 applied via parameterless complete())`;
    });

    // 平台能力差异：Folia 的 CraftEntity#teleportAsync 不构造 PlayerTeleportEvent（字节码可证），
    // 控制台 `tp` 走的就是这条路径 ⇒ 该事件不会到达插件。记为 skipped，不当失败。
    if (cfg.platform === 'folia') {
      rec.skip('player-teleport-event', 'Folia 的 teleportAsync 不构造 PlayerTeleportEvent（字节码可证），控制台 tp 不会触发该事件');
    } else {
      rec.check('player-teleport-event', () => {
        const o = state.observed.teleport as { to?: { x?: number; z?: number }; cause?: string } | undefined;
        if (!o) throw new Error('PlayerTeleportEvent not observed (Paper must fire it for a console tp)');
        return `to=(${Number(o.to?.x).toFixed(1)},${Number(o.to?.z).toFixed(1)}) cause=${o.cause}`;
      });
    }
  },
};
