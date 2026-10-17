import { log } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

const NAME = 'e2e-tests';

/**
 * log 通道：三个级别各输出一条**可被套件观测**的标记行。
 * 结果不仅在插件侧断言（调用链不抛错），还随报告回传 logMarkers——
 * 套件据此在服务器输出中核验标记确实到达了控制台（日志只用于观测，不作为上报通道）。
 *
 * 同时核验 **`console.*` 这条独立路径**：`console` 由运行时引导脚本 init.js 注入
 *（`init.js` 的 Console 段把 log/warn/error/info 都接到 `$send('log', ...)`），
 * 与 `yeow-api` 的 `log.*` 是两条不同的入口，必须都能到达控制台。
 * 守护理由：`PluginThread.inject()` 里曾有一行 `console.log = function(){}`——它在
 * init.js **之前**执行且随后被 init.js 整体替换 console 对象，因此从未生效；但它是一处
 * 陷阱：一旦有人调整顺序或让 init.js 保留既有 console，全部 `console.log` 会无声消失。
 */
export const logSuite: Suite = {
  name: 'log',
  run({ rec }) {
    const consoleName = NAME + '-console';
    rec.check('log', () => {
      log.info(`[e2e-log] INFO ${NAME}`);
      log.warn(`[e2e-log] WARN ${NAME}`);
      log.error(`[e2e-log] ERROR ${NAME}`);
      return 'INFO/WARN/ERROR emitted';
    });
    rec.check('console', () => {
      console.log(`[e2e-log] INFO ${consoleName}`);
      console.warn(`[e2e-log] WARN ${consoleName}`);
      console.error(`[e2e-log] ERROR ${consoleName}`);
      return 'console.log/warn/error emitted (init.js console → log channel)';
    });
    rec.addLogMarker('INFO', NAME);
    rec.addLogMarker('WARN', NAME);
    rec.addLogMarker('ERROR', NAME);
    rec.addLogMarker('INFO', consoleName);
    rec.addLogMarker('WARN', consoleName);
    rec.addLogMarker('ERROR', consoleName);
  },
};
