import { registerService, getService, hasService, ServiceReply } from 'yeow-api';
import type { PluginService } from 'yeow-api';
import { waitFor } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

/**
 * service 通道（插件服务）：注册 → 请求/响应（含 ServiceReply 头）、订阅/发布、
 * hasService 与未知服务的错误路径、注销。
 * 同一插件自请求即可覆盖注册表 + 路由 + 回调投递全链路（无需第二个插件）。
 */
export const serviceSuite: Suite = {
  name: 'service',
  async run({ rec }) {
    let owner: PluginService | null = null;
    const events: Array<{ body: unknown; eventPath: string }> = [];

    await rec.checkAsync('service-register-request', async () => {
      owner = await registerService('e2e-svc', (path, body) => {
        if (path === '/headers') return new ServiceReply({ answered: true }, { 'x-e2e': 'yes' });
        return { path, echo: body, from: 'plugin' };
      });
      const consumer = await getService(owner.id);
      const res = await consumer.request('/hello', { body: { n: 7 } });
      if (!res.ok || res.status !== 200) throw new Error(`status=${res.status} ok=${res.ok}`);
      const payload = await res.json() as { path?: string; echo?: { n?: number } };
      if (payload.path !== '/hello' || payload.echo?.n !== 7) throw new Error(`unexpected body: ${JSON.stringify(payload)}`);
      return `${owner.id} → ${JSON.stringify(payload)}`;
    });

    await rec.checkAsync('service-reply-headers', async () => {
      const consumer = await getService(owner!.id);
      const res = await consumer.request('/headers');
      const payload = await res.json() as { answered?: boolean };
      if (payload.answered !== true) throw new Error(`body: ${JSON.stringify(payload)}`);
      if (res.headers['x-e2e'] !== 'yes') throw new Error(`headers: ${JSON.stringify(res.headers)}`);
      return `headers=${JSON.stringify(res.headers)}`;
    });

    await rec.checkAsync('service-subscribe-publish', async () => {
      const off = owner!.subscribe('/e2e/evt', (body, eventPath) => { events.push({ body, eventPath }); });
      owner!.publish('/e2e/evt', { tick: 1 });
      if (!(await waitFor(() => events.length > 0, 5000))) throw new Error('publish not delivered to the subscriber');
      off();
      return JSON.stringify(events[0]);
    });

    await rec.checkAsync('service-has-and-missing', async () => {
      if (!(await hasService(owner!.id))) throw new Error('hasService false for a registered service');
      try {
        await getService('e2e-does-not-exist');
        throw new Error('getService should reject for an unknown id');
      } catch (e) {
        const msg = String((e as { message?: string })?.message ?? e);
        if (!msg.includes('not found')) throw e;
      }
      return 'has=true; unknown id rejected';
    });

    await rec.checkAsync('service-unregister', async () => {
      await owner!.unregister();
      if (await hasService(owner!.id)) throw new Error('service still exists after unregister');
      return 'unregistered (hasService=false)';
    });
  },
};
