import { BossBar } from 'yeow-api';
import { state } from '../lib/state.js';
import { sleep } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

/** BossBar：创建（标题/颜色/样式/进度）→ 显示给玩家 → 更新 → 移除玩家 → 删除。客户端观测 boss_bar 包。 */
export const bossbarSuite: Suite = {
  name: 'bossbar',
  needsPlayer: true,
  async onJoin({ rec }) {
    const uuid = state.player?.uuid;
    if (!uuid) return;
    await rec.checkAsync('bossbar', async () => {
      const bar = await BossBar.create('e2e-bar', { color: 'RED', style: 'SOLID', progress: 0.4 });
      try {
        await bar.addPlayer(uuid);
        await bar.setProgress(0.7);
        await bar.setTitle('e2e-bar-updated');
        await bar.setColor('BLUE');
        await bar.setVisible(true);
        await sleep(900); // 留给客户端观测 packet（断言在套件侧 client:bossbar）
        return `id=${bar.id} created → added → updated(title/progress/color)`;
      } finally {
        await bar.removePlayer(uuid).catch(() => {});
        await bar.destroy().catch(() => {});
        await sleep(300);
      }
    });
  },
};
