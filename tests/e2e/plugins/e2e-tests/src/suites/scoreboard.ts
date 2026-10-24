import { Scoreboard } from 'yeow-api';
import { state } from '../lib/state.js';
import { sleep } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';


/**
 * Scoreboard：创建板/目标/队伍 → 计分 → 附加给玩家 → 读回校验 → 删除。
 * 客户端观测 scoreboard_objective / scoreboard_score / scoreboard_team / scoreboard_display_objective。
 *
 */
export const scoreboardSuite: Suite = {
  name: 'scoreboard',
  needsPlayer: true,
  async onJoin({ rec, cfg }) {
    // 平台限制：Folia 不允许创建全局记分板目标（registerNewObjective 抛 UnsupportedOperationException）。
    // 这是平台能力差异、不是 Yeow 的缺陷——记为 skipped（不计通过也不计失败），原因随报告展示。
    if (cfg.platform === 'folia') {
      rec.skip('scoreboard', 'Folia 不支持创建全局记分板目标（registerNewObjective 抛 UnsupportedOperationException）');
      return;
    }
    const uuid = state.player?.uuid;
    if (!uuid) return;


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
