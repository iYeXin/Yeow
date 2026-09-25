import { getEnv } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

/** env 通道：运行时环境信息（同步；含微秒精度时间戳与插件数据目录）。 */
export const envSuite: Suite = {
  name: 'env',
  run({ rec }) {
    rec.check('env', () => {
      const e = getEnv();
      if (typeof e.timestamp !== 'number' || !Number.isFinite(e.timestamp)) throw new Error('env.timestamp is not a finite number');
      if (typeof e.minecraftVersion !== 'string' || !e.minecraftVersion) throw new Error('env.minecraftVersion');
      if (!e.yeow || typeof e.yeow.version !== 'string') throw new Error('env.yeow.version');
      if (typeof e.arch !== 'string' || !e.arch) throw new Error('env.arch');
      if (typeof e.pluginDir !== 'string' || !e.pluginDir.includes('/')) throw new Error('env.pluginDir');
      if (typeof e.cpus !== 'number' || e.cpus <= 0) throw new Error('env.cpus');
      return `mc=${e.minecraftVersion} yeow=${e.yeow.version} arch=${e.arch} dir=${e.pluginDir}`;
    });
  },
};
