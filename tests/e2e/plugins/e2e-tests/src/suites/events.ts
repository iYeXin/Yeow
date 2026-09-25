import { eventOn, LivingEntity, World } from 'yeow-api';
import type { PlayerMoveEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import { isFolia } from '../lib/platform.js';
import { sleep, waitFor } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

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
    eventOn('playerMove', (e: PlayerMoveEvent) => {
      recordMove({ x: e.to.x, y: e.to.y, z: e.to.z, world: (e.to as unknown as { world?: string }).world ?? '' });
    });

    eventOn('playerQuit', (e) => {
      if (state.observed.playerQuit) return;
      const name = e.player?.name ?? '';
      state.observed.playerQuit = { name };
      rec.pass('player.quit-event', `name=${name}`);
    });

    eventOn('entitySpawn', (e) => {
      const list = (state.observed.entitySpawns as Array<Record<string, unknown>> | undefined) ?? [];
      if (list.length < 10) {
        list.push({ entity: e.entity, entityType: e.entityType, world: (e.location as unknown as { world?: string })?.world ?? '' });
        state.observed.entitySpawns = list;
      }
    });

    eventOn('entityDamage', (e) => {
      if (state.observed.entityDamage) return;
      if (state.observed.spawnedUuid && e.entity !== state.observed.spawnedUuid) return;
      state.observed.entityDamage = { entity: e.entity, damage: e.damage, cause: e.cause };
    });

    eventOn('entityDeath', (e) => {
      if (state.observed.entityDeath) return;
      if (state.observed.spawnedUuid && e.entity !== state.observed.spawnedUuid) return;
      state.observed.entityDeath = { entity: e.entity, entityType: e.entityType };
    });

    eventOn('entityExplode', (e) => {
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

    // 客户端协同移动：重力只改 y，故要求出现水平位移（服务端会回拉，步长取阈值以上）才算协同生效。
    // Folia 实测不接受假玩家的位置包（只观测到出生/落地那一次 move）——平台能力缺失按 degraded 记录。
    try {
      const moves = (state.observed.moves as MoveObs[] | undefined) ?? [];
      if (moves.length === 0) throw new Error('PlayerMoveEvent not observed');
      const joinX = Number(state.observed.joinX ?? 0);
      const hit = moves.find((m) => Math.abs(m.x - joinX) >= 0.25);
      if (!hit) throw new Error(`no horizontal move (joinX=${joinX}) among ${moves.length} moves`);
      if (hit.world !== 'world') throw new Error(`move world = ${JSON.stringify(hit.world)}`);
      rec.pass('player-move-event', `${moves.length} moves, client move found at (${hit.x.toFixed(1)}, ${hit.y.toFixed(1)}, ${hit.z.toFixed(1)}) world=${hit.world}`);
    } catch (e) {
      if (isFolia()) rec.degraded('player-move-event', `Folia does not apply fake-client position packets (${String((e as { message?: string })?.message ?? e)})`);
      else rec.fail('player-move-event', e);
    }

    rec.requireRecorded('player.quit-event', 'PlayerQuitEvent never fired (fake client did not disconnect cleanly)');
  },
};
