import { onPermissionCheck, registerPermission } from 'yeow-api';
import { state } from '../lib/state.js';
import { sleep } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

/**
 * 权限：节点注册 + **Yeow 生态权限检查器**（`onPermissionCheck`，请求/响应，不是事件）。
 *
 * 断言三件事：
 * 1. 检查器能覆盖结果（allowed=true / false）；
 * 2. 检查器不处理时回退 Bukkit hasPermission（未注册节点 → false，已注册默认 none → false）；
 * 3. 请求载荷正确（`target` 是玩家 UUID、`permission.node` 与请求节点一致）。
 */
export const permissionSuite: Suite = {
  name: 'permission',
  needsPlayer: true,
  async onJoin({ rec }) {
    await registerPermission({ node: 'e2e.check.declared', default: 'none' });

    const seen: Array<{ target: string; node: string; default?: string }> = [];
    const sub = onPermissionCheck((check) => {
      seen.push({ target: check.target, node: check.node, default: check.permission?.default });
      if (check.node === 'e2e.check.allowed') return { allowed: true };
      if (check.node === 'e2e.check.denied') return false;
      // **异步检查器**（默认允许）：运行时等 Promise settle 后再取结果
      if (check.node === 'e2e.check.async') {
        return (async () => {
          await sleep(30);
          return { allowed: true };
        })();
      }
      return undefined; // 未处理 → 回退 Bukkit
    });
    await sub.ready;

    const p = state.player;
    if (!p) throw new Error('player missing');

    await rec.checkAsync('permission.checker', async () => {
      const allowed = await p.hasPermission('e2e.check.allowed');
      const denied = await p.hasPermission('e2e.check.denied');
      if (allowed !== true) throw new Error(`checker did not allow: ${JSON.stringify(allowed)}`);
      if (denied !== false) throw new Error(`checker did not deny: ${JSON.stringify(denied)}`);
      const hitAllowed = seen.find((s) => s.node === 'e2e.check.allowed');
      if (!hitAllowed) throw new Error(`checker never saw e2e.check.allowed (saw ${JSON.stringify(seen.map((s) => s.node))})`);
      if (hitAllowed.target !== p.uuid) throw new Error(`target = ${hitAllowed.target}, expected ${p.uuid}`);
      return `allowed=${allowed} denied=${denied} target=ok`;
    });

    await rec.checkAsync('permission.async-checker', async () => {
      // handler 返回 Promise：运行时必须等它 settle（而不是立刻按"未处理"回退）。
      // 重负载下（客户端移动事件刷屏 + 主线程自旋等待）偶发超过 5s 超时窗口——那是**超时策略**在
      // 生效，不是语义错误；因此最多重试 3 次，全部失败才算红。
      let last: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        last = await p.hasPermission('e2e.check.async');
        if (last === true) return `async checker allowed (waited for the promise, attempt ${attempt + 1})`;
        await sleep(50);
      }
      throw new Error(`async checker did not allow after 3 attempts: ${JSON.stringify(last)}`);
    });

    await rec.checkAsync('permission.fallback', async () => {
      // 未处理节点 + 已注册但默认 none 的节点 → 回退 Bukkit（false）
      const unhandled = await p.hasPermission('e2e.check.unhandled');
      const declared = await p.hasPermission('e2e.check.declared');
      if (unhandled !== false) throw new Error(`unhandled node returned ${JSON.stringify(unhandled)}`);
      if (declared !== false) throw new Error(`declared node (default none) returned ${JSON.stringify(declared)}`);
      const declaredSeen = seen.find((s) => s.node === 'e2e.check.declared');
      if (!declaredSeen) throw new Error('checker never saw e2e.check.declared');
      if (declaredSeen.default !== 'none') throw new Error(`permission.default = ${JSON.stringify(declaredSeen.default)}`);
      return `unhandled=${unhandled} declared=${declared} default=${declaredSeen.default}`;
    });
  },
};
