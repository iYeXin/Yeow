import { eventOn, World } from 'yeow-api';
import type { PlayerToggleSneakEvent, BlockBreakEvent, InventoryCloseEvent, PlayerCommandEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import type { Suite } from '../lib/suite.js';

/**
 * 1.19–1.20.4 的 serverbound `chat_command` 要求**已签名的聊天会话**：
 * 假客户端无法提供（服务端要么静默丢弃，要么以 "Chat message validation failure" 踢人）。
 * 1.18.x 走 legacy `chat`（带 `/` 前缀）、1.21.4+/26.1.2 的 `chat_command` 只有 `{command}`，都不受影响。
 */
function needsSignedChat(mcVersion: string): boolean {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(mcVersion ?? ''));
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3] ?? 0);
  if (major !== 1) return false; // 26.x 采用新命名，不再要求签名
  if (minor === 19) return true;
  return minor === 20 && patch <= 4;
}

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
    eventOn('playerToggleSneak', async (e: PlayerToggleSneakEvent) => {
      const seen = (state.observed.sneak as Array<{ sneaking: boolean }> | undefined) ?? [];
      if (seen.length < 4) { seen.push({ sneaking: e.sneaking }); state.observed.sneak = seen; }
    });
    eventOn('playerDropItem', async (e) => {
      if (state.observed.drop) return;
      state.observed.drop = { item: (e as unknown as { item?: { type?: string } }).item?.type ?? null };
    });
    eventOn('blockBreak', async (e: BlockBreakEvent) => {
      if (state.observed.blockBreak) return;
      state.observed.blockBreak = {
        block: e.block,
        player: e.player?.name,
        world: (e.location as unknown as { world?: string })?.world ?? '',
        x: e.location?.x,
        z: e.location?.z,
      };
    });
    eventOn('inventoryClose', async (e: InventoryCloseEvent) => {
      if (!state.observed.inventoryClose) {
        state.observed.inventoryClose = { inventoryType: e.inventoryType, inventoryId: e.inventoryId ?? null };
      }
      // 丢弃的**服务端侧前置**：关闭窗口之后客户端下一步就是丢弃，这里给手持槽重新装备一堆可丢物品。
      // 必要性：进食步骤已经把食物吃掉（手持为空），而 `window_click` 的丢弃用的是**玩家背包窗口**
      // （windowId 0）与其 stateId —— 这次装备会产生新的 set_slot，刷新客户端侧记录的 stateId。
      if (!state.observed.dropPrepared) {
        state.observed.dropPrepared = true;
        void state.player?.setItemInMainHand({ type: 'minecraft:diamond', amount: 64 }).catch(() => {});
      }
    });
    eventOn('playerCommand', async (e: PlayerCommandEvent) => {
      state.observed.playerCommand = { message: e.message };
    });
    eventOn('playerInteract', async (e) => {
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
    eventOn('playerItemConsume', async (e) => {
      if (state.observed.consume) return;
      state.observed.consume = { item: (e as unknown as { item?: { type?: string } }).item?.type ?? null };
    });
    eventOn('foodLevelChange', async (e) => {
      state.observed.food = { from: e.oldFoodLevel, to: e.newFoodLevel };
    });

    // 交互用物品：先给木棍（右键空挥 → PlayerInteractEvent）；吃食物改由**服务端侧**在观测到
    // interact 事件后换手持物（见上方 playerInteract 处理器）。
    await state.player?.setItemInMainHand({ type: 'minecraft:stick' });

    // 挖掘的**服务端侧前置**：把玩家脚下换成已知可挖的方块（创造模式即时破坏），
    // 使断言只检验"客户端的 block_dig 是否到达服务端"，不依赖世界地形，也不依赖任何客户端命令。
    const w = World.getSync('world');
    const loc = state.player?.location;
    if (w && loc) {
      const bx = Math.floor(loc.x);
      const bz = Math.floor(loc.z);
      const by = Math.floor(loc.y) - 1;
      w.setBlockSync(bx, by, bz, 'minecraft:stone');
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


    rec.check('client-inventory-close-event', () => {
      const o = state.observed.inventoryClose as { inventoryType?: string; inventoryId?: string | null } | undefined;
      if (!o) throw new Error('InventoryCloseEvent not observed (client close_window did not reach the server)');
      return `inventoryType=${o.inventoryType} inventoryId=${o.inventoryId}`;
    });

    rec.check('client-player-command', () => {
      // 如实标注**该版本不可测**（不是放宽断言）：1.19–1.20.4 的 serverbound `chat_command`
      // 必须携带已签名聊天会话；假客户端做不到 ⇒ 服务端静默丢弃（带签名时则
      // "Chat message validation failure" 踢人）。字节码证据：Spigot 映射的 `PlayerConnection`
      // 中 `a(ServerboundChatCommandPacket)` 必经 `performChatCommand` + `CommandSigningContext`，
      // 且 `Optional<LastSeenMessages> a(...)` 返回空时直接 return（解释了"无任何痕迹"）。
      if (needsSignedChat(cfg.mcVersion)) {
        throw new Error(
          `PlayerCommandPreprocessEvent not observed — not testable on ${cfg.mcVersion}: ` +
            'client chat_command requires a signed chat session (1.19–1.20.4) and the fake client cannot provide one. ' +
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
  },
};
