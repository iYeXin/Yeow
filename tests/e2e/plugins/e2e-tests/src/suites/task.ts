import { post, postBatch } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

/**
 * task 通道：**同步机制基线**（手写 `$send`——它不再是公开 API，但机制仍在，且是唯一的
 * 规范保证的同步形态）、异步 `post`、批量 `postBatch` 与 `debug.payload` 回显。
 */
export const taskSuite: Suite = {
  name: 'task',
  async run({ rec }) {
    // 同步请求/响应机制（内部实现，非 API）：`$send` 直接返回结果
    rec.check('task-sync-mechanism', () => {
      const v = $send('task', 'server.getVersion', { params: {} }) as string;
      if (typeof v !== 'string' || !v) throw new Error('server.getVersion returned non-string');
      return `version=${v}`;
    });

    await rec.checkAsync('task-batch', async () => {
      const r = await postBatch<string>([{ type: 'server.getVersion' }, { type: 'server.getVersion' }]);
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

    // 错误形状：未知任务类型在 Java 侧统一抛 NotImplementedException → 调度器 errObject。
    // 错误对象统一为 { err, code, type, task, stack }：未实现 = code "not-implemented"，
    // err 文案与平台无关（Not implemented: <type>），插件不再需要解析平台名/文案。
    await rec.checkAsync('task-error-shape', async () => {
      try {
        await post('e2e.task.does.not.exist');
        throw new Error('expected an unknown task type to fail');
      } catch (e) {
        const err = e as { message?: string; code?: string };
        const msg = String(err.message ?? '');
        if (err.code !== 'not-implemented') throw new Error(`expected code not-implemented, got ${String(err.code)} (${msg})`);
        if (msg !== '[NotImplementedException] Not implemented: e2e.task.does.not.exist') {
          throw new Error(`unexpected error: ${msg}`);
        }
        return `${err.code} · ${msg.slice(0, 70)}`;
      }
    });
  },
};
