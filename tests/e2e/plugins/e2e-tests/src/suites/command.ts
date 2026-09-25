import { registerCommand, dispatchCommandSync, Player, World } from 'yeow-api';import { state } from '../lib/state.js';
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
          const sender = payload.sender === 'CONSOLE' ? 'CONSOLE' : (payload.sender as Player).name;
          state.observed.command = { label: payload.label, args: payload.args, sender };
          // 控制台派发单独记录：假玩家可能在静态阶段就跑过 performCommand/命令，
          // 共用同一个槽位会让 command-executor 断言读到别的命令（实测竞态）
          if (sender === 'CONSOLE') state.observed.consoleCommand = { label: payload.label, args: payload.args };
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
              sender: (payload.sender as Player).name,
            };
            // `/e2ecmd eat`：把手持物换成食物，供客户端 use_item 触发 PlayerItemConsumeEvent
            //（客户端↔插件的确定性握手——避免用 sleep 猜时序）
            if (payload.args?.[0] === 'eat') {
              void (payload.sender as Player).setItemInMainHand({ type: 'minecraft:cooked_beef' }).catch(() => {});
            }
            // `/e2ecmd dropgem`：在玩家**当前**位置掉落绿宝石 → 服务端自动拾取（确定性；
            // 固定在玩家静止的客户端阶段触发，避免早期掉落时玩家仍在移动导致落点错开）
            if (payload.args?.[0] === 'dropgem') {
              const pl = payload.sender as Player;
              const loc = pl.location;
              const w = World.getSync('world');
              if (w && loc) void w.dropItem(loc.x, loc.y, loc.z, 'minecraft:emerald', 1).catch(() => {});
            }
            // `/e2ecmd tpme`：由控制台执行 `tp` —— 确定性触发 PlayerTeleportEvent（两平台一致，
            // 且不依赖 player.teleport → teleportAsync 路径的事件语义）
            if (payload.args?.[0] === 'tpme') {
              dispatchCommandSync(`tp ${(payload.sender as Player).name} ~ ~5 ~`);
            }
          }
        },
        completer: (sender, args) => {
          state.observed.completer = { sender: sender === 'CONSOLE' ? 'CONSOLE' : (sender as Player).name, args };
          return ['alpha', 'beta', 'gamma'];
        },
      });
      if (!ok) throw new Error('registerCommand returned false');
      state.observed.commandRegistered = true;
      return 'e2ecmd registered';
    });

    await rec.checkAsync('command-executor', async () => {
      dispatchCommandSync('e2ecmd hello world');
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
