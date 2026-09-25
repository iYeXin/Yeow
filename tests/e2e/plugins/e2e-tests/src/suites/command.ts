import { registerCommand, dispatchCommandSync, Player } from 'yeow-api';
import { state } from '../lib/state.js';
import { waitFor } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

/**
 * 命令能力：注册（executor + completer）、控制台派发同步执行、
 * 以及由**假客户端**发起的 Tab 补全请求（补全结果在 client-script 侧断言）。
 */
export const commandSuite: Suite = {
  name: 'command',
  async run({ rec }) {
    rec.check('command-register', () => {
      const ok = registerCommand('e2ecmd', {
        description: 'e2e command',
        usage: '/e2ecmd <a> <b>',
        executor: (payload) => {
          state.observed.command = {
            label: payload.label,
            args: payload.args,
            sender: payload.sender === 'CONSOLE' ? 'CONSOLE' : (payload.sender as Player).name,
          };
        },
        completer: (sender, args) => {
          state.observed.completer = { sender: sender === 'CONSOLE' ? 'CONSOLE' : (sender as Player).name, args };
          return ['alpha', 'beta', 'gamma'];
        },
      });
      if (!ok) throw new Error('registerCommand returned false');
      return 'e2ecmd registered';
    });

    await rec.checkAsync('command-executor', async () => {
      dispatchCommandSync('e2ecmd hello world');
      const got = await waitFor(() => !!state.observed.command, 5000);
      if (!got) throw new Error('command executor not invoked within 5s');
      const c = state.observed.command as { label: string; args: string[]; sender: string };
      if (c.label !== 'e2ecmd' || c.args.join(',') !== 'hello,world') throw new Error(`unexpected payload ${JSON.stringify(c)}`);
      return `label=${c.label} args=[${c.args.join(',')}] sender=${c.sender}`;
    });
  },

  // Tab 补全由客户端发起（client-script 同时断言收到的 matches）
  finalize({ rec }) {
    rec.check('command-completer', () => {
      const c = state.observed.completer as { args: string[] } | undefined;
      if (!c) throw new Error('completer never invoked (client tab-complete request did not reach the plugin)');
      return `args=[${c.args.join(',')}] → alpha,beta,gamma`;
    });
  },
};
