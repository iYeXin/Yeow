import { registerCommand, dispatchCommand, Player } from 'yeow-api';
import { state } from '../lib/state.js';
import { registerSharedProbeCommand } from '../lib/probe-command.js';
import { waitFor } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

/**
 * 命令能力：注册（executor + completer）、控制台派发执行、
 * 以及由**假客户端**发起的 Tab 补全请求（补全结果在 client-script 侧断言）。
 */
export const commandSuite: Suite = {
  name: 'command',
  async run({ rec }) {
    await rec.checkAsync('command-register', async () => {
      await registerCommand('e2ecmd', {
        description: 'e2e command',
        usage: '/e2ecmd <a> <b>',
        // executor 可以是 async：回调包装会把返回的 Promise 接到 reportError
        executor: async (payload) => {
          const senderName = payload.sender === 'CONSOLE' ? 'CONSOLE' : await (payload.sender as Player).getName();
          state.observed.command = { label: payload.label, args: payload.args, sender: senderName };
          // 控制台派发单独记录：假玩家可能在静态阶段就跑过 performCommand/命令，
          // 共用同一个槽位会让 command-executor 断言读到别的命令（实测竞态）
          if (senderName === 'CONSOLE') state.observed.consoleCommand = { label: payload.label, args: payload.args };
          // player.performCommand 的到达证明（事件断言见 extra-events：performCommand **不触发**
          // PlayerCommandPreprocessEvent——该事件只对客户端发送的 `/` 消息触发，由客户端协同覆盖）
          if (payload.args?.[0] === 'perform-check') {
            state.observed.performCommand = { label: payload.label, args: payload.args };
          }
          // 客户端（假玩家）发送的命令：单独记录，供 client-extra 断言 sender/args
          if (payload.sender !== 'CONSOLE') {
            state.observed.clientCommand = {
              label: payload.label,
              args: payload.args,
              sender: senderName,
            };
            // `/e2ecmd eat`：把手持物换成食物，供客户端 use_item 触发 PlayerItemConsumeEvent
            //（客户端↔插件的确定性握手——避免用 sleep 猜时序）
            if (payload.args?.[0] === 'eat') {
              void (payload.sender as Player).setItemInMainHand({ type: 'minecraft:cooked_beef' }).catch(() => {});
            }
            // `/e2ecmd tpme`：由控制台执行 `tp` —— 确定性触发 PlayerTeleportEvent（两平台一致，
            // 且不依赖 player.teleport → teleportAsync 路径的事件语义）
            if (payload.args?.[0] === 'tpme') {
              await dispatchCommand(`tp ${senderName} ~ ~5 ~`);
            }
          }
        },
        // 补全回调**必须同步返回**（自动模式不等待 Promise）：这里不取名（那是一次往返），
        // 用 uuid 记录调用方即可——断言只看 args。
        completer: (sender, args) => {
          state.observed.completer = { sender: sender === 'CONSOLE' ? 'CONSOLE' : (sender as Player).uuid, args };
          return ['alpha', 'beta', 'gamma'];
        },
      });
      state.observed.commandRegistered = true;
      return 'e2ecmd registered';
    });

    await rec.checkAsync('command-executor', async () => {
      await dispatchCommand('e2ecmd hello world');
      // 等**期望的**载荷（不是"任意命令"）——玩家命令可能先到，共用槽位会误判
      const got = await waitFor(() => {
        const c = state.observed.consoleCommand as { args?: string[] } | undefined;
        return !!c && c.args?.join(',') === 'hello,world';
      }, 5000);
      if (!got) throw new Error(`console dispatch not observed within 5s (saw ${JSON.stringify(state.observed.consoleCommand ?? null)})`);
      const c = state.observed.consoleCommand as { label: string; args: string[] };
      if (c.label !== 'e2ecmd') throw new Error(`unexpected label ${JSON.stringify(c.label)}`);
      return `label=${c.label} args=[${c.args.join(',')}] sender=CONSOLE`;
    });

    // 跨插件同名命令的**注销归属**探针（套件侧在报告到齐后卸载 minimal 并复核本命令仍可解析）。
    // 注册逻辑抽到 lib/probe-command.ts：重进入路径（`/yeow reload` 之后）也必须注册它。
    await rec.checkAsync('command-shared-register', async () => {
      await registerSharedProbeCommand();
      return 'e2eshared registered (same name as minimal)';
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
