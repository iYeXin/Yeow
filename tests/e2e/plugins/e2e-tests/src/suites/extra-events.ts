import { eventSubscribe, LivingEntity, World } from 'yeow-api';
import type { PlayerCommandEvent, EntityRegainHealthEvent, EntityTargetEvent, ProjectileLaunchEvent, ProjectileHitEvent, BlockExplodeEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import { sleep, tpsText, waitAdaptive, waitAdaptiveAsync, waitFor } from '../lib/wait.js';
import { groundY, safeStand } from '../lib/terrain.js';
import type { Suite } from '../lib/suite.js';

/**
 * 由插件侧动作触发的其余常用事件：playerCommand（performCommand）、entityRegainHealth（再生药水）、
 * entityTarget（僵尸锁定）、projectileLaunch / projectileHit（下落的箭）、blockExplode（地面爆炸）。
 */
export const extraEventsSuite: Suite = {
  name: 'extra-events',
  needsPlayer: true,
  async onJoin({ rec }) {
    const subs = [
      eventSubscribe('playerCommand', async (e: PlayerCommandEvent) => {
        state.observed.playerCommand = { message: e.message };
      }),
      eventSubscribe('entityRegainHealth', async (e: EntityRegainHealthEvent) => {
        if (state.observed.regain) return;
        if (state.observed.healPig && e.entity !== state.observed.healPig) return;
        state.observed.regain = { entity: e.entity, amount: e.amount, reason: e.reason };
      }),
      eventSubscribe('entityTarget', async (e: EntityTargetEvent) => {
        // 记录**全部**目标事件（清空目标也会触发，target 可能为 null）——断言要求至少一次非 null。
        // 与 entitySpawn 同理：**我们关心的目标实体不受列表上限约束**——否则附近敌对生物的自主锁定
        // （僵尸围攻铁傀儡等）会把 30 条上限占满，把断言目标挤掉，表现为"setTarget 没派发事件"。
        const exp = state.observed.targetExpect as { entity: string } | undefined;
        const seen = (state.observed.targets as Array<{ entity: string; target: string | null }> | undefined) ?? [];
        if ((exp && e.entity === exp.entity) || seen.length < 30) {
          seen.push({ entity: e.entity, target: e.target });
          state.observed.targets = seen;
        }
      }),
      eventSubscribe('projectileLaunch', async (e: ProjectileLaunchEvent) => {
        if (state.observed.projLaunch) return;
        state.observed.projLaunch = { entity: e.entity, projectileType: e.projectileType };
      }),
      eventSubscribe('blockExplode', async (e: BlockExplodeEvent) => {
        if (state.observed.blockExplode) return;
        state.observed.blockExplode = { block: e.block, world: (e.location as unknown as { world?: string })?.world ?? '' };
      }),
    ];
    // 订阅是异步的：先等它们落地，再开始触发（Folia 上订阅与游戏操作不在同一队列）
    await Promise.all(subs.map((s) => s.ready));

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
        if (!o) throw new Error(`EntityRegainHealthEvent not observed (regeneration did not heal the damaged pig; ${tpsText()})`);
      return `amount=${o.amount} reason=${o.reason}`;
    });

    rec.check('entity-target-event', () => {
      const exp = state.observed.targetExpect as { entity: string; target: string } | undefined;
      if (!exp) throw new Error('targetExpect not set (mob spawn failed)');
      const seen = (state.observed.targets as Array<{ entity: string; target: string | null }> | undefined) ?? [];
      // 断言**事件投递**（确定性）：两步 setTarget 必然产生状态变化，故必须派发事件。
      // 优先要求"载荷里就是预期目标"（更强）；载荷里的目标值两平台不同：Paper 携带新目标，
      // Folia 该事件 target 为 null（平台差异，记录在 info 中，不作为断言条件）。
      const exact = seen.find((s) => s.entity === exp.entity && s.target === exp.target);
      const hit = exact ?? seen.find((s) => s.entity === exp.entity);
      if (!hit) {
          const missing = state.observed.targetMissing as string | undefined;
          const called = state.observed.targetSet === true;
          throw new Error(`no EntityTargetLivingEntityEvent for setTarget(${exp.entity}); saw ${JSON.stringify(seen.slice(0, 3))}; setTargetCalled=${called}${missing ? '; ' + missing : ''}; ${tpsText()}`);
        }
      return exact
        ? `setTarget delivered (entity=${hit.entity}, target=${hit.target})`
        : `setTarget delivered (entity=${hit.entity}, target=${hit.target ?? 'null'} — platform carries no target)`;
    });

    rec.check('projectile-launch-event', () => {
      const o = state.observed.projLaunch as { projectileType?: string } | undefined;
      if (!o) throw new Error('ProjectileLaunchEvent not observed (arrow spawn did not fire it)');
      return `projectileType=${o.projectileType}`;
    });

    rec.check('block-explode-event', () => {
      const o = state.observed.blockExplode as { block?: string; world?: string } | undefined;
        if (!o) throw new Error(`BlockExplodeEvent not observed (createExplosion on the ground did not fire it; ${tpsText()})`);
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
    const w = await World.get('world');
    const p = state.player;
    if (!w || !p) return;
    // playerCommand：插件侧派发命令 → 断言执行体到达（事件面由客户端命令覆盖）
    // 注意：假玩家可能在静态套件跑完**之前**就加入（onJoin 早于 /ready），必须等命令注册完成
    await waitFor(() => state.observed.commandRegistered === true, 20000);
    await p.performCommand('e2ecmd perform-check');

    // entityRegainHealth：先受伤再给再生效果
        // 再生/回血依赖 tick 推进 → 必须放在**玩家所在（被 tick 的）区块**附近
        const ploc = await p.getLocation();
        if (!ploc) throw new Error('player location unavailable (needed for the regeneration pig in a ticking chunk)');
        const pigSpot = await safeStand(w, ploc.x - 4.5, ploc.z - 4.5);
        const pigUuid = await w.spawnEntity('minecraft:pig', pigSpot.x, pigSpot.y, pigSpot.z);
    if (pigUuid) {
      state.observed.healPig = pigUuid;
        const pig = await waitAdaptiveAsync(async () => await LivingEntity.get(pigUuid), 10000);
      if (pig) {
        await pig.setHealth(5);
        await pig.addPotionEffect({ type: 'minecraft:regeneration', duration: 200, amplifier: 2 });
      }
    }

    // entityTarget + projectile：**都在玩家附近、且用玩家当前 y**——Folia 只 tick 玩家所在 region，
    // 且两平台的世界地表高度不同（硬编码 y 会把生物埋进石头里，AI/物理都不生效）。
    const pl = state.player;
    const loc = pl ? await pl.getLocation() : null;
    if (loc) {
      // 目标事件：**确定性触发**（两步 setTarget）。
      // 只调用一次 setTarget 会抖动：铁傀儡 AI 可能已自行锁定那只僵尸 → 目标值没变化 → 引擎不派发事件。
      // 因此先设一个**不同的**目标（zombieA），再设预期目标（zombieB）：第二次必然发生状态变化，
      // 引擎必须派发 EntityTargetLivingEntityEvent（与 AI 的自主行为无关）。
      // 生成点用 safeStand（**与其它实体一致**）：直接用玩家 y 在随机地形下可能把生物埋进石头/水里，
      // 生物无法正常 AI/物理 → setTarget 不派发（实测随机种子下 1.18.2 的 entity-target 抖动）。
      const spotA = await safeStand(w, loc.x + 4.5, loc.z + 3.5);
      const spotB = await safeStand(w, loc.x + 6.5, loc.z + 6.5);
      const spotG = await safeStand(w, loc.x + 8.5, loc.z + 6.5);
      const zombieAUuid = await w.spawnEntity('minecraft:zombie', spotA.x, spotA.y, spotA.z);
      const zombieUuid = await w.spawnEntity('minecraft:zombie', spotB.x, spotB.y, spotB.z);
      const golemUuid = await w.spawnEntity('minecraft:iron_golem', spotG.x, spotG.y, spotG.z);
      if (zombieUuid && zombieAUuid && golemUuid) {
        state.observed.targetExpect = { entity: golemUuid, target: zombieUuid };
          const golem = await waitAdaptiveAsync(async () => await LivingEntity.get(golemUuid), 10000);
          if (!golem) {
            // 显式记录"根本没调用 setTarget"，否则失败信息无法区分"事件没到"与"触发没发生"
            state.observed.targetMissing = `golem ${golemUuid} not resolvable after wait (zombie=${zombieUuid})`;
          } else {
            await golem.setTarget({ targetUuid: zombieAUuid });
            await sleep(250);
            await golem.setTarget({ targetUuid: zombieUuid });
            state.observed.targetSet = true;
          }
      }
      // 箭矢仅用于 ProjectileLaunchEvent（命中结算依赖物理时序，不作为断言）
      const arrowUuid = await w.spawnEntity('minecraft:arrow', loc.x + 1.5, loc.y + 3, loc.z + 1.5);
      if (arrowUuid) state.observed.arrow = arrowUuid;
    }

    // blockExplode：地面爆炸（远离其它套件使用的坐标）
      const boomSpot = await safeStand(w, 30.5, 30.5);
await w.createExplosion(boomSpot.x, boomSpot.y, boomSpot.z, 3, false, true);

    // 等待事件到达（有界）
await waitAdaptive(() => !!(state.observed.regain && state.observed.targets && state.observed.blockExplode), 12000);

  } catch (e) {
    rec.fail('extra-events-trigger', e);
  }
}

