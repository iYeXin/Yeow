import { getEnv } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

/** env 通道：运行时环境信息（**纯本地读取**，无往返；不含时间戳——需要时间用 `Date.now()`）。 */
export const envSuite: Suite = {
  name: 'env',
  run({ rec }) {
    rec.check('env', () => {
      const e = getEnv();
      if (typeof e.minecraftVersion !== 'string' || !e.minecraftVersion) throw new Error('env.minecraftVersion');
      if (!e.yeow || typeof e.yeow.version !== 'string') throw new Error('env.yeow.version');
      if (typeof e.arch !== 'string' || !e.arch) throw new Error('env.arch');
      if (typeof e.pluginDir !== 'string' || !e.pluginDir.includes('/')) throw new Error('env.pluginDir');
      if (typeof e.cpus !== 'number' || e.cpus <= 0) throw new Error('env.cpus');
      // 时间戳已从环境信息移除：这里顺带确认本地时钟可用（不依赖 env）
      if (typeof Date.now() !== 'number' || !Number.isFinite(Date.now())) throw new Error('Date.now unavailable');
      if ('timestamp' in e) throw new Error('env.timestamp should not exist anymore');
      return `mc=${e.minecraftVersion} yeow=${e.yeow.version} arch=${e.arch} dir=${e.pluginDir}`;
    });
  },
};
