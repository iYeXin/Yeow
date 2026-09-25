import { eventOn, getEnv, LivingEntity, Location, World } from 'yeow-api';
import type { PlayerMoveEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import { sleep, waitFor } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

/** 平台判定（env 通道）。 */
const isFolia = (): boolean => {
  try { return getEnv().yeow.platform === 'folia'; } catch { return false; }
};

// 生成点：紧邻玩家（处于 entity-ticking 区块，`entity.get` 可查到；y=-59 为地面高度）。
// 用**被动生物**（猪）——敌对生物会攻击假玩家（死亡会关闭窗口并冻结移动，破坏后续协同断言）。
const PIG_AT: [number, number, number] = [6.5, -59, 6.5];
const TNT_AT: [number, number, number] = [30.5, 100, 30.5];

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
    eventOn('playerMove', async (e: PlayerMoveEvent) => {
      recordMove({ x: e.to.x, y: e.to.y, z: e.to.z, world: (e.to as unknown as { world?: string }).world ?? '' });
    });

    // 插件侧 teleport（下方的移动驱动）会触发 PlayerTeleportEvent——它是 PlayerMoveEvent 的子类。
    // **必须先注册再触发**（eventOn 是同步订阅，但触发动作在其后）。
    eventOn('playerTeleport', async (e) => {
      if (state.observed.teleport) return;
      state.observed.teleport = { to: { x: e.to?.x, z: e.to?.z }, cause: e.cause };
    });

    // PlayerMoveEvent 的**精确**驱动：插件侧 teleport 到确定坐标，并**在此 await 完成**——
    // 这样传送发生在 interactSuite 打开自定义库存**之前**，不会因窗口同步打断后续的点击协同。
    // （假客户端的位置包会被服务端校正/回拉——观测到的坐标不是它发的那一步，无法作为精确依据；
    //   客户端侧另有 smoke 断言 client:move-sent 只证明包已发出。teleport 触发 PlayerTeleportEvent，
    //   它是 PlayerMoveEvent 的子类，因此本监听器会收到，`to` 即目标坐标。）
    const p = state.player;
    const from = p?.location;
    if (p && from) {
      const target = { x: from.x + 3.5, y: from.y, z: from.z + 1.5, world: from.world };
      state.observed.moveTarget = target;
      try {
        await p.teleport(new Location(target.x, target.y, target.z, from.yaw ?? 0, from.pitch ?? 0, target.world));
        // Folia 的传送是 teleportAsync（任务即刻返回、实际生效在稍后）：轮询确认落到目标附近，
        // 才能保证 (a) 移动事件确实产生、(b) 传送发生在 interactSuite 打自定义库存**之前**。
        const arrived = await waitFor(() => {
          const loc = p.location;
          return !!loc && Math.abs(loc.x - target.x) <= 1.0 && Math.abs(loc.z - target.z) <= 1.0;
        }, 5000);
        if (!arrived) throw new Error(`teleport did not take effect within 5s (now ${JSON.stringify(p.location)})`);
      } catch (e) {
        rec.fail('player-move-trigger', e);
      }
    }

    eventOn('playerQuit', async (e) => {
      if (state.observed.playerQuit) return;
      const name = e.player?.name ?? '';
      state.observed.playerQuit = { name };
      rec.pass('player.quit-event', `name=${name}`);
    });

    eventOn('entitySpawn', async (e) => {
      const list = (state.observed.entitySpawns as Array<Record<string, unknown>> | undefined) ?? [];
      if (list.length < 10) {
        list.push({ entity: e.entity, entityType: e.entityType, world: (e.location as unknown as { world?: string })?.world ?? '' });
        state.observed.entitySpawns = list;
      }
    });

    eventOn('entityDamage', async (e) => {
      if (state.observed.entityDamage) return;
      if (state.observed.spawnedUuid && e.entity !== state.observed.spawnedUuid) return;
      state.observed.entityDamage = { entity: e.entity, damage: e.damage, cause: e.cause };
    });

    eventOn('entityDeath', async (e) => {
      if (state.observed.entityDeath) return;
      if (state.observed.spawnedUuid && e.entity !== state.observed.spawnedUuid) return;
      state.observed.entityDeath = { entity: e.entity, entityType: e.entityType };
    });

    eventOn('entityExplode', async (e) => {
      if (state.observed.entityExplode) return;
      state.observed.entityExplode = { entity: e.entity, blockCount: e.blockCount, world: (e as unknown as { location?: { world?: string } }).location?.world ?? null };
    });

    // 插件自触发：在玩家附近生成猪（被动，不会攻击玩家）→ 击杀 → damage/death 事件
    void (async () => {
      try {
        const w = World.getSync('world');
        if (!w) throw new Error('world not found');
        const uuid = await w.spawnEntity('minecraft:pig', PIG_AT[0], PIG_AT[1], PIG_AT[2]);
        if (!uuid) throw new Error('spawnEntity returned null');
        state.observed.spawnedUuid = uuid;
        await sleep(500);
        // 实体查询 API：Entity.getSync 返回基类（无 damage）；伤害走 LivingEntity
        const ent = LivingEntity.getSync(uuid);
        if (!ent) {
          const all = await w.getEntities().catch(() => [] as string[]);
          throw new Error(`LivingEntity.getSync(${uuid}) returned null; world entities=${all.length} contains=${all.includes(uuid)}`);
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
        const w = World.getSync('world');
        const uuid = await w!.spawnEntity('minecraft:tnt', TNT_AT[0], TNT_AT[1], TNT_AT[2]);
        if (!uuid) throw new Error('spawnEntity(tnt) returned null');
      } catch (e) {
        rec.fail('entity-explode-trigger', e);
      }
    })();
  },

  async finalize({ rec }) {
    rec.check('entity-spawn-event', () => {
      const list = (state.observed.entitySpawns as Array<{ entityType: string; world: string }> | undefined) ?? [];
      const o = list.find((x) => String(x.entityType).includes('pig'));
      if (!o) throw new Error(`EntitySpawnEvent not observed for the spawned pig (saw ${list.length}: ${list.map((x) => x.entityType).join(',')})`);
      if (o.world !== 'world') throw new Error(`location.world = ${JSON.stringify(o.world)} (expected "world")`);
      return `entityType=${o.entityType} world=${o.world} (of ${list.length} spawns)`;
    });

    // 僵尸被击杀 → 摔落/伤害（entityDamage）+ 死亡（entityDeath）；有界等待
    await waitFor(() => !!state.observed.entityDeath, 12000);
    rec.check('entity-damage-event', () => {
      const o = state.observed.entityDamage as { damage: number; cause: string } | undefined;
      if (!o) throw new Error('EntityDamageEvent not observed for the spawned entity');
      if (o.damage <= 0) throw new Error(`damage = ${o.damage}`);
      return `damage=${o.damage} cause=${o.cause}`;
    });

    rec.check('entity-death-event', () => {
      const o = state.observed.entityDeath as { entityType: string } | undefined;
      if (!o) throw new Error('EntityDeathEvent not observed for the spawned entity');
      return `entityType=${o.entityType}`;
    });

    // TNT 引信 4s（80 tick）——有界等待爆炸事件
    const exploded = await waitFor(() => !!state.observed.entityExplode, 9000);
    rec.check('entity-explode-event', () => {
      const o = state.observed.entityExplode as { blockCount: number; world: string | null } | undefined;
      if (!exploded || !o) throw new Error('EntityExplodeEvent not observed within 9s (TNT fuse)');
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

    rec.check('player-teleport-event', () => {
      const o = state.observed.teleport as { to?: { x?: number; z?: number }; cause?: string } | undefined;
      if (isFolia()) {
        // **平台契约（字节码取证）**：Folia 1.21.4-6 的 CraftEntity#teleportAsync 不构造传送事件
        // （CraftPlayer 仅以 TeleportCause 形式出现，全类无 PlayerTeleportEvent 引用），控制台 tp 亦走该路径。
        // 因此这里断言"不派发"：若未来 Folia 开始派发，本断言会失败并提示收紧为严格断言。
        if (o) throw new Error(`Folia now delivers PlayerTeleportEvent (${JSON.stringify(o.to)}) — 收紧为严格断言`);
        return 'platform contract: Folia does not fire PlayerTeleportEvent for teleportAsync (PlayerMoveEvent carries the destination)';
      }
      if (!o) throw new Error('PlayerTeleportEvent not observed (Paper must fire it for a console tp)');
      return `to=(${Number(o.to?.x).toFixed(1)},${Number(o.to?.z).toFixed(1)}) cause=${o.cause}`;
    });
  },
};
