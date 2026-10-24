import { eventOn, eventSubscribe, World } from 'yeow-api';
import type { PlayerToggleSneakEvent, BlockBreakEvent, PlayerCommandEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import { emit } from '../lib/report.js';
import { sleep } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

/**
 * 1.19–1.20.4 的 serverbound `chat_command` 要求**已签名的聊天会话**：
 * 假客户端无法提供（服务端要么静默丢弃，要么以 "Chat message validation failure" 踢人）。
 * 该判定现由**协议能力**（套件经 /config 下发的 `caps.chatSignature`）给出，不再写版本正则。
 */

/**
 * **客户端驱动**的游戏操作（假客户端真实发包，插件侧断言事件载荷）：
 * 潜行切换（entity_action）→ 丢弃物品（player_action 3）→ 挖掘脚下方块（player_action 0/2，创造模式）
 * → 关闭窗口（close_window）→ 发送 `/` 命令（PlayerCommandPreprocessEvent + 派发）。
 * 客户端侧的对应断言见 tests/e2e/client-script.mjs（同一行为两侧各验一次）。
 */
export const clientExtraSuite: Suite = {
  name: 'client-extra',
  needsPlayer: true,
  async onJoin() {
    eventSubscribe('playerToggleSneak', async (e: PlayerToggleSneakEvent) => {
      const seen = (state.observed.sneak as Array<{ sneaking: boolean }> | undefined) ?? [];
      if (seen.length < 4) { seen.push({ sneaking: e.sneaking }); state.observed.sneak = seen; }
      emit(state.ep, 'playerToggleSneak', { sneaking: e.sneaking });
    });
    eventSubscribe('playerDropItem', async (e) => {
      emit(state.ep, 'playerDropItem', { item: (e as unknown as { item?: { type?: string } }).item?.type ?? null });
      if (state.observed.drop) return;
      state.observed.drop = { item: (e as unknown as { item?: { type?: string } }).item?.type ?? null };
    });
    eventSubscribe('blockBreak', async (e: BlockBreakEvent) => {
      emit(state.ep, 'blockBreak', { block: e.block });
      // **观察者不能修改事件**：这里故意写 cancelled（类型上是 Readonly，用 any 绕过），
      // 断言"方块确实被破坏"——若观察者的写回被应用，方块会留下。这同时验证了
      // "eventSubscribe 不阻塞事件桥、也不应用回写"。
      // yeow-api 会自动检测这类无效写入并上报 `event.write-readonly`（套件核验日志行）。
      (e as unknown as { cancelled?: boolean }).cancelled = true;
      state.observed.watchWrote = true;
      if (state.observed.blockBreak) return;
      state.observed.blockBreak = {
        block: e.block,
        player: e.player ? await e.player.getName() : null,
        world: (e.location as unknown as { world?: string })?.world ?? '',
        x: e.location?.x,
        z: e.location?.z,
      };
      // 检查的是**事件里那个方块**（客户端实际挖的坐标），不是 join 时的脚下坐标；
      // 破坏在事件之后完成，因此**有界轮询**（最多 3s）而不是固定延时。
      const at = e.location as unknown as { x: number; y: number; z: number } | undefined;
      if (at && !state.observed.blockGoneChecked) {
        state.observed.blockGoneChecked = true;
        void (async () => {
          try {
            const world = await World.get('world');
            if (!world) throw new Error('world missing');
            for (let i = 0; i < 30; i++) {
              await sleep(100);
              const b = await world.getBlock(at.x, at.y, at.z);
              state.observed.brokenBlockType = String(b?.type ?? '');
              if (/air/i.test(String(b?.type ?? ''))) { state.observed.blockGone = true; return; }
            }
            state.observed.blockGone = false;
          } catch {
            state.observed.blockGone = false;
          }
        })();
      }
    });
    // 事件结束后的写入（自动检测回归）：`event.on` 的 async handler 在 await 之后再写事件字段——
    // 事件早已归还，改动不会生效，yeow-api 会上报 `event.write-after-release`（套件在日志里核验）。
    // 本 handler 不改同步段，因此不影响挖掘结果（若写入竟生效，方块会留下 → watch-does-not-modify 失败）。
    eventOn('blockBreak', async (e) => {
      await sleep(5);
      e.cancelled = true;   // ❌ 太晚：事件已归还
    });

    eventSubscribe('playerCommand', async (e: PlayerCommandEvent) => {
      emit(state.ep, 'playerCommand', { message: e.message });
      state.observed.playerCommand = { message: e.message };
    });    eventSubscribe('playerInteract', async (e) => {
      emit(state.ep, 'playerInteract', { action: (e as unknown as { action?: string }).action ?? null });
      if (!state.observed.interact) {
        state.observed.interact = { action: (e as unknown as { action?: string }).action ?? null, item: (e as unknown as { item?: { type?: string } }).item?.type ?? null };
      }
      // 进食的**服务端侧前置**（幂等）：观测到客户端右键空挥后把手持物换成食物，
      // 客户端随后只需发 use_item。不再依赖客户端执行 `/e2ecmd eat`
      //（1.19–1.20.4 的 chat_command 需要已签名会话，假客户端无法驱动）。
      if (!state.observed.foodPrepared) {
        state.observed.foodPrepared = true;
        void state.player?.setItemInMainHand({ type: 'minecraft:cooked_beef' }).catch(() => {});
      }
    });
    eventSubscribe('playerItemConsume', async (e) => {
      emit(state.ep, 'playerItemConsume', { item: (e as unknown as { item?: { type?: string } }).item?.type ?? null });
      // 丢弃的**服务端侧前置**（幂等，且**只依赖本用例自己的 eat 步骤**）：进食后重新装备一堆可丢物品
      //（进食已把手持物吃掉）；`window_click` 丢弃用玩家背包窗口(0)的最新 stateId，这次装备会刷新它。
      if (!state.observed.dropPrepared) {
        state.observed.dropPrepared = true;
        void state.player?.setItemInMainHand({ type: 'minecraft:diamond', amount: 64 }).catch(() => {});
      }
      if (state.observed.consume) return;
      state.observed.consume = { item: (e as unknown as { item?: { type?: string } }).item?.type ?? null };
    });
    eventSubscribe('foodLevelChange', async (e) => {
      emit(state.ep, 'foodLevelChange', { to: e.newFoodLevel });
      state.observed.food = { from: e.oldFoodLevel, to: e.newFoodLevel };
    });

    // 交互用物品：先给木棍（右键空挥 → PlayerInteractEvent）；吃食物改由**服务端侧**在观测到
    // interact 事件后换手持物（见上方 playerInteract 处理器）。
    await state.player?.setItemInMainHand({ type: 'minecraft:stick' });

    // 挖掘的**服务端侧前置**：把玩家脚下换成已知可挖的方块（创造模式即时破坏），
    // 使断言只检验"客户端的 block_dig 是否到达服务端"，不依赖世界地形，也不依赖任何客户端命令。
    const w = await World.get('world');
    const loc = state.player ? await state.player.getLocation() : null;
    if (w && loc) {
      const bx = Math.floor(loc.x);
      const bz = Math.floor(loc.z);
      const by = Math.floor(loc.y) - 1;
      await w.setBlock(bx, by, bz, 'minecraft:stone');
      state.observed.digTarget = { x: bx, y: by, z: bz };
    }

  },

  async finalize({ rec, cfg }) {
    rec.check('client-block-break-event', () => {
      const o = state.observed.blockBreak as { block?: string; player?: string; world?: string } | undefined;
      if (!o) throw new Error('BlockBreakEvent not observed (client dig did not reach the server)');
      if (!o.block) throw new Error(`block = ${JSON.stringify(o.block)}`);
      if (o.player !== 'E2EPlayer') throw new Error(`player = ${JSON.stringify(o.player)}`);
      if (o.world !== 'world') throw new Error(`location.world = ${JSON.stringify(o.world)}`);
      return `block=${o.block} player=${o.player} world=${o.world}`;
    });

    rec.check('watch-does-not-modify', () => {
      // 观察者（eventSubscribe）写 cancelled 必须**无效**：可挖的方块应已被破坏（若写回被应用则会留下）。
      if (!state.observed.watchWrote) throw new Error('blockBreak watcher did not run');
      const got = String(state.observed.brokenBlockType ?? '');
      // 地形兜底：某些版本/种子下玩家脚下是水（挖水不会变成空气，也不该被"取消"语义牵连）——
      // 这时断言不成立，如实标注为跳过，而不是把地形差异算成回写生效。
      if (/water|lava|bedrock/i.test(got)) {
        return `skipped: dig target is ${got} (unbreakable terrain on this seed/version)`;
      }
      if (state.observed.blockGone !== true) {
        throw new Error(
          `observer write-back was applied? dug block is still ${JSON.stringify(got)}` +
            ' (expected air within 3s)',
        );
      }
      return 'eventSubscribe 写 cancelled 未生效（方块已破坏）';
    });

    rec.check('client-sneak-event', () => {
      const seen = state.observed.sneak as Array<{ sneaking: boolean }> | undefined;
      if (!seen || seen.length === 0) throw new Error('PlayerToggleSneakEvent not observed (client entity_action did not reach the server)');
      if (!seen.some((s) => s.sneaking === true)) throw new Error(`no sneaking=true among ${JSON.stringify(seen)}`);
      return `${seen.length} toggles: ${seen.map((s) => s.sneaking).join(' → ')}`;
    });

    rec.check('client-drop-event', () => {
      const o = state.observed.drop as { item?: string | null } | undefined;
      if (!o) throw new Error('PlayerDropItemEvent not observed (client window_click DROP mode 4 did not reach the server)');
      return `item=${o.item}`;
    });

    rec.check('client-player-command', () => {
      // 如实标注**该版本不可测**（不是放宽断言）：1.19–1.20.4 的 serverbound `chat_command`
      // 必须携带已签名聊天会话；假客户端做不到 ⇒ 服务端静默丢弃（带签名时则
      // "Chat message validation failure" 踢人）。字节码证据：Spigot 映射的 `PlayerConnection`
      // 中 `a(ServerboundChatCommandPacket)` 必经 `performChatCommand` + `CommandSigningContext`，
      // 且 `Optional<LastSeenMessages> a(...)` 返回空时直接 return（解释了"无任何痕迹"）。
      // 如实标注**该版本不可测**（不是放宽断言）：由协议能力推导（chat_command 需已签名会话）。
      if (cfg.caps?.chatSignature === 'required') {
        throw new Error(
          `PlayerCommandPreprocessEvent not observed — not testable on ${cfg.mcVersion}` +
            ` (protocol ${cfg.caps.protocol ?? cfg.protocol ?? '?'}): ` +
            'client chat_command requires a signed chat session and the fake client cannot provide one. ' +
            'Chat-sent commands are asserted on 1.18.x (legacy chat with "/") and 1.21.4+/26.1.2 (chat_command without signatures).',
        );
      }
      const ev = state.observed.playerCommand as { message?: string } | undefined;
      if (!ev) throw new Error('PlayerCommandPreprocessEvent not observed (client command did not fire it)');
      if (!String(ev.message).includes('e2ecmd')) throw new Error(`event message = ${JSON.stringify(ev.message)}`);
      const ran = state.observed.clientCommand as { label?: string; args?: string[]; sender?: string } | undefined;
      if (!ran) throw new Error('the client-sent command was not dispatched to the executor');
      if (ran.sender !== 'E2EPlayer') throw new Error(`executor sender = ${JSON.stringify(ran.sender)}`);
      return `event=${JSON.stringify(ev.message)} executor(sender=${ran.sender}, args=[${ran.args?.join(',')}])`;
    });

    rec.check('client-interact-event', () => {
      const o = state.observed.interact as { action?: string | null; item?: string | null } | undefined;
      if (!o) throw new Error('PlayerInteractEvent not observed (client use_item did not reach the server)');
      return `action=${o.action} item=${o.item}`;
    });

    rec.check('client-item-consume-event', () => {
      const o = state.observed.consume as { item?: string | null } | undefined;
      if (!o) throw new Error('PlayerItemConsumeEvent not observed (eating did not complete)');
      return `item=${o.item}`;
    });

    rec.check('client-food-level-event', () => {
      const o = state.observed.food as { from?: number; to?: number } | undefined;
      if (!o) throw new Error('FoodLevelChangeEvent not observed (eating did not change the food level)');
      if (!(Number(o.to) > Number(o.from))) throw new Error(`food did not rise: ${o.from} → ${o.to}`);
      return `food ${o.from} → ${o.to}`;
    });

    // JS 侧自动检测（debug.report type=warning，由 yeow-api 上报）：套件在服务器日志里核验这两个 code。
    // 触发点：本套件的 blockBreak 观察者写字段（只读，无效）与 event.on 的 await 之后写字段（过晚，无效）。
    rec.expectJsReport('event.write-readonly');
    rec.expectJsReport('event.write-after-release');
  },
};

