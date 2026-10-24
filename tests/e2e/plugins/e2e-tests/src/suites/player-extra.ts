import { eventSubscribe, Player } from 'yeow-api';
import type { PlayerExpChangeEvent, PlayerLevelChangeEvent, FoodLevelChangeEvent, PlayerGameModeChangeEvent } from 'yeow-api';
import { state } from '../lib/state.js';
import { sleep, waitFor } from '../lib/wait.js';
import type { Suite } from '../lib/suite.js';

/**
 * 玩家操作面（常用任务类型）：经验/等级/游戏模式/饥饿/列表名/标题/动作栏/选项卡/手持物品/速度/飞行。
 * 同时观测由此产生的事件：playerExpChange / playerLevelChange / playerGameModeChange / foodLevelChange。
 * 客户端观测：set_experience / update_health(food) / set_slot / set_title_text / set_action_bar_text / tab_list / player_info_update。
 */
export const playerExtraSuite: Suite = {
  name: 'player-extra',
  needsPlayer: true,
  async onJoin({ rec }) {
    const p = state.player;
    if (!p) return;

    // 事件观测（由本套件的操作触发）。订阅是异步的：**先 await ready 再触发**——
    // 否则在 Folia 上订阅（全局 region）可能晚于 setLevel/setGamemode（玩家 region）被应用。
    const subs = [
      eventSubscribe('playerExpChange', async (e: PlayerExpChangeEvent) => { state.observed.expChange = { amount: e.amount }; }),
      eventSubscribe('playerLevelChange', async (e: PlayerLevelChangeEvent) => { state.observed.levelChange = { from: e.oldLevel, to: e.newLevel }; }),
      eventSubscribe('playerGameModeChange', async (e: PlayerGameModeChangeEvent) => { state.observed.gameMode = { to: e.newGameMode }; }),
      eventSubscribe('foodLevelChange', async (e: FoodLevelChangeEvent) => { state.observed.food = { from: e.oldFoodLevel, to: e.newFoodLevel }; }),
    ];
    await Promise.all(subs.map((s) => s.ready));

    await rec.checkAsync('player-exp-level', async () => {
      await p.setLevel(5);
      const level = await p.getLevel();
      if (Number(level) !== 5) throw new Error(`getLevel = ${JSON.stringify(level)}`);
      await p.giveExp(7);
      const exp = await p.getExp();
      if (typeof exp !== 'number') throw new Error(`getExp = ${JSON.stringify(exp)}`);
      return `level=${level} exp=${exp}`;
    });

    await rec.checkAsync('player-gamemode', async () => {
      await p.setGamemode('CREATIVE');
      const gm = await p.getGamemode();
      if (!/creative/i.test(String(gm))) throw new Error(`getGamemode = ${JSON.stringify(gm)}`);
      return `gamemode=${gm} (kept for the client-driven block tests)`;
    });

    await rec.checkAsync('player-food', async () => {
      await p.setFood(12);
      const food = await p.getFood();
      if (Number(food) !== 12) throw new Error(`getFood = ${JSON.stringify(food)}`);
      return `food=${food}`;
    });

    await rec.checkAsync('player-display', async () => {
      await p.setPlayerListName('E2E-LIST');
      await p.sendTitle('E2E-TITLE', 'E2E-SUB', 0, 60, 0);
      await p.sendActionBar('E2E-ACTIONBAR');
      await p.sendTabHeader('E2E-HEADER', 'E2E-FOOTER');
      await sleep(600); // 客户端观测窗口
      return 'listName + title + actionBar + tabHeader sent';
    });

    await rec.checkAsync('player-hand-item', async () => {
      await p.setItemInMainHand({ type: 'minecraft:diamond_sword' });
      const item = await p.getItemInMainHand();
      if (!item || !String(item.type).includes('diamond_sword')) throw new Error(`getItemInMainHand = ${JSON.stringify(item)}`);
      return `mainHand=${item.type}`;
    });

    await rec.checkAsync('player-speeds-flight', async () => {
      await p.setWalkSpeed(0.25);
      await p.setFlySpeed(0.15);
      await p.setAllowFlight(true);
      if (!(await p.getAllowFlight())) throw new Error('getAllowFlight = false after setAllowFlight(true)');
      return 'walk=0.25 fly=0.15 allowFlight=true';
    });
  },

  async finalize({ rec }) {
    // 注：`playerExpChange` 不由 `player.giveExp` 触发（Paper 1.21.4 只在经验球拾取时触发）——
    // 本套件验证 giveExp 的**取值语义**（上方 player-exp-level），事件面留给经验球场景（未覆盖）。
    rec.check('player-level-change-event', () => {
      const o = state.observed.levelChange as { from?: unknown; to?: unknown } | undefined;
      if (!o) throw new Error('PlayerLevelChangeEvent not observed');
      return `${o.from} → ${o.to}`;
    });
    rec.check('player-gamemode-event', () => {
      const o = state.observed.gameMode as { to?: unknown } | undefined;
      if (!o) throw new Error('PlayerGameModeChangeEvent not observed');
      return `newGameMode=${o.to}`;
    });
  },
} satisfies Suite;
