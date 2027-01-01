// 离线假玩家客户端（node-minecraft-protocol）：连接本地 Paper（online-mode=false）。
//
// 版本差异（包名/字段/能力）**全部**委托给 `lib/protocol.mjs`（单一事实来源）；
// 本文件只负责：连接、观测缓冲（waitFor 先查历史再等未来）、以及**行为封装**。
// 客户端脚本与套件只调用语义化方法/枚举，不出现包名字面量。
import { createRequire } from 'node:module';
import {
  PACKETS, payloads, payloadsFor, assertPacketsSupported,
  protocolSupports, capabilitiesFor, resolveProtocol, clientLibraryFor, itemIdFor, fieldTypeOf, supportsPacket,
} from './protocol.mjs';

const require = createRequire(import.meta.url);

// 兼容旧调用点：包名/载荷表来自 protocol.mjs（默认版本基准）。
export { PACKETS, payloads };
export { resolveProtocol, capabilitiesFor };

/** 服务端→客户端包名（观测 / 等待用）。 */
export const IN = Object.freeze({
  systemChat: 'systemChat', playerChat: 'playerChat', health: 'update_health', tabComplete: 'tab_complete',
  windowItems: 'window_items', openWindow: 'open_window', closeWindow: 'close_window', position: 'position',
  login: 'login', disconnect: 'disconnect', kick: 'kick_disconnect', setSlot: 'set_slot',
  bossBar: 'boss_bar', scoreboardObjective: 'scoreboard_objective', scoreboardScore: 'scoreboard_score',
  scoreboardTeam: 'scoreboard_team', scoreboardDisplay: 'scoreboard_display_objective',
  titleText: 'set_title_text', titleSubtitle: 'set_title_subtitle', actionBar: 'set_action_bar_text',
  experience: 'set_experience', playerInfo: 'player_info_update', entityMetadata: 'entity_metadata',
  passengers: 'set_passengers', spawnEntity: 'spawn_entity', soundEffect: 'sound_effect',
  particles: 'world_particles', entityEffect: 'entity_effect', removeEntityEffect: 'remove_entity_effect',
  gameStateChange: 'game_state_change', tabList: 'tab_list',
});

/** 会被缓冲的入站包（协同断言用到的全部协议信号）。 */
const OBSERVED = [
  'systemChat', 'playerChat', 'update_health', 'tab_complete', 'window_items', 'open_window', 'close_window',
  'position', 'login', 'disconnect', 'kick_disconnect',
  // 游戏对象观测（bossbar / scoreboard / 标题 / 经验 / 物品 / 实体元数据 / 音效粒子 / 药水效果）
  'boss_bar', 'scoreboard_objective', 'scoreboard_score', 'scoreboard_team', 'scoreboard_display_objective',
  'set_title_text', 'set_title_subtitle', 'set_action_bar_text', 'set_experience', 'player_info_update',
  'set_slot', 'entity_metadata', 'set_passengers', 'spawn_entity', 'sound_effect', 'world_particles',
  'entity_effect', 'remove_entity_effect', 'game_state_change', 'tab_list',
];

/**
 * 连接一个离线假玩家。
 * @param {{host?: string, port: number, username: string, version?: string}} opts
 * @returns {object} client 句柄：{ client, username, joined, state, caps, disconnect, waitFor, seenOf, chat, moveTo, tabComplete, clickSlot, ... }
 */
export function connectFake({ host = '127.0.0.1', port, username, version = '1.21.4' }) {
  // 按协议版本解析包名/载荷/能力（差异见 protocol.mjs）；协议数据缺失即抛错，如实失败而非静默发错包
  const P = assertPacketsSupported(version);
  const PL = payloadsFor(version);
  const caps = capabilitiesFor(version);
  const canTickEnd = supportsPacket(version, P.tickEnd);
  if (!protocolSupports(version)) {
    throw new Error(`minecraft-protocol does not support ${version}`);
  }
  const lib = clientLibraryFor(version);
  const state = { joined: false, error: null, ended: false, window: null, server: null, teleports: 0, clicks: 0, chats: 0, moves: 0, tabs: 0 };
  const client = lib.mc.createClient({
    host,
    port,
    username,
    auth: 'offline',
    version,
    disableChatSigning: true,
  });

  // NeoForge 26.x 的 configuration 阶段会发 `ping`，客户端必须回 `pong` 才会收到
  // `finish_configuration`；minecraft-protocol 对该版本未自动应答。Paper/Folia 不发该包，
  // 因此这个监应对它们无副作用（没有事件就永远不会回包）。
  for (const ev of ['ping', 'config_ping']) {
    client.on(ev, (payload) => {
      try { client.write('pong', payload ?? {}); } catch { /* 包名不匹配则忽略 */ }
    });
  }

  const seen = new Map();
  const waiters = [];
  const record = (name, payload) => {
    const arr = seen.get(name) || [];
    arr.push(payload);
    seen.set(name, arr);
    for (const w of [...waiters]) {
      if (w.name !== name) continue;
      if (w.pred && !w.pred(payload)) continue;
      clearTimeout(w.timer);
      waiters.splice(waiters.indexOf(w), 1);
      w.resolve(payload);
    }
  };
  // 流程诊断：E2E_CLIENT_TRACE=1 时按序打印收发包名（排查跨版本加入/交互流程差异）
  const trace = !!process.env.E2E_CLIENT_TRACE;
  const t0 = Date.now();
  const tlog = (m) => { if (trace) console.error('[client ' + version + ' t=+' + (Date.now() - t0) + 'ms] ' + m); };
  /** JSON 序列化（BigInt 安全）——库的命令/聊天载荷含 BigInt（timestamp/salt），直接 JSON.stringify 会抛错。 */
  const safeJson = (v) => { try { return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() + 'n' : x)); } catch { return String(v); } };
  const origWrite = client.write.bind(client);
  // 关键包的**载荷**也转储（排查"包名/数量相同但服务端不接受"的内容差异）
  const DUMP_OUT = new Set(['position', 'window_click', 'block_dig', 'use_item', 'entity_action', 'chat_command', 'chat_command_signed', 'chat', 'chat_message', 'teleport_confirm', 'player_loaded', 'tab_complete']);
  const DUMP_IN = new Set(['position', 'sync_entity_position', 'update_view_position', 'player_info_update', 'tab_complete', 'declare_commands']);
  client.write = (name, ...rest) => {
    // 仅在开启 trace 时才构造日志串（否则不做任何额外序列化——BigInt 载荷会因此抛错）
    if (trace) tlog('-> ' + name + (DUMP_OUT.has(name) ? ' ' + safeJson(rest[0] ?? {}) : ''));
    try {
      return origWrite(name, ...rest);
    } catch (e) {
      // 绝不让"包根本没发出"伪装成"服务端不理会"：明确报出包名与相关字段的协议类型。
      const detail = name === 'window_click'
        ? '  [cursorItem 期望类型: ' + fieldTypeOf(version, 'window_click', 'cursorItem') + ']'
        : '';
      state.writeFailures = (state.writeFailures || []).concat([name + ': ' + e.message]);
      console.error('[client ' + version + '] !! WRITE FAILED（包未发出）: ' + name + ' — ' + e.message + detail);
      if (process.env.E2E_STRICT_WRITE === '1') throw e; // 需要"失败即中止"时打开
      return undefined;
    }
  };
  client.on('packet', (data, meta) => {
    if (!trace || !meta || !meta.name || !meta.state) return;
    // declare_commands 体积很大（10KB+），全量转储会经管道反压把客户端脚本拖死（曾致 240s 超时）：
    // 只摘要输出节点数与"是否包含我们的测试命令"。
    const extra = DUMP_IN.has(meta.name)
      ? (meta.name === 'declare_commands'
          ? ' nodes=' + ((data && Array.isArray(data.nodes)) ? data.nodes.length : '?') + ' hasE2ecmd=' + safeJson(data ?? {}).includes('e2ecmd')
          : ' ' + safeJson(data ?? {}))
      : '';
    tlog('<- [' + meta.state + '] ' + meta.name + extra);
  });
  client.on('state', (s) => tlog('== state: ' + s));
  for (const n of OBSERVED) client.on(n, (p) => record(n, p));
  client.on('keep_alive', () => tlog('<- keep_alive'));

  // 服务端位置跟踪（客户端位置包必须相对它做小步移动，否则会被服务端按"移动过快"忽略）
  client.on('login', (p) => {
    if (p && p.entityId !== undefined) state.entityId = p.entityId;
    // 版本映射：1.21.2+ 的 serverbound `player_loaded` 由客户端在进入 play 状态后发送，
    // minecraft-protocol 不会自动发；缺失时新版本服务端会忽略该玩家的移动/交互
    //（实测 1.21.8：PlayerMoveEvent/InventoryClickEvent/BlockBreakEvent 等全部收不到）。
    if (caps.hasPlayerLoaded) {
      setTimeout(() => {
        try {
          client.write('player_loaded', {});
          state.playerLoaded = (state.playerLoaded || 0) + 1;
        } catch (e) {
          state.playerLoadedError = String(e && e.message);
        }
      }, 300);
    }
  });
  client.on('window_items', (p) => {
    if (!p) return;
    state.window = { windowId: p.windowId, stateId: p.stateId };
    state.windowState = state.windowState || {};
    state.windowState[p.windowId] = p.stateId; // 按窗口记录 stateId（丢弃物品要用玩家背包窗口 0 的）
  });
  client.on('open_window', (p) => { if (p) state.window = { windowId: p.windowId, stateId: state.window?.stateId ?? 0 }; });
  // 单槽更新也携带 stateId：丢弃物品等 window_click 必须用**最新** stateId，否则服务端按过期丢弃
  client.on('set_slot', (p) => {
    if (!p) return;
    state.windowState = state.windowState || {};
    state.windowState[p.windowId] = p.stateId;
  });
  client.on('position', (p) => {
    if (p && typeof p.x === 'number') state.server = { x: p.x, y: p.y, z: p.z };
    try {
      if (p && p.teleportId !== undefined) {
        client.write(P.teleportConfirm, PL.teleportConfirm(p));
        state.teleports++;
        // 26.3+：一个 tick 只接受一个带位置的包；teleport_confirm 之后也要结束该 tick，
        // 否则紧随其后的 position 包会被服务端判 invalid_player_movement 踢下线。
        if (canTickEnd) client.write(P.tickEnd, {});
      }
    } catch { /* 版本不支持该包时忽略 */ }
  });

  const joined = new Promise((resolve) => {
    client.on('playerJoin', () => {
      state.joined = true;
      resolve(true);
    });
  });
  client.on('error', (e) => { state.error = e; if (process.env.E2E_CLIENT_TRACE) tlog('!! error: ' + (e && e.message)); });
  // 断开原因（服务端 kick / disconnect）：1.21.8 疑似在 login 阶段被拒，必须看清 payload
  for (const ev of ['disconnect', 'kick_disconnect', 'end']) {
    client.on(ev, (p) => { state.disconnect = { ev, payload: p }; if (trace) tlog('!! ' + ev + ' ' + safeJson(p ?? {}).slice(0, 300)); });
  }
  client.on('end', () => { state.ended = true; });

  /** 等一个入站包：先查已缓冲的历史，再等未来的；超时返回 undefined。 */
  const waitFor = (name, pred, timeoutMs = 5000) => new Promise((resolve) => {
    const hit = (seen.get(name) || []).find((p) => !pred || pred(p));
    if (hit !== undefined) return resolve(hit);
    const w = { name, pred, resolve };
    w.timer = setTimeout(() => {
      waiters.splice(waiters.indexOf(w), 1);
      resolve(undefined);
    }, timeoutMs);
    waiters.push(w);
  });

  const seenOf = (name) => seen.get(name) || [];

  return {
    client,
    username,
    joined,
    state,
    /** 该版本的协议语义能力（客户端脚本据此决定跑/跳过哪些步骤）。 */
    caps,
    disconnect: () => { try { client.end('bye'); } catch { /* already closed */ } },
    waitFor,
    seenOf,
    /** 物品名 → 该版本的数字物品 id（按 `set_slot` 判定"服务端是否已装备该物品"时用）。 */
    itemId: (name) => itemIdFor(version, name),
    /** 发送聊天（载荷按版本协议字段派生；库未提供 `client.chat`）。 */
    chat: (text) => { state.chats++; client.write(P.chatMessage, PL.chatMessage(text)); },
    /** 服务端位置包（flags bit0 = onGround）。 */
    moveTo: (x, y, z) => {
      state.moves++;
      client.write(P.position, PL.position(x, y, z));
      if (canTickEnd) client.write(P.tickEnd, {});
    },
    /** 相对**服务端当前位置**做小步移动（避免被"移动过快"检查忽略）。 */
    moveBy: (dx, dy, dz) => {
      const p = state.server || { x: 0, y: 0, z: 0 };
      state.moves++;
      client.write(P.position, PL.position(p.x + dx, p.y + dy, p.z + dz));
      // 26.3 起每 tick 只能有一个位置包：发完立即结束本 tick，否则下一个位置包会被踢。
      if (canTickEnd) client.write(P.tickEnd, {});
    },
    /** 请求 Tab 补全。 */
    tabComplete: (text) => { state.tabs++; client.write(P.tabComplete, PL.tabComplete(state.tabs, text)); },
    /** 在当前打开的窗口里点击槽位（普通左键点击）。 */
    clickSlot: (slot = 0) => {
      const w = state.window || { windowId: 0, stateId: 0 };
      state.clicks++;
      client.write(P.windowClick, PL.windowClick(w.windowId, w.stateId, slot, 0, 0));
    },
    /** 关闭当前窗口（触发 InventoryCloseEvent）。 */
    closeWindow: (windowId = state.window?.windowId ?? 1) => { client.write(P.closeWindow, PL.closeWindow(windowId)); },
    /** 挖掘**脚下的**方块（创造模式 status 0 即时破坏）。 */
    digBelow: (dy = 1) => {
      const p = state.server || { x: 0, y: 0, z: 0 };
      const loc = { x: Math.floor(p.x), y: Math.floor(p.y) - dy, z: Math.floor(p.z) };
      const seq = () => { state.actions = (state.actions || 0) + 1; return state.actions; };
      client.write(P.blockDig, PL.blockDig(0, loc, 1, seq()));
      client.write(P.blockDig, PL.blockDig(2, loc, 1, seq()));
      return loc;
    },
    /** 使用手持物品（右键）。 */
    useItem: (hand = 0) => {
      state.actions = (state.actions || 0) + 1;
      client.write(P.useItem, PL.useItem(hand, state.actions));
    },
    /** 丢弃手持物品堆：`window_click` 的 DROP 模式（mode 4，button 1 = 整堆），目标是玩家背包窗口。 */
    dropHeld: (hotbarSlot = 0) => {
      const stateId = state.windowState?.[0] ?? 0;
      client.write(P.windowClick, PL.windowClick(0, stateId, 36 + hotbarSlot, 4, 1));
    },
    /**
     * 发送命令：载荷由协议层按该版本**真实声明的字段**构造（`lib/protocol.mjs` 的 `payloadsFor`）。
     * 不再调用库的 `client.chat()`——当前 minecraft-protocol 版本没有该 API（实测 `client.chat is not
     * a function`），且它本来也不是"版本差异的单一事实来源"。
     * 1.19–1.20.4 的服务端要求已签名会话 ⇒ 这些版本仍不可测（见 `caps.chatSignature`，由套件跳过）。
     */
    command: (cmd) => {
      state.commands = (state.commands || 0) + 1;
      client.write(P.chatCommand, PL.command(cmd));
    },
    /**
     * 行为封装：潜行开关（避免脚本里出现包名字面量）。
     * 1.21.2+ 起服务端从 **`player_input`**（字段 `inputs`，bit5 = 潜行）推导潜行状态，
     * 旧的 `entity_action`（PRESS/RELEASE_SHIFT_KEY）在新版被忽略 ⇒ 1.21.8/26.x 上
     * `PlayerToggleSneakEvent` 收不到。这里在支持 `player_input` 的版本上**同时**发两者：
     * 任一被采纳都只产生一次状态变化 ⇒ 事件恰发一次（1.21.4 上仍是 entity_action 生效）。
     */
    sneak: (on) => {
      state.sneaks = (state.sneaks || 0) + 1;
      client.write(P.entityAction, PL.entityAction(state.entityId, on ? 0 : 1));
      if (caps.hasPlayerInput) client.write(P.playerInput, PL.playerInput(on));
    },
    /** 死亡后请求重生（client_command actionId 0）。 */
    respawn: () => { client.write(P.clientCommand, PL.clientCommand(0)); },
  };
}
