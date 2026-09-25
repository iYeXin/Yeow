import { World } from 'yeow-api';
import { eventOn } from 'yeow-api';
import type { PlayerToggleSneakEvent, BlockBreakEvent, InventoryCloseEvent, PlayerCommandEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import type { Suite } from '../lib/suite.js';

/**
 * **客户端驱动**的游戏操作（假客户端真实发包，插件侧断言事件载荷）：
 * 潜行切换（entity_action）→ 丢弃物品（player_action 3）→ 挖掘脚下方块（player_action 0/2，创造模式）
 * → 关闭窗口（close_window）→ 发送 `/` 命令（PlayerCommandPreprocessEvent + 派发）。
 * 拾取（playerPickupItem）由插件在玩家脚下掉落物品触发，客户端无需发包。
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
    eventOn('playerPickupItem', async (e) => {
      if (state.observed.pickup) return;
      state.observed.pickup = { item: (e as unknown as { item?: { type?: string } }).item?.type ?? null };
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
      if (state.observed.inventoryClose) return;
      state.observed.inventoryClose = { inventoryType: e.inventoryType, inventoryId: e.inventoryId ?? null };
    });
    eventOn('playerCommand', async (e: PlayerCommandEvent) => {
      state.observed.playerCommand = { message: e.message };
    });
    eventOn('playerInteract', async (e) => {
      if (state.observed.interact) return;
      state.observed.interact = { action: (e as unknown as { action?: string }).action ?? null, item: (e as unknown as { item?: { type?: string } }).item?.type ?? null };
    });
    eventOn('playerItemConsume', async (e) => {
      if (state.observed.consume) return;
      state.observed.consume = { item: (e as unknown as { item?: { type?: string } }).item?.type ?? null };
    });
    eventOn('foodLevelChange', async (e) => {
      state.observed.food = { from: e.oldFoodLevel, to: e.newFoodLevel };
    });

    // 交互用物品：先给木棍（右键空挥 → PlayerInteractEvent）；吃食物由客户端 `/e2ecmd eat` 切换手持物
    await state.player?.setItemInMainHand({ type: 'minecraft:stick' });

    // 掉落物放在玩家脚下 → 服务端自动拾取（触发 playerPickupItem，无需客户端发包）
    const p = state.player;
    const w = World.getSync('world');
    const loc = p?.location;
    if (w && loc) {
      await w.dropItem(loc.x, loc.y, loc.z, 'minecraft:emerald', 1);
      state.observed.pickupDrop = { x: loc.x, y: loc.y, z: loc.z, type: 'minecraft:emerald' };
    }
  },

  async finalize({ rec }) {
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
      if (!o) throw new Error('PlayerDropItemEvent not observed (client player_action drop did not reach the server)');
      return `item=${o.item}`;
    });

    rec.check('client-pickup-event', () => {
      const o = state.observed.pickup as { item?: string | null } | undefined;
      if (!o) throw new Error('PlayerPickupItemEvent not observed (the dropped emerald was not picked up)');
      return `item=${o.item}`;
    });

    rec.check('client-inventory-close-event', () => {
      const o = state.observed.inventoryClose as { inventoryType?: string; inventoryId?: string | null } | undefined;
      if (!o) throw new Error('InventoryCloseEvent not observed (client close_window did not reach the server)');
      return `inventoryType=${o.inventoryType} inventoryId=${o.inventoryId}`;
    });

    rec.check('client-player-command', () => {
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
