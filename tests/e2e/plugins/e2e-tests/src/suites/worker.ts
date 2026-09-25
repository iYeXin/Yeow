import { createWorker } from 'yeow-api';
import { getAssetsPath } from 'yeow-dev';
import { waitFor } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

interface WorkerReply {
  from?: string;
  kind?: string;
  echo?: { op?: string; n?: number };
  workerId?: string;
  plugin?: string;
}

/**
 * worker 通道（虚拟插件）：生命周期（create/load/reload/unload/destroy）、双向消息、
 * 独立上下文身份、重复名与卸载后发送的错误路径。
 */
export const workerSuite: Suite = {
  name: 'worker',
  async run({ rec }) {
    const entry = getAssetsPath('worker/ping.js');
    const w = createWorker({ name: 'e2e-worker', entry });
    const inbox: WorkerReply[] = [];
    w.onMessage((m: WorkerReply) => inbox.push(m));

    await rec.checkAsync('worker-load-echo', async () => {
      await w.load();
      await w.postMessage({ op: 'echo', n: 1 });
      if (!(await waitFor(() => inbox.length >= 1, 8000))) throw new Error(`no reply from worker (inbox=${JSON.stringify(inbox)})`);
      const m = inbox[0];
      if (m?.kind !== 'echo' || m?.echo?.n !== 1) throw new Error(`unexpected reply: ${JSON.stringify(inbox)}`);
      return JSON.stringify(m);
    });

    await rec.checkAsync('worker-identity', async () => {
      await w.postMessage({ op: 'identity' });
      if (!(await waitFor(() => inbox.some((m) => m?.kind === 'identity'), 8000))) throw new Error(`no identity reply (inbox=${JSON.stringify(inbox)})`);
      const m = inbox.find((x) => x.kind === 'identity')!;
      if (m.workerId !== 'e2e-worker') throw new Error(`workerId=${JSON.stringify(m.workerId)}`);
      if (m.plugin !== 'e2e-tests.e2e-worker') throw new Error(`plugin=${JSON.stringify(m.plugin)} (expected e2e-tests.e2e-worker)`);
      return `workerId=${m.workerId} plugin=${m.plugin}`;
    });

    await rec.checkAsync('worker-reload', async () => {
      await w.reload();
      const before = inbox.length;
      await w.postMessage({ op: 'echo', n: 2 });
      if (!(await waitFor(() => inbox.length > before, 8000))) throw new Error('no reply after reload');
      const m = inbox[inbox.length - 1];
      if (m?.echo?.n !== 2) throw new Error(`reply after reload: ${JSON.stringify(m)}`);
      return 'reloaded, echo n=2 ok';
    });

    rec.check('worker-duplicate-name', () => {
      try {
        createWorker({ name: 'e2e-worker', entry });
        throw new Error('duplicate createWorker should throw');
      } catch (e) {
        const msg = String((e as { message?: string })?.message ?? e);
        if (!msg.includes('duplicate')) throw e;
        return msg.slice(0, 70);
      }
    });

    await rec.checkAsync('worker-unload-send-rejected', async () => {
      await w.unload();
      let rejected = false;
      try { await w.postMessage({ op: 'echo', n: 3 }); } catch { rejected = true; }
      if (!rejected) throw new Error('postMessage after unload should reject');
      await w.destroy();
      return 'unloaded (postMessage rejected), destroyed';
    });

    rec.check('worker-recreate-after-destroy', () => {
      const w2 = createWorker({ name: 'e2e-worker', entry });
      if (!w2 || !w2.id) throw new Error('recreate after destroy failed');
      return 'same worker name reusable after destroy';
    });
  },
};
