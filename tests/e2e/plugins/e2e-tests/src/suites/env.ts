import { getEnv, supports } from 'yeow-api';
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
      // 三档规范能力（Core/Standard/Extension）：spec.level + 逐项 capabilities；旧运行时按 Core-only 兜底。
      if (!e.spec || !['none', 'core', 'standard', 'extension'].includes(e.spec.level)) throw new Error('env.spec.level');
      if (!e.capabilities || typeof e.capabilities.tasks !== 'object' || typeof e.capabilities.events !== 'object') {
        throw new Error('env.capabilities');
      }
      const taskSupport = supports('task:server.getVersion');
      if (taskSupport === 'none') throw new Error('supports(task:server.getVersion) = none');
      if (supports('task:definitely.not.a.task') !== 'none') throw new Error('supports(unknown task) should be none');
      if (supports('event:definitelyNotAnEvent') !== 'none') throw new Error('supports(unknown event) should be none');
      // 能力模型同样覆盖 text / formats / values（文本特性、格式、值域）
      const extraSupports = {
        text: supports('text:gradient'),
        format: supports('format:item-meta-full'),
        value: supports('value:game-rules'),
      };
      for (const [kind, v] of Object.entries(extraSupports)) {
        if (!['full', 'approx', 'none'].includes(v)) throw new Error(`supports(${kind}) invalid: ${String(v)}`);
      }
      if (supports('text:definitely-not-a-text-feature') !== 'none') throw new Error('supports(unknown text) should be none');
      if (supports('format:definitely-not-a-format') !== 'none') throw new Error('supports(unknown format) should be none');
      if (supports('value:definitely-not-a-value') !== 'none') throw new Error('supports(unknown value) should be none');
      return `mc=${e.minecraftVersion} yeow=${e.yeow.version} arch=${e.arch} dir=${e.pluginDir} spec=${e.spec.level} task=${taskSupport} text=${extraSupports.text} format=${extraSupports.format} value=${extraSupports.value}`;
    });
  },
};
