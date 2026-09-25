import { eventOn, LivingEntity, World } from 'yeow-api';
import type { PlayerCommandEvent, EntityRegainHealthEvent, EntityTargetEvent, ProjectileLaunchEvent, ProjectileHitEvent, BlockExplodeEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import { sleep, waitFor } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

/**
 * 由插件侧动作触发的其余常用事件：playerCommand（performCommand）、entityRegainHealth（再生药水）、
 * entityTarget（僵尸锁定）、projectileLaunch / projectileHit（下落的箭）、blockExplode（地面爆炸）。
 */
export const extraEventsSuite: Suite = {
  name: 'extra-events',
  needsPlayer: true,
  async onJoin({ rec }) {
    eventOn('playerCommand', async (e: PlayerCommandEvent) => {
      state.observed.playerCommand = { message: e.message };
    });    eventOn('entityRegainHealth', async (e: EntityRegainHealthEvent) => {
      if (state.observed.regain) return;
      if (state.observed.healPig && e.entity !== state.observed.healPig) return;
      state.observed.regain = { entity: e.entity, amount: e.amount, reason: e.reason };
    });
    eventOn('entityTarget', async (e: EntityTargetEvent) => {
      // 记录**全部**目标事件（清空目标也会触发，target 可能为 null）——断言要求至少一次非 null
      const seen = (state.observed.targets as Array<{ entity: string; target: string | null }> | undefined) ?? [];
      if (seen.length < 30) { seen.push({ entity: e.entity, target: e.target }); state.observed.targets = seen; }
    });
    eventOn('projectileLaunch', async (e: ProjectileLaunchEvent) => {
      if (state.observed.projLaunch) return;
      state.observed.projLaunch = { entity: e.entity, projectileType: e.projectileType };
    });
    eventOn('projectileHit', async (e: ProjectileHitEvent) => {
      if (state.observed.projHit) return;
      state.observed.projHit = { entity: e.entity, hitBlock: e.hitBlock?.type ?? null, world: (e.hitBlock?.location as unknown as { world?: string })?.world ?? '' };
    });
    eventOn('blockExplode', async (e: BlockExplodeEvent) => {
      if (state.observed.blockExplode) return;
      state.observed.blockExplode = { block: e.block, world: (e.location as unknown as { world?: string })?.world ?? '' };
    });

    // 触发动作异步进行：不阻塞 onJoin（/ready 与客户端协同不应被事件等待拖慢）
    void trigger(rec);
  },

  async finalize({ rec }) {
    // player.performCommand → 执行体到达（PlayerCommandPreprocessEvent 只对客户端 `/` 消息触发，
    // 该事件由客户端协同断言：client:player-command）
    rec.check('player-perform-command', () => {
      const o = state.observed.performCommand as { label?: string; args?: string[] } | undefined;
      if (!o) throw new Error('player.performCommand did not reach the executor');
      if (o.args?.[0] !== 'perform-check') throw new Error(`args = ${JSON.stringify(o.args)}`);
      return `executor reached: ${o.label} ${o.args?.join(' ')}`;
    });

    rec.check('entity-regain-health-event', () => {
      const o = state.observed.regain as { amount?: number; reason?: string } | undefined;
      if (!o) throw new Error('EntityRegainHealthEvent not observed (regeneration did not heal the damaged pig)');
      return `amount=${o.amount} reason=${o.reason}`;
    });

    rec.check('entity-target-event', () => {
      const seen = (state.observed.targets as Array<{ entity: string; target: string | null }> | undefined) ?? [];
      if (seen.length === 0) throw new Error('EntityTargetLivingEntityEvent not observed (no mob in the player region acquired/cleared a target)');
      const hit = seen.find((s) => s.target);
      if (!hit) throw new Error(`no event carried a non-null target (${seen.length} events, all null)`);
      return `${seen.length} events · entity=${hit.entity} → target=${hit.target}`;
    });

    rec.check('projectile-launch-event', () => {
      const o = state.observed.projLaunch as { projectileType?: string } | undefined;
      if (!o) throw new Error('ProjectileLaunchEvent not observed (arrow spawn did not fire it)');
      return `projectileType=${o.projectileType}`;
    });

    rec.check('projectile-hit-event', () => {
      const o = state.observed.projHit as { hitBlock?: string | null; world?: string } | undefined;
      if (!o) throw new Error('ProjectileHitEvent not observed (the arrow never hit anything)');
      if (!o.hitBlock) throw new Error(`hitBlock = ${JSON.stringify(o.hitBlock)} (expected the ground block)`);
      if (o.world !== 'world') throw new Error(`hitBlock.location.world = ${JSON.stringify(o.world)}`);
      return `hitBlock=${o.hitBlock} world=${o.world}`;
    });

    rec.check('block-explode-event', () => {
      const o = state.observed.blockExplode as { block?: string; world?: string } | undefined;
      if (!o) throw new Error('BlockExplodeEvent not observed (createExplosion on the ground did not fire it)');
      if (!o.block) throw new Error(`block = ${JSON.stringify(o.block)}`);
      if (o.world !== 'world') throw new Error(`location.world = ${JSON.stringify(o.world)}`);
      return `block=${o.block} world=${o.world}`;
    });
  },
};

let triggered = false;
async function trigger(rec: { fail(name: string, e: unknown): void }): Promise<void> {
  if (triggered) return;
  triggered = true;
  try {
    const w = World.getSync('world');
    const p = state.player;
    if (!w || !p) return;
    // playerCommand：插件侧派发命令 → 断言执行体到达（事件面由客户端命令覆盖）
    // 注意：假玩家可能在静态套件跑完**之前**就加入（onJoin 早于 /ready），必须等命令注册完成
    await waitFor(() => state.observed.commandRegistered === true, 5000);
    await p.performCommand('e2ecmd perform-check');

    // entityRegainHealth：先受伤再给再生效果
    const pigUuid = await w.spawnEntity('minecraft:pig', 20.5, -59, 20.5);
    if (pigUuid) {
      state.observed.healPig = pigUuid;
      const pig = LivingEntity.getSync(pigUuid);
      if (pig) {
        await pig.setHealth(5);
        await pig.addPotionEffect({ type: 'minecraft:regeneration', duration: 200, amplifier: 2 });
      }
    }

    // entityTarget + projectile：**都在玩家附近、且用玩家当前 y**——Folia 只 tick 玩家所在 region，
    // 且两平台的世界地表高度不同（硬编码 y 会把生物埋进石头里，AI/物理都不生效）。
    const pl = state.player;
    const loc = pl?.location;
    if (loc) {
      const zx = loc.x + 6.5, zz = loc.z + 6.5;
      const zombieUuid = await w.spawnEntity('minecraft:zombie', zx, loc.y, zz);
      if (zombieUuid) {
        state.observed.targetZombie = zombieUuid;
        await w.spawnEntity('minecraft:iron_golem', zx + 2.5, loc.y, zz); // 铁傀儡会锁定僵尸（且不威胁玩家）
      }
      // 箭矢在玩家上方几格生成 → 自由落体撞地
      const arrowUuid = await w.spawnEntity('minecraft:arrow', loc.x + 1.5, loc.y + 3, loc.z + 1.5);
      if (arrowUuid) state.observed.arrow = arrowUuid;
    }

    // blockExplode：地面爆炸（远离其它套件使用的坐标）
    await w.createExplosion(30.5, -59, 30.5, 3, false, true);

    // 等待事件到达（有界）
    await waitFor(() => !!(state.observed.regain && state.observed.targets && state.observed.projHit && state.observed.blockExplode), 12000);

    // 兜底：若还没有"锁定目标"的事件，就在玩家身边刷一只僵尸（玩家为创造模式，不会被伤害）
    const seen = (state.observed.targets as Array<{ target: string | null }> | undefined) ?? [];
    if (!seen.some((s) => s.target) && loc) {
      await sleep(5000);
      await w.spawnEntity('minecraft:zombie', loc.x + 2.5, loc.y, loc.z + 2.5);
      await waitFor(() => ((state.observed.targets as Array<{ target: string | null }> | undefined) ?? []).some((s) => s.target), 8000);
    }
  } catch (e) {
    rec.fail('extra-events-trigger', e);
  }
}
