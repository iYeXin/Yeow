import { eventSubscribe, Inventory, Player } from 'yeow-api';
import type { PlayerChatEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import { emit } from '../lib/report.js';
import type { Suite } from '../lib/suite.js';

/**
 * 玩家协同（服务端侧）：加入/查询/定向消息、自定义 Inventory（客户端点击 → InventoryClickEvent）、
 * 聊天事件（客户端发消息 → 改写 message 后广播）与生命值修改（客户端观测 update_health）。
 * 客户端侧的对应断言见 tests/e2e/client-script.mjs —— 同一行为两侧各验一次。
 */
export const interactSuite: Suite = {
  name: 'interact',
  needsPlayer: true,
  async onJoin({ rec }) {
    const p = state.player;
    if (!p) throw new Error('interact: player not available');

    await rec.checkAsync('player.join', async () => {
      const name = await p.getName();
      if (typeof name !== 'string' || !name) throw new Error('player.getName() unavailable');
      return name;
    });

    await rec.checkAsync('player.get', async () => {
      const q = await Player.get(await p.getName());
      if (!q) throw new Error('Player.get returned null');
      if (q.uuid !== p.uuid) throw new Error(`uuid mismatch: ${q.uuid} vs ${p.uuid}`);
      return `uuid=${q.uuid}`;
    });

    // 记录加入时坐标：events 套件据此判定"客户端确实移动了"（重力只改 y）
    await rec.checkAsync('player.location', async () => {
      const loc = await p.getLocation();
      if (typeof loc?.x !== 'number') throw new Error('player.getLocation() unavailable');
      state.observed.joinX = loc.x;
      state.observed.joinZ = loc.z;
      return `(${loc.x.toFixed(1)}, ${loc.y.toFixed(1)}, ${loc.z.toFixed(1)}) world=${loc.world}`;
    });

    await rec.checkAsync('player.message', async () => {
      const name = await p.getName();
      await p.sendMessage(`E2E-MSG:${name}`);
      return `sent E2E-MSG:${name}`;
    });

    // 自定义 Inventory：客户端应观测 open_window，并点击槽位 0（事件在 finalize 断言）。
    // 订阅是异步的：先 await ready 再 open（否则打开窗口可能先于订阅被应用）。
    const openSub = eventSubscribe('inventoryOpen', async (e) => {
      if (state.observed.inventoryOpen) return;
      state.observed.inventoryOpen = { title: (e as unknown as { title?: string }).title ?? null, inventoryType: e.inventoryType };
      emit(state.ep, 'inventoryOpen', { inventoryType: e.inventoryType });
    });
    await openSub.ready;

    await rec.checkAsync('inventory-open', async () => {
      const inv = await Inventory.create(9, 'E2E Inventory');
      await inv.setItem(0, { type: state.inventoryItemType, amount: 1 });
      state.inventory = inv;
      await inv.open(p);
      return `id=${inv.toString()} slot0=${state.inventoryItemType}`;
    });

    eventSubscribe('inventoryClick', async (e) => {
      if (state.observed.inventoryClick) return;
      state.observed.inventoryClick = {
        slot: e.slot,
        itemType: (e as unknown as { clickedItem?: { type?: string } }).clickedItem?.type ?? null,
        inventoryType: e.inventoryType,
        isLeftClick: e.isLeftClick,
      };
      emit(state.ep, 'inventoryClick', { slot: e.slot });
    });

    // 关闭自定义 Inventory（**与打开同属 interact 用例**：库存生命周期自包含，不牵连其它用例）
    eventSubscribe('inventoryClose', async (e) => {
      if (state.observed.inventoryClose) return;
      state.observed.inventoryClose = {
        inventoryType: e.inventoryType,
        inventoryId: (e as unknown as { inventoryId?: string }).inventoryId ?? null,
      };
      emit(state.ep, 'inventoryClose', { inventoryType: e.inventoryType });
    });

    // 聊天事件（只读观测；改写/取消语义由 core 套件断言：core-chat-rewrite / core-chat-cancel）
    //（setMessage / 取消均被 Adventure 管线忽略）——协同断言只看"事件是否带正确载荷到达"。
    eventSubscribe('playerChat', async (e: PlayerChatEvent) => {
      if (!state.observed.chatEvent) {
        state.observed.chatEvent = { message: e.message };
        rec.pass('chat-event', `incoming=${JSON.stringify(e.message)}`);
      }
      emit(state.ep, 'playerChat', { message: e.message });
      const pl = state.player;
      if (pl) {
        try { void pl.setHealth(5).catch((err) => rec.fail('health.chat-set', err)); } catch (err) { rec.fail('health.chat-set', err); }
      }
    });

    // 生命值 API：set 后读回（两次往返；玩家对象本身不缓存状态）
    await rec.checkAsync('health.api', async () => {
      await p.setHealth(5);
      const h = await p.getHealth();
      if (h !== 5) throw new Error(`health read-back = ${h}`);
      return `set/get = ${h}`;
    });
  },

  finalize({ rec }) {
    rec.check('inventory-open-event', () => {
      const o = state.observed.inventoryOpen as { inventoryType?: string } | undefined;
      if (!o) throw new Error('InventoryOpenEvent not observed (Inventory.open did not fire it)');
      return `inventoryType=${o.inventoryType}`;
    });

    rec.check('inventory-click-event', () => {
      const o = state.observed.inventoryClick as { slot: number; itemType: string | null; inventoryType: string } | undefined;
      if (!o) throw new Error('InventoryClickEvent never fired (fake client click did not reach the server)');
      if (o.slot !== 0) throw new Error(`unexpected slot: ${o.slot}`);
      if (o.itemType !== state.inventoryItemType) throw new Error(`clickedItem mismatch: ${o.itemType}`);
      return `slot=${o.slot} item=${o.itemType} type=${o.inventoryType}`;
    });

    rec.check('client-inventory-close-event', () => {
      const o = state.observed.inventoryClose as { inventoryType?: string; inventoryId?: string | null } | undefined;
      if (!o) throw new Error('InventoryCloseEvent not observed (client close_window did not reach the server)');
      return `inventoryType=${o.inventoryType} inventoryId=${o.inventoryId}`;
    });

    if (!rec.has('chat-event')) {
      rec.fail('chat-event', new Error('PlayerChatEvent never fired (fake client chat did not reach the plugin)'));
    }
  },
};
