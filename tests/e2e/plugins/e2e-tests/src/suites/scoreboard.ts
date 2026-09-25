import { Scoreboard, getEnv } from 'yeow-api';
import { state } from '../lib/state.js';
import { sleep } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

/** 平台判定（env 通道；异常时按 paper 处理）。 */
const isFolia = (): boolean => {
  try { return getEnv().yeow.platform === 'folia'; } catch { return false; }
};

/**
 * Scoreboard：创建板/目标/队伍 → 计分 → 附加给玩家 → 读回校验 → 删除。
 * 客户端观测 scoreboard_objective / scoreboard_score / scoreboard_team / scoreboard_display_objective。
 *
 * **平台契约**：Folia 移除了全局记分板的目标创建（`registerNewObjective` 抛
 * `UnsupportedOperationException: Folia does not support creating new objectives`）——
 * 因此本用例在 Folia 上**断言该错误**（严格校验平台契约，而非降级放行）。
 */
export const scoreboardSuite: Suite = {
  name: 'scoreboard',
  needsPlayer: true,
  async onJoin({ rec }) {
    const uuid = state.player?.uuid;
    if (!uuid) return;

    if (isFolia()) {
      await rec.checkAsync('scoreboard', async () => {
        const board = await Scoreboard.create('e2e-board');
        try {
          await board.createObjective('e2e-obj', 'dummy', 'E2E Objective');
          throw new Error('Folia accepted objective creation (expected it to be unsupported)');
        } catch (e) {
          const msg = String((e as { message?: string })?.message ?? e);
          if (!/does not support creating new objectives/i.test(msg)) throw e;
          return `platform contract: ${msg.slice(0, 80)}`;
        } finally {
          await board.destroy().catch(() => {});
        }
      });
      return;
    }

    await rec.checkAsync('scoreboard', async () => {
      const board = await Scoreboard.create('e2e-board');
      const obj = await board.createObjective('e2e-obj', 'dummy', 'E2E Objective');
      const team = await board.createTeam('e2e-team');
      try {
        await obj.setScore(uuid, 42);
        const score = await obj.getScore(uuid);
        if (Number(score) !== 42) throw new Error(`getScore = ${JSON.stringify(score)} (expected 42)`);
        await team.setPrefix('[E2E] ');
        await team.add(uuid);
        const entries = await team.getEntries();
        if (!entries.includes(uuid)) throw new Error(`team entries missing ${uuid}: ${JSON.stringify(entries)}`);
        await board.attach(uuid);
        await sleep(900); // 留给客户端观测 packet（断言在套件侧 client:scoreboard*）
        return `board=e2e-board obj=${obj.name} score=42 team=${team.name} entries=${entries.length}`;
      } finally {
        await team.delete().catch(() => {});
        await obj.delete().catch(() => {});
        await board.destroy().catch(() => {});
        await sleep(300);
      }
    });
  },
};
