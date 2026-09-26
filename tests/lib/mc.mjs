// 离线假玩家客户端（node-minecraft-protocol）：连接本地 Paper（online-mode=false）。
//
// e2e 协同测试用到的能力：
//   - 观测缓冲：关注的入站包一律记入 seen（连接即开始监听），waitFor 先查历史再等未来——
//     插件在 onJoin 期间发出的包（open_window / system_chat / update_health）不会因时序丢失。
//   - 动作辅助：chat / moveTo / tabComplete / clickSlot（字段名取自 minecraft-data 1.21.4 协议定义）。
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const mc = require('minecraft-protocol');

/**
 * 包名枚举 —— **跨版本适配集中在此**：协议升级若包名变化，只改这两张表；
 * 其余代码（含客户端脚本）只用语义化方法与枚举，不出现包名字面量。
 */
export const PACKETS = Object.freeze({
  position: 'position',            // 移动（flags 只带位移）
  positionLook: 'position_look',   // 移动 + 朝向（备用）
  teleportConfirm: 'teleport_confirm',
  tabComplete: 'tab_complete',
  windowClick: 'window_click',     // 点击 / 丢弃（mode 4）
  closeWindow: 'close_window',
  blockDig: 'block_dig',           // 挖掘（1.21.4 起取代 player_action）
  useItem: 'use_item',
  chatCommand: 'chat_command',     // 命令（/ 前缀由封装剥离）
  clientCommand: 'client_command',
  entityAction: 'entity_action',
});

/**
 * 载荷构造器 —— **包内字段名集中在此**：字段改名/增删只动这一处，
 * 行为封装与客户端脚本都不再出现字段字面量。
 */
export const payloads = {
  position: (x, y, z, flags = 1) => ({ x, y, z, flags }),
  teleportConfirm: (teleportId) => ({ teleportId }),
  tabComplete: (transactionId, text) => ({ transactionId, text }),
  /** mode 0 = 普通点击；mode 4 = 丢弃（mouseButton 1 = 整堆）。 */
  windowClick: (windowId, stateId, slot, mode, mouseButton = 0) => ({
    windowId, stateId, slot, mouseButton, mode, changedSlots: [], cursorItem: { itemCount: 0 },
  }),
  closeWindow: (windowId) => ({ windowId }),
  blockDig: (status, location, face, sequence) => ({ status, location, face, sequence }),
  useItem: (hand, sequence) => ({ hand, sequence, rotation: { x: 0, y: 0 } }),
  chatCommand: (command) => ({ command }),
  clientCommand: (actionId) => ({ actionId }),
  entityAction: (entityId, actionId, jumpBoost = 0) => ({ entityId, actionId, jumpBoost }),
};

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

// ── 版本映射层：按协议版本解析包名与载荷 ──────────────────────────────
//
// PACKETS / payloads 是**默认版本（1.21.4）**的表；跨版本差异只在 DIFFS 里声明。
// 解析结果会用 minecraft-data 校验（包名必须存在于该版本的协议数据中）：协议数据漂移时
// 立即抛错，而不是静默发出错误包。客户端脚本始终只调用行为封装，不感知版本。
const DIFFS = [
  {
    // <1.19：没有 chat_command，命令走 chat（载荷形态由 packetFields 自动派生：message + '/' 前缀）
    test: (mc) => cmpVersion(mc, '1.19') < 0,
    packets: { chatCommand: 'chat' },
  },
];

/** 在协议 JSON 中定位 packet→类型 的 switch（只在 types.packet 内递归，范围有界）。 */
function findPacketSwitch(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.compareTo === 'name' && node.fields) return node;
  for (const v of Object.values(node)) {
    const r = findPacketSwitch(v);
    if (r) return r;
  }
  return null;
}

const fieldCache = new Map();

/**
 * 某版本某个 serverbound 包的**字段名清单**（来自 minecraft-data）。
 * 跨版本字段差异（例：1.21.1 及更早用 `onGround`，1.21.4+ 用 `flags`；1.19–1.20.4 的
 * chat_command 需要 timestamp/salt/argumentSignatures/messageCount/acknowledged）由此**自动适配**，
 * 避免把某个版本的载荷形态硬编码成所有版本。
 */
export function packetFields(mcVersion, packetName) {
  const key = mcVersion + '/' + packetName;
  if (fieldCache.has(key)) return fieldCache.get(key);
  let fields = [];
  const ts = protocolDataFor(mcVersion)?.play?.toServer?.types;
  const sw = ts ? findPacketSwitch(ts.packet) : null;
  const typeName = sw && sw.fields ? sw.fields[packetName] : null;
  if (typeName && ts[typeName]) {
    let def = ts[typeName];
    if (Array.isArray(def) && Array.isArray(def[1])) def = def[1];
    if (Array.isArray(def)) fields = def.map((f) => (f && f.name) || '').filter(Boolean);
  }
  fieldCache.set(key, fields);
  return fields;
}

/** 版本比较：26.1 > 1.21.4（新版命名按数值比较）。 */
export function cmpVersion(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** 该版本的出站包名表（默认表 + 命中的差异覆盖）。 */
export function packetsFor(mcVersion) {
  let table = { ...PACKETS };
  for (const d of DIFFS) if (d.test(mcVersion)) table = { ...table, ...d.packets };
  return Object.freeze(table);
}

/**
 * 该版本的载荷构造器表：**按该版本协议数据的真实字段名**派生（不硬编码某一个版本的形态）。
 * 覆盖：`position`（onGround vs flags）、`chat_command`（1.19–1.20.4 需签名相关字段；<1.19 为 message）、
 * `use_item`/`block_dig`（sequence/rotation 是否存在）、以及物品栈的 count/itemCount 双写。
 */
// 1.19+ 的 chat_command 带防重放校验：messageCount 必须单调递增、timestamp/salt 用真实值，
// 否则 Paper 可能把命令当作重放/陈旧消息丢弃（1.19.4 实测现象：命令不生效）。
let CHAT_MESSAGE_COUNT = 0;
const nextChatSalt = () => Math.floor(Math.random() * 0x7fffffff);

export function payloadsFor(mcVersion) {
  const pk = packetsFor(mcVersion);
  const posF = packetFields(mcVersion, pk.position);
  const cmdF = packetFields(mcVersion, pk.chatCommand);
  const useF = packetFields(mcVersion, pk.useItem);
  const digF = packetFields(mcVersion, pk.blockDig);

  const table = {
    ...payloads,
    // 位移：1.21.1 及更早是 onGround(boolean)，1.21.4+ 是 flags(byte)
    position: posF.includes('onGround')
      ? (x, y, z, onGround = true) => ({ x, y, z, onGround })
      : (x, y, z, onGround = true) => ({ x, y, z, flags: onGround ? 1 : 0 }),
    // 物品栈：旧版字段名 itemCount / 新版 count —— 两个都写，protodef 只取认识的键
    windowClick: (windowId, stateId, slot, mode, mouseButton = 0) => ({
      windowId, stateId, slot, mouseButton, mode, changedSlots: [],
      cursorItem: { count: 0, itemCount: 0 },
    }),
    blockDig: digF.includes('sequence')
      ? (status, location, face, sequence) => ({ status, location, face, sequence })
      : (status, location, face) => ({ status, location, face }),
    useItem: useF.includes('rotation')
      ? (hand, sequence) => ({ hand, sequence: sequence ?? 0, rotation: { x: 0, y: 0 } })
      : (hand, sequence) => (useF.includes('sequence') ? { hand, sequence: sequence ?? 0 } : { hand }),
    chatCommand: cmdF.includes('message')
      ? (command) => ({ message: command.startsWith('/') ? command : '/' + command })
      : cmdF.includes('timestamp')
        // 1.19–1.20.4：未签名命令仍需这些字段（全零/空签名）
        // 受控变体开关（排查 1.19.4 命令不触发 PlayerCommandPreprocessEvent）：
        // E2E_CHATCMD_VARIANT = base（默认）| ack | zero | future
        ? (command) => {
            const variant = process.env.E2E_CHATCMD_VARIANT ?? 'base';
            const zero = variant === 'zero';
            return {
              command,
              timestamp: variant === 'future' ? Date.now() + 60000 : zero ? 0 : Date.now(),
              salt: zero ? 0 : nextChatSalt(),
              argumentSignatures: [],
              messageCount: zero ? 0 : ++CHAT_MESSAGE_COUNT,
              acknowledged: variant === 'ack',
            };
          }
        : (command) => ({ command }),
  };
  return table;
}

/** 用 minecraft-data 校验：包名必须存在于该版本的协议数据（不可用或缺失即抛错）。 */
export function assertPacketsSupported(mcVersion, table = packetsFor(mcVersion)) {
  const data = protocolDataFor(mcVersion);
  if (!data) throw new Error(`minecraft-data 无 ${mcVersion} 的协议数据（假客户端无法使用该版本）`);
  const json = JSON.stringify(data.play?.toServer ?? {});
  const missing = Object.entries(table).filter(([, name]) => !json.includes('"' + name + '"')).map(([k, v]) => `${k}=${v}`);
  if (missing.length) throw new Error(`${mcVersion} 协议数据缺少包名：${missing.join(', ')}`);
  return table;
}

/** 读取某版本的协议数据（不可用返回 null）。 */
/** 该版本是否存在某个 serverbound 包（按协议数据判定，不硬编码版本号）。
 *  用字符串包含检查而非递归遍历：递归在深层协议结构上会爆栈（实测进程直接崩溃）。 */
export function supportsPacket(mcVersion, name) {
  const data = protocolDataFor(mcVersion);
  if (!data) return false;
  return JSON.stringify(data.play?.toServer ?? {}).includes('"' + name + '"');
}
export function protocolDataFor(mcVersion) {
  try { return require('minecraft-data')(mcVersion)?.protocol ?? null; } catch { return null; }
}

/**
 * 物品名（如 `minecraft:cooked_beef`）→ 该版本的**数字物品 id**。
 * 必要性：`set_slot`/`window_items` 等包里的物品是**数字 id**（`{ itemId, itemCount }`），
 * 不是名字；客户端侧要按"服务端是否已装备某物品"等待时只能靠数字 id。
 */
export function itemIdFor(mcVersion, name) {
  try {
    const data = require('minecraft-data')(mcVersion);
    const key = String(name).replace(/^minecraft:/, '');
    const item = data?.itemsByName?.[key] ?? data?.items?.[Number(key)] ?? null;
    return item && typeof item.id === 'number' ? item.id : null;
  } catch { return null; }
}

export function protocolSupports(version) {
  return mc.supportedVersions.includes(version);
}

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
 * @returns {object} client 句柄：{ client, username, joined, state, disconnect, waitFor, seenOf, chat, moveTo, tabComplete, clickSlot }
 */
export function connectFake({ host = '127.0.0.1', port, username, version = '1.21.4' }) {
  // 按协议版本解析包名/载荷（差异见 DIFFS）；协议数据缺失即抛错，如实失败而非静默发错包
  const P = assertPacketsSupported(version);

  const PL = payloadsFor(version);
  if (!protocolSupports(version)) {
    throw new Error(`minecraft-protocol ${mc.version ?? ''} does not support ${version}`);
  }
  const state = { joined: false, error: null, ended: false, window: null, server: null, teleports: 0, clicks: 0, chats: 0, moves: 0, tabs: 0 };
  const client = mc.createClient({
    host,
    port,
    username,
    auth: 'offline',
    version,
    disableChatSigning: true,
  });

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
  const origWrite = client.write.bind(client);
  // 关键包的**载荷**也转储（排查"包名/数量相同但服务端不接受"的内容差异）
  const DUMP_OUT = new Set(['position', 'window_click', 'block_dig', 'use_item', 'entity_action', 'chat_command', 'teleport_confirm', 'player_loaded', 'tab_complete']);
  const DUMP_IN = new Set(['position', 'sync_entity_position', 'update_view_position', 'player_info_update', 'tab_complete', 'declare_commands']);
  client.write = (name, ...rest) => {
    tlog('-> ' + name + (DUMP_OUT.has(name) ? ' ' + JSON.stringify(rest[0] ?? {}) : ''));
    return origWrite(name, ...rest);
  };
  client.on('packet', (data, meta) => {
    if (!meta || !meta.name || !meta.state) return;
    // declare_commands 体积很大（10KB+），全量转储会经管道反压把客户端脚本拖死（曾致 240s 超时）：
    // 只摘要输出节点数与"是否包含我们的测试命令"。
    const extra = DUMP_IN.has(meta.name)
      ? (meta.name === 'declare_commands'
          ? ' nodes=' + ((data && Array.isArray(data.nodes)) ? data.nodes.length : '?') + ' hasE2ecmd=' + JSON.stringify(data ?? {}).includes('e2ecmd')
          : ' ' + JSON.stringify(data ?? {}))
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
    //（实测 1.21.8：PlayerMoveEvent/InventoryClickEvent/BlockBreakEvent 等全部收不到，1.21.4 尚能容忍）。
    if (supportsPacket(version, 'player_loaded')) {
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
      if (p && p.teleportId !== undefined) { client.write(P.teleportConfirm, PL.teleportConfirm(p.teleportId)); state.teleports++; }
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
    client.on(ev, (p) => { state.disconnect = { ev, payload: p }; tlog('!! ' + ev + ' ' + JSON.stringify(p ?? {}).slice(0, 300)); });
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
    disconnect: () => { try { client.end('bye'); } catch { /* already closed */ } },
    waitFor,
    seenOf,
    /** 物品名 → 该版本的数字物品 id（按 `set_slot` 判定"服务端是否已装备该物品"时用）。 */
    itemId: (name) => itemIdFor(version, name),
    /** 发送聊天（离线模式不需要签名）。 */
    chat: (text) => { state.chats++; client.chat(text); },
    /** 服务端位置包（flags bit0 = onGround）。 */
    moveTo: (x, y, z) => { state.moves++; client.write(P.position, PL.position(x, y, z)); },
    /** 相对**服务端当前位置**做小步移动（避免被"移动过快"检查忽略）。 */
    moveBy: (dx, dy, dz) => {
      const p = state.server || { x: 0, y: 0, z: 0 };
      state.moves++;
      client.write(P.position, PL.position(p.x + dx, p.y + dy, p.z + dz));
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
    /** 挖掘**脚下的**方块（1.21.4 的挖掘包是 `block_dig`；创造模式 status 0 即时破坏）。 */
    digBelow: (dy = 1) => {
      const p = state.server || { x: 0, y: 0, z: 0 };
      const loc = { x: Math.floor(p.x), y: Math.floor(p.y) - dy, z: Math.floor(p.z) };
      const seq = () => { state.actions = (state.actions || 0) + 1; return state.actions; };
      client.write(P.blockDig, PL.blockDig(0, loc, 1, seq()));
      client.write(P.blockDig, PL.blockDig(2, loc, 1, seq()));
      return loc;
    },
    /** 使用手持物品（右键）：`use_item`（1.21.4 无 player_action）。 */
    useItem: (hand = 0) => {
      state.actions = (state.actions || 0) + 1;
      client.write(P.useItem, PL.useItem(hand, state.actions));
    },
    /** 丢弃手持物品堆：`window_click` 的 DROP 模式（mode 4，button 1 = 整堆），目标是玩家背包窗口。
     *  1.21.4 已无 player_action（丢弃走 window_click）。 */
    dropHeld: (hotbarSlot = 0) => {
      const stateId = state.windowState?.[0] ?? 0;
      client.write(P.windowClick, PL.windowClick(0, stateId, 36 + hotbarSlot, 4, 1)); // 36+ = 快捷栏槽位
    },
    /** 发送命令（1.21.4 走 `chat_command`，不是以 `/` 开头的聊天消息）。 */
    command: (cmd) => { state.commands = (state.commands || 0) + 1; client.write(P.chatCommand, PL.chatCommand(cmd.replace(/^\//, ''))); },
    /** 死亡后请求重生（client_command actionId 0）。 */
    /** 行为封装：潜行开关（避免脚本里出现包名字面量）。 */
    sneak: (on) => { state.sneaks = (state.sneaks || 0) + 1; client.write(P.entityAction, PL.entityAction(state.entityId, on ? 0 : 1)); },
    respawn: () => { client.write(P.clientCommand, PL.clientCommand(0)); },
  };
}
