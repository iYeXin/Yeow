import { listen, respond } from 'yeow-api';
import { state } from '../lib/state.js';
import type { Suite } from '../lib/suite.js';

/**
 * 网络能力：
 *   - `fetch`（polyfill 全局）：请求套件端点，验证统一上行帧（旧写法会把 {t,p} 信封当 t → Unknown http op）
 *   - `httpServer`：插件自建 HTTP server，套件从**进程外**请求它（协同：两侧各验一次）
 */
export const netSuite: Suite = {
  name: 'net',
  async run({ rec, ep }) {
    await rec.checkAsync('fetch', async () => {
      const r = await fetch(`${ep.base}/config`);
      if (!r.ok) throw new Error(`fetch not ok: status=${r.status}`);
      const cfg = await r.json() as { clients?: number; blockBench?: boolean };
      if (typeof cfg.clients !== 'number') throw new Error(`unexpected config body: ${JSON.stringify(cfg)}`);
      return `status=${r.status} clients=${cfg.clients} blockBench=${cfg.blockBench}`;
    });

    await rec.checkAsync('httpServer', async () => {
      const res = await listen((req) => {
        state.httpHits++;
        state.httpLastQuery = String(req.query ?? '');
        // `/hang`：**故意不 respond**——用于验证运行时会把从未应答的请求清扫掉（503 关闭），
        // 且热重载后该清扫仍然生效（见套件的 httpSweepProbe）。
        if (String(req.path ?? '') === '/hang') { state.httpHangs++; return; }
        respond(String(req.serverId), String(req.connId), {
          status: 200,
          body: `pong:${state.httpLastQuery}`,
          headers: { 'content-type': 'text/plain' },
        });
      }, 0);
      if (!res || !res.port) throw new Error(`listen failed: ${JSON.stringify(res)}`);
      state.httpPort = res.port;
      return `listening on ${res.port}`;
    });
  },

  // 套件在 /ready 后从外部请求该 server —— 断言 handler 确实收到了请求
  finalize({ rec }) {
    rec.check('httpServer-request', () => {
      if (state.httpHits <= 0) throw new Error('no inbound request observed by the plugin http server');
      if (!state.httpLastQuery.includes('from=harness')) throw new Error(`unexpected query: ${state.httpLastQuery}`);
      return `hits=${state.httpHits} query=${state.httpLastQuery}`;
    });
  },
};
