// Minecraft 协议驱动层：版本数据选择 + 包名/字段映射 + payload 构造。
//
// 这一层是 @yeow/test-client 中唯一允许出现协议差异/版本知识的地方。
// 上层 VirtualClient 只通过 capabilities 与 payloadsFor 工作，不写版本正则。
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Module = require('node:module');

// 上游 minecraft-protocol/minecraft-data 尚未包含 26.2+ 协议数据；当前的现代协议
// 数据来自 @wp2508 fork。fork 内部的 require('minecraft-data') 在 npm 提升时可能
// 解析到上游包，因此把 fork 包路径下的这个请求重定向到 fork 自己的数据包。
// 这是一个刻意的、范围很窄的临时 shim；后续计划将 26.2+ driver 内置/替换为自有实现。
let modernShimInstalled = false;
function installModernDataShim() {
  if (modernShimInstalled) return;
  modernShimInstalled = true;
  const original = Module._resolveFilename;
  Module._resolveFilename = function resolveFilename(request, parent, isMain, options) {
    if (request === 'minecraft-data' && parent && typeof parent.filename === 'string') {
      const file = parent.filename.replace(/\\/g, '/');
      if (file.includes('/node_modules/@wp2508/') || file.includes('/@wp2508/')) {
        return original.call(this, '@wp2508/minecraft-data', parent, isMain, options);
      }
    }
    return original.call(this, request, parent, isMain, options);
  };
}
installModernDataShim();

/**
 * 可选协议库链：上游优先；上游不支持某客户端版本时才使用 @wp2508 的 26.2+ 数据。
 * 旧版本完全走上游，避免 fork 数据较旧导致旧版本行为漂移。
 */
const PROTOCOL_LIBS = [];
for (const [pkg, dataPkg] of [
  ['minecraft-protocol', 'minecraft-data'],
  ['@wp2508/minecraft-protocol', '@wp2508/minecraft-data'],
]) {
  try {
    PROTOCOL_LIBS.push({ pkg, mc: require(pkg), data: require(dataPkg) });
  } catch { /* 可选依赖未安装 */ }
}

export function clientLibraryFor(mcVersion) {
  for (const lib of PROTOCOL_LIBS) {
    if (!lib.mc.supportedVersions.includes(mcVersion)) continue;
    let data = null;
    try { data = lib.data(mcVersion); } catch { /* 不在该库 */ }
    if (data) return { ...lib, data };
  }
  return null;
}

/** caps 结构版本；字段增删时递增。 */
export const CAPS_SCHEMA = 2;

/** 默认客户端版本（无显式指定时的基准）。 */
export const DEFAULT_VERSION = '1.21.4';

// ── 原始协议数据 ────────────────────────────────────────────────────

export function protocolDataFor(mcVersion) {
  return clientLibraryFor(mcVersion)?.data?.protocol ?? null;
}

export function protocolNumber(mcVersion) {
  return clientLibraryFor(mcVersion)?.data?.version?.version ?? null;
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

export function protocolSupports(version) {
  return !!clientLibraryFor(version);
}

// ── 包字段 / 存在性（协议数据驱动）────────────────────────────────────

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
 * 某版本某个 serverbound 包的字段名清单（来自协议数据）。
 * 例：1.21.1 及更早用 `onGround`，1.21.4+ 用 `flags`；1.21.2+ 才有 `player_input`。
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

export function supportsPacket(mcVersion, name) {
  if (!name) return false;
  const data = protocolDataFor(mcVersion);
  if (!data) return false;
  return JSON.stringify(data.play?.toServer ?? {}).includes('"' + name + '"');
}

/** 物品名（如 `minecraft:cooked_beef`）→ 该版本数字物品 id。 */
export function itemIdFor(mcVersion, name) {
  try {
    const data = clientLibraryFor(mcVersion)?.data;
    const key = String(name).replace(/^minecraft:/, '');
    const item = data?.itemsByName?.[key] ?? data?.items?.[Number(key)] ?? null;
    return item && typeof item.id === 'number' ? item.id : null;
  } catch { return null; }
}

/** 数字物品 id → 该版本的物品名（不含命名空间；未知时返回 null）。 */
export function itemNameFor(mcVersion, id) {
  try {
    const data = clientLibraryFor(mcVersion)?.data;
    const item = data?.items?.[Number(id)] ?? null;
    return item && typeof item.name === 'string' ? item.name : null;
  } catch { return null; }
}

// ── 出站包名表（默认表 + 版本差异覆盖）────────────────────────────────

/**
 * 包名枚举。协议升级若包名变化，只在 DIFFS/协议 profile 中声明覆盖；
 * 对外高层 API 不暴露这些包名字面量。
 */
export const PACKETS = Object.freeze({
  position: 'position',
  positionLook: 'position_look',
  look: 'look',
  teleportConfirm: 'teleport_confirm',
  tabComplete: 'tab_complete',
  windowClick: 'window_click',
  closeWindow: 'close_window',
  blockDig: 'block_dig',
  useItem: 'use_item',
  chatCommand: 'chat_command',
  chatMessage: 'chat_message',
  clientCommand: 'client_command',
  entityAction: 'entity_action',
  playerInput: 'player_input',
  heldItem: 'held_item_slot',
  tickEnd: 'tick_end',
});

/**
 * 载荷构造器（默认版本 1.21.4 基准）。字段改名/增删由 payloadsFor 按协议数据派生。
 */
export const payloads = {
  position: (x, y, z, onGround = true) => ({ x, y, z, flags: { onGround: !!onGround } }),
  look: (yaw, pitch, onGround = true) => ({ yaw, pitch, flags: { onGround: !!onGround } }),
  teleportConfirm: (teleportId) => ({ teleportId }),
  tabComplete: (transactionId, text) => ({ transactionId, text }),
  windowClick: () => {
    throw new Error('payloads.windowClick 缺少版本上下文：请使用 payloadsFor(mcVersion).windowClick');
  },
  closeWindow: (windowId) => ({ windowId }),
  blockDig: (status, location, face, sequence) => ({ status, location, face, sequence }),
  useItem: (hand, sequence) => ({ hand, sequence, rotation: { x: 0, y: 0 } }),
  clientCommand: (actionId) => ({ actionId }),
  entityAction: (entityId, actionId, jumpBoost = 0) => ({ entityId, actionId, jumpBoost }),
  playerInput: (on) => ({ inputs: { shift: !!on } }),
  heldItem: (slotId) => ({ slotId }),
};

const DIFFS = [
  {
    // <1.19：没有 chat_command/chat_message，命令与聊天都走 legacy `chat`
    test: (v) => cmpVersion(v, '1.19') < 0,
    packets: { chatCommand: 'chat', chatMessage: 'chat' },
  },
];

export function packetsFor(mcVersion) {
  let table = { ...PACKETS };
  for (const d of DIFFS) if (d.test(mcVersion)) table = { ...table, ...d.packets };
  return Object.freeze(table);
}

// ── 空物品栈形态（按该版本序列化器真实类型派生）───────────────────────

function serializerProto(mcVersion) {
  try {
    const lib = clientLibraryFor(mcVersion);
    if (!lib) return null;
    const { createSerializer } = require(lib.pkg + '/src/transforms/serializer.js');
    return createSerializer({ state: 'play', isServer: false, version: mcVersion }).proto;
  } catch { return null; }
}

const EMPTY_ITEM_CACHE = new Map();

export function emptyItemFor(mcVersion) {
  if (EMPTY_ITEM_CACHE.has(mcVersion)) return EMPTY_ITEM_CACHE.get(mcVersion);
  const candidates = [{ itemCount: 0 }, { count: 0, itemCount: 0 }, null, false];
  let chosen = null;
  const proto = serializerProto(mcVersion);
  if (proto) {
    for (const candidate of candidates) {
      try {
        proto.createPacketBuffer('packet_window_click', {
          windowId: 0, stateId: 1, slot: 36, mouseButton: 1, mode: 4, changedSlots: [], cursorItem: candidate,
        });
        chosen = candidate;
        break;
      } catch { /* 该形态不可编码，试下一个候选 */ }
    }
  }
  EMPTY_ITEM_CACHE.set(mcVersion, chosen);
  return chosen;
}

/** 取某个 serverbound 包字段的协议类型定义（供能力推导；包/字段缺失返回 null）。 */
function toServerFieldType(mcVersion, packetName, fieldName) {
  const data = protocolDataFor(mcVersion)?.play?.toServer?.types;
  const sw = data ? findPacketSwitch(data.packet) : null;
  const typeName = sw?.fields?.[packetName];
  if (!typeName || !data?.[typeName]) return null;
  let def = data[typeName];
  if (Array.isArray(def) && Array.isArray(def[1])) def = def[1];
  if (!Array.isArray(def)) return null;
  return def.find((f) => f && f.name === fieldName)?.type ?? null;
}

function entityActionActionType(mcVersion, packetName) {
  const type = toServerFieldType(mcVersion, packetName, 'actionId');
  if (type === 'varint') return 'varint';
  return type ? 'mapped' : null;
}

export function fieldTypeOf(mcVersion, packetName, field) {
  try {
    const json = JSON.stringify(protocolDataFor(mcVersion)?.play?.toServer?.types?.[packetName] ?? {});
    const at = json.indexOf('"' + field + '"');
    return at >= 0 ? json.slice(at, at + 140) : '(协议数据中未找到该字段)';
  } catch { return '(无法读取协议类型)'; }
}

// ── 协议语义能力（由协议数据推导）────────────────────────────────────

export function capabilitiesFor(clientVersion) {
  const pk = packetsFor(clientVersion);
  const posF = packetFields(clientVersion, pk.position);
  const cmdF = packetFields(clientVersion, pk.chatCommand);
  const useF = packetFields(clientVersion, pk.useItem);
  const digF = packetFields(clientVersion, pk.blockDig);
  const has = (name) => supportsPacket(clientVersion, name);
  const chatKind = cmdF.includes('message') ? 'chat' : 'chat_command';
  const chatSignature = (cmdF.includes('timestamp') || cmdF.includes('salt')) ? 'required' : 'none';
  const commandAck = cmdF.includes('messageCount') ? 'lastSeen' : 'none';
  const entityActionAction = entityActionActionType(clientVersion, pk.entityAction);
  const sneakVia = entityActionAction === 'varint'
    ? 'entity_action'
    : (has(pk.playerInput) ? 'player_input' : 'none');
  return {
    schema: CAPS_SCHEMA,
    clientVersion,
    protocol: protocolNumber(clientVersion),
    chatKind,
    chatSignature,
    commandAck,
    sneakVia,
    playerInputShiftFlag: has(pk.playerInput) ? 'shift' : null,
    positionField: posF.includes('onGround') ? 'onGround' : 'flags',
    useItemSequence: useF.includes('sequence'),
    useItemRotation: useF.includes('rotation'),
    blockDigSequence: digF.includes('sequence'),
    hasPlayerInput: has(pk.playerInput),
    hasPlayerLoaded: has('player_loaded'),
    hasTickEnd: has(pk.tickEnd),
    hasHeldItem: has(pk.heldItem),
    hasLook: has(pk.look),
    dropVia: has('window_click') ? 'window_click' : 'player_action',
    breakVia: has(pk.blockDig) ? 'block_dig' : 'player_action',
    emptyItem: emptyItemFor(clientVersion),
  };
}

/** 解析一次连接的完整协议描述。 */
export function resolveProtocol({ serverVersion = DEFAULT_VERSION, clientVersion = serverVersion } = {}) {
  const packets = packetsFor(clientVersion);
  return {
    serverVersion,
    clientVersion,
    protocol: protocolNumber(clientVersion),
    packets,
    caps: { ...capabilitiesFor(clientVersion), serverVersion },
  };
}

// ── 载荷构造（按版本协议真实字段派生）────────────────────────────────

const OPTIONAL_PACKETS = new Set(['playerInput', 'tickEnd', 'heldItem', 'look']);

export function assertPacketsSupported(mcVersion, table = packetsFor(mcVersion)) {
  const data = protocolDataFor(mcVersion);
  if (!data) throw new Error(`协议数据缺失：${mcVersion}（假客户端无法使用该版本）`);
  const json = JSON.stringify(data.play?.toServer ?? {});
  const missing = Object.entries(table)
    .filter(([key, name]) => !OPTIONAL_PACKETS.has(key) && !json.includes('"' + name + '"'))
    .map(([k, v]) => `${k}=${v}`);
  if (missing.length) throw new Error(`${mcVersion} 协议数据缺少包名：${missing.join(', ')}`);
  return table;
}

function chatPayload(mcVersion, packet, text, isCommand) {
  const fields = packetFields(mcVersion, packet) ?? [];
  const p = {};
  if (fields.includes('message')) p.message = isCommand ? (String(text).startsWith('/') ? text : '/' + text) : text;
  if (fields.includes('command')) p.command = String(text).replace(/^\//, '');
  if (fields.includes('timestamp')) p.timestamp = Date.now();
  if (fields.includes('salt')) p.salt = Math.floor(Math.random() * 0x7fffffff);
  if (fields.includes('messageCount')) p.messageCount = 0;
  if (fields.includes('argumentSignatures')) p.argumentSignatures = [];
  if (fields.includes('offset')) p.offset = 0;
  if (fields.includes('acknowledged')) p.acknowledged = Buffer.alloc(3, 0);
  return p;
}

export function payloadsFor(mcVersion) {
  const pk = packetsFor(mcVersion);
  const caps = capabilitiesFor(mcVersion);
  const piF = packetFields(mcVersion, pk.playerInput);

  const movementFlags = (onGround) => (caps.positionField === 'onGround' ? { onGround } : { flags: { onGround: !!onGround } });

  return {
    ...payloads,
    position: (x, y, z, onGround = true) => ({ x, y, z, ...movementFlags(onGround) }),
    look: (yaw, pitch, onGround = true) => ({ yaw, pitch, ...movementFlags(onGround) }),
    // 26.3+ 的 teleport_confirm 带解析后的坐标/朝向；旧版本只带 teleportId。
    teleportConfirm: (p) => {
      const tp = p && typeof p === 'object' ? p : { teleportId: p };
      const fields = packetFields(mcVersion, pk.teleportConfirm);
      return fields.includes('x')
        ? { teleportId: tp.teleportId, x: tp.x, y: tp.y, z: tp.z, yaw: tp.yaw, pitch: tp.pitch }
        : { teleportId: tp.teleportId };
    },
    windowClick: (windowId, stateId, slot, mode, mouseButton = 0) => ({
      windowId, stateId, slot, mouseButton, mode, changedSlots: [], cursorItem: emptyItemFor(mcVersion),
    }),
    blockDig: caps.blockDigSequence
      ? (status, location, face, sequence) => ({ status, location, face, sequence })
      : (status, location, face) => ({ status, location, face }),
    useItem: caps.useItemRotation
      ? (hand, sequence) => ({ hand, sequence: sequence ?? 0, rotation: { x: 0, y: 0 } })
      : (hand, sequence) => (caps.useItemSequence ? { hand, sequence: sequence ?? 0 } : { hand }),
    playerInput: (on) => ({ [piF[0] ?? 'inputs']: { shift: !!on } }),
    chatMessage: (text) => chatPayload(mcVersion, pk.chatMessage, text, false),
    command: (cmd) => chatPayload(mcVersion, pk.chatCommand, cmd, true),
  };
}

export function tickEndSupported(mcVersion) {
  return supportsPacket(mcVersion, 'tick_end');
}
