import { getVersionSync, getMaxPlayersSync, getMotdSync, getTpsSync, broadcastSync } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

/** server 通道：版本/MOTD/最大玩家/TPS（TPS 为 Paper 指标，其他平台降级不失败）。 */
export const serverSuite: Suite = {
  name: 'server',
  run({ rec }) {
    rec.check('server', () => {
      const version = getVersionSync();
      const max = getMaxPlayersSync();
      const motd = getMotdSync();
      let tps1m: number | string = 'n/a';
      try {
        const tps = getTpsSync();
        if (tps && typeof tps.tps1m === 'number') tps1m = tps.tps1m;
      } catch { /* platform without TPS (e.g. Folia) */ }
      if (typeof version !== 'string' || version.length === 0) throw new Error('server.getVersion');
      if (typeof max !== 'number' || max <= 0) throw new Error('server.getMaxPlayers');
      if (typeof motd !== 'string') throw new Error('server.getMotd');
      return `version=${version} max=${max} tps1m=${tps1m} motd=${JSON.stringify(motd).slice(0, 40)}`;
    });

    // broadcast 返回后控制台应出现该文本（套件侧不校验文本，仅验证调用链不抛错）
    rec.check('server.broadcast', () => {
      broadcastSync('E2E broadcast');
      return 'broadcastSync ok';
    });
  },
};
