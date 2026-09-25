import { log } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

const NAME = 'e2e-tests';

/**
 * log 通道：三个级别各输出一条**可被套件观测**的标记行。
 * 结果不仅在插件侧断言（调用链不抛错），还随报告回传 logMarkers——
 * 套件据此在服务器输出中核验标记确实到达了控制台（日志只用于观测，不作为上报通道）。
 */
export const logSuite: Suite = {
  name: 'log',
  run({ rec }) {
    rec.check('log', () => {
      log.info(`[e2e-log] INFO ${NAME}`);
      log.warn(`[e2e-log] WARN ${NAME}`);
      log.error(`[e2e-log] ERROR ${NAME}`);
      return 'INFO/WARN/ERROR emitted';
    });
    rec.meta.logMarkers = { INFO: NAME, WARN: NAME, ERROR: NAME };
  },
};
