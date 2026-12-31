// 假客户端「协同」步骤清单 —— **客户端与服务端协调的单一声明**。
//
// 问题背景：旧实现是"固定 sleep 的线性脚本"——客户端发完就睡，从不确认服务端是否**已应用**该动作。
// 服务端稍慢（世界生成 / Folia region 滞后 / 跨版本流程差异）时，下一步就发早了，表现为
// "包名与字段都正确、服务端却不理会"的**级联式**、**时序相关**的抖动（同一版本两次跑结果不同）。
//
// 新模型：每一步都是一个**闭合回路**——
//   1. `pre`   可选：先等一个**服务端→客户端**可观测的前置（如 set_slot 里出现待用物品）；
//   2. `ack`   可选：**发送前**在套件端点登记一个"等待服务端事件 X"的等待器（无竞态）；
//   3. `send`  发送动作；
//   4. 等待 `ack`（服务端插件在事件到达时经 POST /event 上报）——有界；`strict` 则超时即失败，
//      `advisory` 仅作**时序栅栏**（等它到再走下一步，超时也继续，避免级联）。
//
// 版本差异不再写成版本正则：`skip(caps)` 由**协议能力**推导（见 lib/protocol.mjs），
// 不可测的步骤如实记为 skipped，而不是伪装成失败或静默通过。
import { IN } from '../lib/mc.mjs';

/** 服务端侧事件名 → 插件 emit 的 ack 名（保持一致便于检索）。 */
export const ACK = Object.freeze({
  chat: 'playerChat',
  interact: 'playerInteract',
  consume: 'playerItemConsume',
  inventoryOpen: 'inventoryOpen',
  inventoryClick: 'inventoryClick',
  inventoryClose: 'inventoryClose',
  sneak: 'playerToggleSneak',
  drop: 'playerDropItem',
  blockBreak: 'blockBreak',
  command: 'playerCommand',
  teleport: 'playerTeleport',
  quit: 'playerQuit',
});

/**
 * 步骤：`{ id, suite, skip?, run(ctx) }`
 *   · id    客户端侧断言名（runner 前缀 `client:`）
 *   · suite 能力套件名（`--suite` 过滤；未选中则记为 skipped）
 *   · skip  (caps) => 不可测原因（非空即跳过，不计失败）
 *   · run   async (ctx) => info；抛错即该步骤失败
 * ctx = { client, caps, log, sleep, observe, ack }
 *   · observe(packet, pred, timeout?, errMsg?)  等一个入站包（未到即抛错）
 *   · ack(name, pred?, timeoutMs?, mode?)       等一个服务端事件 ack；**在 send 之前调用**（无竞态）；
 *                                               mode='strict' 超时即失败，'advisory'（默认）仅作时序栅栏
 */
export const INTERACTIONS = [
  // ── 插件 onJoin 发的定向消息（缓冲回溯，绝不因时序丢失）──────────────────
  {
    id: 'systemChat',
    suite: 'interact',
    run: async ({ observe }) => {
      const p = await observe(IN.systemChat, (x) => JSON.stringify(x).includes('E2E-MSG:'), 8000, 'no E2E-MSG chat received');
      return `E2E-MSG (${p.positionId ?? '?'})`;
    },
  },

  // ── 核心文本：广播的核心 MiniMessage 标签必须被消费，不得把原始标签发给玩家 ──
  {
    id: 'core-text',
    suite: 'core',
    run: async ({ observe }) => {
      const p = await observe(IN.systemChat, (x) => JSON.stringify(x).includes('E2E-CORE-TEXT'), 8000, 'no E2E-CORE-TEXT broadcast received');
      const raw = JSON.stringify(p);
      if (raw.includes('<bold>') || raw.includes('</bold>') || raw.includes('<#ff8800>')) {
        throw new Error(`raw MiniMessage markup leaked to the client: ${raw.slice(0, 200)}`);
      }
      return 'core MiniMessage broadcast rendered (no raw tags)';
    },
  },

  // ── 核心聊天语义（Core 合同）：message 改写生效、cancelled 取消广播 ─────────
  {
    id: 'core-chat-rewrite',
    suite: 'core',
    run: async ({ client, ack }) => {
      const a = ack('coreChatRewrite', (d) => JSON.stringify(d).includes('E2E-CORE-REWRITTEN'), 5000, 'strict');
      client.chat('E2E-CORE-REWRITE');
      const probe = (x) => JSON.stringify(x).includes('E2E-CORE-REWRITTEN');
      const p = (await client.waitFor(IN.systemChat, probe, 8000)) ?? (await client.waitFor(IN.playerChat, probe, 2000));
      if (!p) throw new Error('rewritten chat message was not broadcast back to the client');
      await a;
      return `rewrite broadcast observed (${p.positionId ?? 'playerChat'})`;
    },
  },
  {
    id: 'core-chat-cancel',
    suite: 'core',
    run: async ({ client, ack, sleep }) => {
      const a = ack('coreChatCancel', (d) => JSON.stringify(d).includes('E2E-CORE-CANCEL'), 5000, 'strict');
      client.chat('E2E-CORE-CANCEL');
      await a;
      await sleep(1200);
      const probe = (x) => JSON.stringify(x).includes('E2E-CORE-CANCEL');
      const seen = [...client.seenOf(IN.systemChat), ...client.seenOf(IN.playerChat)].filter(probe);
      if (seen.length) throw new Error('cancelled chat message was still broadcast to the client');
      return 'cancel suppressed broadcast';
    },
  },

  // ── 聊天：客户端发消息 → 插件观测（服务端断言）→ 服务端广播 → 客户端收到 ──
  // 注：Paper/Folia 桥接 AsyncChatEvent、NeoForge 桥接 ServerChatEvent（可写/可取消，见 core 套件）；
  // 本步骤只断言"广播可达"（标准套件层面的回归）。
  {
    id: 'chat-broadcast',
    suite: 'interact',
    run: async ({ client, ack }) => {
      const a = ack(ACK.chat, (d) => JSON.stringify(d).includes('E2E-CHAT-PROBE'), 4000, 'advisory');
      client.chat('E2E-CHAT-PROBE');
      // 广播形态随服务端/版本而变（systemChat 或 playerChat）：两者都试，绝不能因第一个形态未命中就判失败。
      const probe = (x) => JSON.stringify(x).includes('E2E-CHAT-PROBE');
      const p = (await client.waitFor(IN.systemChat, probe, 8000)) ?? (await client.waitFor(IN.playerChat, probe, 2000));
      if (!p) throw new Error('chat message was not broadcast back to the client');
      await a;
      return `broadcast observed (${p.positionId ?? 'playerChat'})`;
    },
  },

  // ── 生命值：插件在收到聊天后把生命值设为 5，客户端应从 update_health 观测到 ──
  {
    id: 'health-packet',
    suite: 'interact',
    run: async ({ observe }) => {
      const p = await observe(IN.health, (x) => Math.abs(Number(x.health) - 5) < 0.01, 8000, 'no update_health with health=5');
      return `health=${p.health} food=${p.food}`;
    },
  },

  // ── Tab 补全：客户端请求 → 插件 completer 返回 → 客户端观测 matches ────────
  {
    id: 'tab-complete',
    suite: 'command',
    run: async ({ client, observe }) => {
      client.tabComplete('e2ecmd ');
      const p = await observe(IN.tabComplete, (x) => Array.isArray(x.matches) && x.matches.length > 0, 8000, 'no tab_complete response');
      const matches = p.matches.map((m) => String(m.match ?? m));
      if (!matches.includes('alpha')) throw new Error(`matches missing alpha: [${matches.join(', ')}]`);
      return matches.join(',');
    },
  },

  // ── 自定义 Inventory：插件 onJoin 打开，客户端应观测 open_window ───────────
  {
    id: 'inventory-open',
    suite: 'interact',
    run: async ({ observe }) => {
      const p = await observe(IN.openWindow, undefined, 15000, 'no open_window received');
      return `windowId=${p.windowId}`;
    },
  },

  // ── 点击槽位（服务端应触发 InventoryClickEvent；插件侧另行断言）──────────
  // 窗口 stateId 随服务端同步变化，过期的会被丢弃——用**最新 stateId** 重试几次。
  {
    id: 'inventory-click-sent',
    suite: 'interact',
    run: async ({ client, observe, ack, sleep }) => {
      const a = ack(ACK.inventoryClick, undefined, 6000, 'strict');
      let attempts = 0;
      for (let i = 0; i < 3; i++) {
        await observe(IN.windowItems, undefined, 5000, 'no window_items (stateId unknown)');
        client.clickSlot(0);
        attempts++;
        await sleep(400);
      }
      await a;
      return `slot 0 clicked (${attempts} attempts, latest stateId)`;
    },
  },

  // 关闭窗口：**与打开同属 `interact` 用例**（库存生命周期自包含），不再依赖 `client-extra` 关闭。
  {
    id: 'close-window-sent',
    suite: 'interact',
    run: async ({ client, ack }) => {
      const a = ack(ACK.inventoryClose, undefined, 6000, 'strict');
      client.closeWindow();
      await a;
      return 'close_window sent';
    },
  },

  // ── 移动：相对服务端当前位置小步移动（大步会被"移动过快"检查忽略）────────
  // 精确的移动断言由插件侧（events 套件 teleport 到确定坐标）负责；此处只做客户端发包 smoke。
  {
    id: 'move-sent',
    suite: 'events',
    run: async ({ client, sleep }) => {
      for (let i = 0; i < 8; i++) {
        client.moveBy(0.6, 0, 0.3);
        await sleep(120);
      }
      await sleep(700);
      return 'position sent (8 small steps)';
    },
  },

  // ── 客户端驱动的**游戏操作**（插件侧 client-extra 套件断言相应事件载荷）──
  {
    id: 'sneak-sent',
    suite: 'client-extra',
    run: async ({ client, ack, sleep }) => {
      const a = ack(ACK.sneak, undefined, 4000, 'advisory');
      client.sneak(true);
      await sleep(400);
      client.sneak(false);
      await sleep(400);
      await a;
      return 'sneak start/stop sent';
    },
  },

  {
    id: 'interact-sent',
    suite: 'client-extra',
    run: async ({ client, ack }) => {
      const a = ack(ACK.interact, undefined, 6000, 'strict');
      client.useItem(0); // 手持木棍右键空挥 → PlayerInteractEvent
      await a;
      return 'use_item sent (stick)';
    },
  },

  // 命令：1.19–1.20.4 的 serverbound chat_command 要求**已签名聊天会话**，假客户端无法提供
  // ⇒ 该版本不可测（由协议能力 chatSignature 推导，不写版本正则）。
  {
    id: 'command-sent',
    suite: 'client-extra',
    skip: (caps) => (caps.chatSignature === 'required'
      ? `not testable on protocol ${caps.protocol} (${caps.clientVersion}): chat_command requires a signed chat session`
      : null),
    run: async ({ client, ack, sleep }) => {
      const a = ack(ACK.command, (d) => JSON.stringify(d).includes('e2ecmd'), 6000, 'strict');
      client.command('e2ecmd hello from client');
      await sleep(300);
      await a;
      return 'chat_command sent (expects playerCommand event + executor dispatch)';
    },
  },

  // 吃食物：前置由**服务端侧**准备（插件观测到 interact 后把手持物换成食物），
  // 这里等 set_slot 出现食物（确定性，不靠 sleep 猜时序），再发 use_item。
  {
    id: 'eat-sent',
    suite: 'client-extra',
    run: async ({ client, ack, sleep }) => {
      const beefId = client.itemId('minecraft:cooked_beef');
      if (beefId === null) throw new Error('minecraft-data has no id for cooked_beef on this version');
      await client.waitFor(IN.setSlot, (x) => Number(x?.item?.itemId) === beefId, 8000)
        .then((p) => { if (!p) throw new Error(`server did not equip food (no set_slot with itemId=${beefId}) — server-side precondition missing`); });
      const a = ack(ACK.consume, undefined, 8000, 'strict');
      client.useItem(0);
      await sleep(2600); // 进食时长约 1.6s
      await a;
      return 'ate cooked_beef (expects itemConsume + foodLevelChange)';
    },
  },

  // 丢弃：前置由**服务端侧**准备（插件在 playerItemConsume 后重新装备可丢物品，见 client-extra.ts），
  // 等该装备的 set_slot 真正到达再丢弃——旧版本上"睡 400ms 就丢"会与 set_slot 竞争。
  {
    id: 'drop-sent',
    suite: 'client-extra',
    run: async ({ client, ack, sleep }) => {
      const diamondId = client.itemId('minecraft:diamond');
      if (diamondId === null) throw new Error('minecraft-data has no id for diamond on this version');
      const p = await client.waitFor(IN.setSlot, (x) => Number(x?.item?.itemId) === diamondId, 8000);
      if (!p) throw new Error(`server did not equip a droppable item (no set_slot with itemId=${diamondId}) — server-side precondition missing`);
      const a = ack(ACK.drop, undefined, 4000, 'advisory');
      client.dropHeld(0); // window_click DROP 模式（1.21.4 无 player_action）
      await sleep(300);
      await a;
      return 'drop held item sent (window_click mode 4)';
    },
  },

  {
    id: 'dig-sent',
    suite: 'client-extra',
    run: async ({ client, ack, sleep }) => {
      const a = ack(ACK.blockBreak, undefined, 4000, 'advisory');
      const loc = client.digBelow(1);
      await sleep(300);
      await a;
      return `block_dig at (${loc.x},${loc.y},${loc.z})`;
    },
  },

  // 最后：请插件用控制台 `tp` 传送玩家 → 确定性触发 PlayerTeleportEvent。
  // 命令类步骤在需签名会话的协议上不可测（同上）；否则走闭合回路等待服务端事件。
  {
    id: 'tp-sent',
    suite: 'client-extra',
    skip: (caps) => (caps.chatSignature === 'required'
      ? `not testable on protocol ${caps.protocol} (${caps.clientVersion}): console tp is driven via chat_command (requires signed chat)`
      : null),
    run: async ({ client, ack, sleep }) => {
      const a = ack(ACK.teleport, undefined, 4000, 'advisory');
      client.command('e2ecmd tpme');
      await sleep(500);
      await a;
      return 'console tp requested (expects PlayerTeleportEvent)';
    },
  },

  // ── 收尾：断开假客户端（触发 playerQuit）——独立用例，插件在最终 finalize 断言 quit。
  {
    id: 'disconnect',
    suite: 'quit',
    run: async ({ client }) => {
      client.disconnect();
      return 'fake client disconnected (expects playerQuit)';
    },
  },
];

/**
 * 客户端用例的**执行顺序**（由**测试主进程**持有并逐用例驱动；plugin 只是"请求下一个"）。
 * 顺序考量（用例间必须无状态依赖）：
 *   · `interact` 自包含库存生命周期（开→点→关），先跑；
 *   · `events`（move 断言依赖插件侧 teleport 的目标坐标）必须早于 `client-extra`
 *     （后者末尾的 `e2ecmd tpme` 会把玩家传送走，破坏 move 断言）；
 *   · `client-extra` 的挖掘前置（脚下石头随 join 设定）不受早先小步移动影响（dig 断言不依赖具体方块）；
 *   · `quit` 最后（断开 → playerQuit，插件在 finalize 断言）。
 */
export const CLIENT_CASE_ORDER = ['core', 'interact', 'command', 'events', 'client-extra', 'quit'];

/** 某个客户端用例的全部步骤（保持声明顺序）。 */
export function stepsForCase(caseId) {
  return INTERACTIONS.filter((s) => s.suite === caseId);
}
