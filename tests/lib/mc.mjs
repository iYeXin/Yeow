// 离线假玩家客户端（node-minecraft-protocol）：连接本地 Paper（online-mode=false）。
//
// e2e 协同测试用到的能力：
//   - 观测缓冲：关注的入站包一律记入 seen（连接即开始监听），waitFor 先查历史再等未来——
//     插件在 onJoin 期间发出的包（open_window / system_chat / update_health）不会因时序丢失。
//   - 动作辅助：chat / moveTo / tabComplete / clickSlot（字段名取自 minecraft-data 1.21.4 协议定义）。
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const mc = require('minecraft-protocol');

export function protocolSupports(version) {
  return mc.supportedVersions.includes(version);
}

/** 会被缓冲的入站包（协同断言用到的全部协议信号）。 */
const OBSERVED = [
  'systemChat', 'playerChat', 'update_health', 'tab_complete', 'window_items', 'open_window', 'close_window',
  'position', 'login', 'disconnect', 'kick_disconnect',
];

/**
 * 连接一个离线假玩家。
 * @param {{host?: string, port: number, username: string, version?: string}} opts
 * @returns {object} client 句柄：{ client, username, joined, state, disconnect, waitFor, seenOf, chat, moveTo, tabComplete, clickSlot }
 */
export function connectFake({ host = '127.0.0.1', port, username, version = '1.21.4' }) {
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
  for (const n of OBSERVED) client.on(n, (p) => record(n, p));

  // 服务端位置跟踪（客户端位置包必须相对它做小步移动，否则会被服务端按"移动过快"忽略）
  client.on('window_items', (p) => { if (p) state.window = { windowId: p.windowId, stateId: p.stateId }; });
  client.on('open_window', (p) => { if (p) state.window = { windowId: p.windowId, stateId: state.window?.stateId ?? 0 }; });
  client.on('position', (p) => {
    if (p && typeof p.x === 'number') state.server = { x: p.x, y: p.y, z: p.z };
    try {
      if (p && p.teleportId !== undefined) { client.write('teleport_confirm', { teleportId: p.teleportId }); state.teleports++; }
    } catch { /* 版本不支持该包时忽略 */ }
  });

  const joined = new Promise((resolve) => {
    client.on('playerJoin', () => {
      state.joined = true;
      resolve(true);
    });
  });
  client.on('error', (e) => { state.error = e; });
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
    /** 发送聊天（离线模式不需要签名）。 */
    chat: (text) => { state.chats++; client.chat(text); },
    /** 服务端位置包（flags bit0 = onGround）。 */
    moveTo: (x, y, z) => { state.moves++; client.write('position', { x, y, z, flags: 1 }); },
    /** 相对**服务端当前位置**做小步移动（避免被"移动过快"检查忽略）。 */
    moveBy: (dx, dy, dz) => {
      const p = state.server || { x: 0, y: 0, z: 0 };
      state.moves++;
      client.write('position', { x: p.x + dx, y: p.y + dy, z: p.z + dz, flags: 1 });
    },
    /** 请求 Tab 补全。 */
    tabComplete: (text) => { state.tabs++; client.write('tab_complete', { transactionId: state.tabs, text }); },
    /** 在当前打开的窗口里点击槽位（普通左键点击）。 */
    clickSlot: (slot = 0) => {
      const w = state.window || { windowId: 0, stateId: 0 };
      state.clicks++;
      client.write('window_click', {
        windowId: w.windowId,
        stateId: w.stateId,
        slot,
        mouseButton: 0,
        mode: 0,
        changedSlots: [],
        cursorItem: { itemCount: 0 },
      });
    },
  };
}
