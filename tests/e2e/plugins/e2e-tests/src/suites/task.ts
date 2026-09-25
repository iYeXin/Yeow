import { call, callBatch, post } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

/** task 通道：同步调用、批量调用、异步 post，以及 debug.payload 往返回显。 */
export const taskSuite: Suite = {
  name: 'task',
  async run({ rec }) {
    rec.check('task', () => {
      const v = call<string>('server.getVersion');
      if (typeof v !== 'string' || !v) throw new Error('server.getVersion returned non-string');
      return `version=${v}`;
    });

    rec.check('task-batch', () => {
      const r = callBatch([{ type: 'server.getVersion' }, { type: 'server.getVersion' }]);
      if (!Array.isArray(r) || r.length !== 2 || r[0] !== r[1]) throw new Error('batch mismatch');
      return `[${String(r[0])}, ${String(r[1])}]`;
    });

    await rec.checkAsync('task-async', async () => {
      const v = await post<string>('server.getVersion');
      if (typeof v !== 'string' || !v) throw new Error('async server.getVersion failed');
      return `post ok (${v.slice(0, 20)}…)`;
    });

    rec.check('debug-payload', () => {
      const p = { type: 'world.setBlock', params: { world: 'world', x: 100, y: 60, z: 100, blockType: 'minecraft:air' } };
      const echo = $send('debug', 'payload', p);
      if (JSON.stringify(echo) !== JSON.stringify(p)) throw new Error('echo mismatch');
      return `${Object.keys(p.params).length} params echoed`;
    });

    // 错误形状：未知任务类型在 Java 侧抛 IllegalArgumentException → 调度器 errObject → JS 侧抛 Error
    //（Paper 报 "Unknown: …"，Folia 的路由器报 "Not implemented on folia: …"——两者都表示未知任务）
    rec.check('task-error-shape', () => {
      try {
        call('e2e.task.does.not.exist');
        throw new Error('expected an unknown task type to fail');
      } catch (e) {
        const err = e as { message?: string };
        const msg = String(err.message ?? '');
        if (!/Unknown|Not implemented/.test(msg)) throw new Error(`unexpected error: ${msg}`);
        return msg.slice(0, 70);
      }
    });
  },
};
