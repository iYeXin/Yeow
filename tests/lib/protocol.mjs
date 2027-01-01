// 协议能力层（**版本差异的单一事实来源**）。
//
// 问题背景：跨版本 e2e 的脆弱性主要来自两处——
//   ① 版本知识散落在多处（MATRIX/DIFFS/字段探测/插件侧正则），每加一个版本要改 N 处；
//   ② "某个操作在这个版本能不能测"被写死成断言里的版本正则，而不是由**协议数据**推导。
//
// 本模块把所有"随版本变化"的东西收敛成一个纯函数 `resolveProtocol({ serverVersion, clientVersion })`：
//   · packets —— 该版本实际使用的包名（serverbound）
//   · caps    —— 该版本的**语义能力**（能否发签名命令 / 位置字段形态 / 输入包是否存在 …）
// 载荷构造、客户端脚本、插件（经 /config 下发 caps）、矩阵均消费同一份结果。
//
// 原则：
//   · 一切从 `minecraft-data` 的协议数据推导，**不硬编码版本号**（26.x 新命名也不会误判）；
//   · 拿不到协议数据即抛错/降级为显式标记，绝不静默发错包；
//   · clientVersion 与 serverVersion **分开**（服务端补丁号可能不被客户端库支持，如 26.1.2 → 26.1）。
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/**
 * 可选的协议库链：上游 `minecraft-protocol` / `minecraft-data` 优先，
 * 上游尚未发布的 MC 版本（目前 26.2+）回退到 @wp2508 fork。
 * 两者都是 devDependency；fork 只在上游不含该客户端版本协议数据时被选中，
 * 旧版本的协议数据/行为保持完全不变。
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

/** 返回该客户端版本可用的协议库与协议数据（upstream 优先）；不可用返回 null。 */
export function clientLibraryFor(mcVersion) {
  for (const lib of PROTOCOL_LIBS) {
    if (!lib.mc.supportedVersions.includes(mcVersion)) continue;
    let data = null;
    try { data = lib.data(mcVersion); } catch { /* 不在该库 */ }
    if (data) return { ...lib, data };
  }
  return null;
}

/** caps 结构版本：字段增删时递增（插件/套件据此判断兼容性）。 */
export const CAPS_SCHEMA = 1;

/** 默认客户端版本（无显式指定时；载荷表的基准）。 */
export const DEFAULT_VERSION = '1.21.4';

// ── 原始协议数据 ────────────────────────────────────────────────────

/** 读取某版本的协议数据（不可用返回 null）。 */
export function protocolDataFor(mcVersion) {
  return clientLibraryFor(mcVersion)?.data?.protocol ?? null;
}

/** 协议号（不可用返回 null）。 */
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
 * chat_command 需要 timestamp/salt/argumentSignatures/messageCount/acknowledged）由此**自动适配**。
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

/**
 * 该版本是否存在某个 serverbound 包（按协议数据判定，不硬编码版本号）。
 * 用字符串包含检查而非递归遍历：递归在深层协议结构上会爆栈（实测进程直接崩溃）。
 */
export function supportsPacket(mcVersion, name) {
  if (!name) return false;
  const data = protocolDataFor(mcVersion);
  if (!data) return false;
  return JSON.stringify(data.play?.toServer ?? {}).includes('"' + name + '"');
}

/**
 * 物品名（如 `minecraft:cooked_beef`）→ 该版本的**数字物品 id**。
 * 必要性：`set_slot`/`window_items` 等包里的物品是**数字 id**（`{ itemId, itemCount }`），
 * 不是名字；客户端侧要按"服务端是否已装备某物品"等待时只能靠数字 id。
 */
export function itemIdFor(mcVersion, name) {
  try {
    const data = clientLibraryFor(mcVersion)?.data;
    const key = String(name).replace(/^minecraft:/, '');
    const item = data?.itemsByName?.[key] ?? data?.items?.[Number(key)] ?? null;
    return item && typeof item.id === 'number' ? item.id : null;
  } catch { return null; }
}

// ── 出站包名表（默认表 + 版本差异覆盖）────────────────────────────────

/**
 * 包名枚举（**默认版本 1.21.4 的基准**）。协议升级若包名变化，只在 DIFFS 里声明覆盖；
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
  chatMessage: 'chat_message',     // 普通聊天文本（1.19+；<1.19 复用 legacy `chat`，见 DIFFS）
  clientCommand: 'client_command',
  entityAction: 'entity_action',
  playerInput: 'player_input',     // 1.21.2+：真实输入状态（bit5 = 潜行），新版服务端的潜行判据
  tickEnd: 'tick_end',             // 26.x 客户端 tick 结束（26.3 起：两个位置包之间必须有一个 tick_end）
});

/**
 * 载荷构造器（**默认版本 1.21.4**）。字段改名/增删只动 `payloadsFor`；
 * 行为封装与客户端脚本都不再出现字段字面量。
 */
export const payloads = {
  position: (x, y, z, flags = 1) => ({ x, y, z, flags }),
  teleportConfirm: (teleportId) => ({ teleportId }),
  tabComplete: (transactionId, text) => ({ transactionId, text }),
  /**
   * mode 0 = 普通点击；mode 4 = 丢弃（mouseButton 1 = 整堆）。
   * ⚠️ 物品栈（`cursorItem`）的形态**随版本变化**，这里没有版本信息 ⇒ 必须走 `payloadsFor(version)`；
   * 直接调用本函数会抛错，避免再次产出"无法序列化的空物品"（1.21.8/26.x 曾因此静默不发包）。
   */
  windowClick: () => {
    throw new Error('payloads.windowClick 缺少版本上下文：请使用 payloadsFor(mcVersion).windowClick（物品栈形态按版本派生）');
  },
  closeWindow: (windowId) => ({ windowId }),
  blockDig: (status, location, face, sequence) => ({ status, location, face, sequence }),
  useItem: (hand, sequence) => ({ hand, sequence, rotation: { x: 0, y: 0 } }),
  // 命令**不在此构造**：走 minecraft-protocol 的 `client.chat('/…')`（`_signedChat`）——
  // 它封装了签名/会话（时间戳、盐、argumentSignatures、messageCount、acknowledged、checksum 与
  // chat_command / chat_command_signed 的选择），并维护 `_lastSeenMessages` 供后续消息确认。
  clientCommand: (actionId) => ({ actionId }),
  entityAction: (entityId, actionId, jumpBoost = 0) => ({ entityId, actionId, jumpBoost }),
  /** 1.21.2+ 输入包：bit0 前、bit1 后、bit2 左、bit3 右、bit4 跳、**bit5 潜行**、bit6 疾跑。 */
  playerInput: (on) => ({ inputs: on ? 0x20 : 0 }),
};

const DIFFS = [
  {
    // <1.19：没有 chat_command/chat_message，命令与聊天都走 legacy `chat`
    //（载荷形态由 packetFields 自动派生：message + '/' 前缀）
    test: (v) => cmpVersion(v, '1.19') < 0,
    packets: { chatCommand: 'chat', chatMessage: 'chat' },
  },
];

/** 该版本的出站包名表（默认表 + 命中的差异覆盖）。 */
export function packetsFor(mcVersion) {
  let table = { ...PACKETS };
  for (const d of DIFFS) if (d.test(mcVersion)) table = { ...table, ...d.packets };
  return Object.freeze(table);
}

// ── 空物品栈形态（实测编码，不猜）────────────────────────────────────

function serializerProto(mcVersion) {
  try {
    const lib = clientLibraryFor(mcVersion);
    if (!lib) return null;
    const { createSerializer } = require(lib.pkg + '/src/transforms/serializer.js');
    return createSerializer({ state: 'play', isServer: false, version: mcVersion }).proto;
  } catch { return null; }
}

/**
 * **空物品栈**的形态按该版本协议的真实类型派生（实测编码，不猜、不双写）。
 *
 * 教训：`cursorItem` 在不同版本的类型不同 —— 1.19.4–1.21.4 是 `Slot`（对象形态，`{ itemCount: 0 }` 可编码），
 * 而 **1.21.8 / 26.x 是 `["option", "HashedSlot"]`（空物品必须是 `null`）**。此前"同时写 count 与 itemCount"
 * 的混合 hack 在 1.21.8/26.x 上**根本无法序列化**（包没发出去，却表现为"服务端不理会我们的动作"）。
 */
const EMPTY_ITEM_CACHE = new Map();
export function emptyItemFor(mcVersion) {
  if (EMPTY_ITEM_CACHE.has(mcVersion)) return EMPTY_ITEM_CACHE.get(mcVersion);
  const candidates = [{ itemCount: 0 }, { count: 0, itemCount: 0 }, null, false];
  let chosen = null; // option 形态的空值；拿不到序列化器时也退回它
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

/** 该版本某包某字段的协议类型片段（仅用于失败信息，让"包没发出"一眼可诊断）。 */
export function fieldTypeOf(mcVersion, packetName, field) {
  try {
    const json = JSON.stringify(protocolDataFor(mcVersion)?.play?.toServer?.types?.[packetName] ?? {});
    const at = json.indexOf('"' + field + '"');
    return at >= 0 ? json.slice(at, at + 140) : '(协议数据中未找到该字段)';
  } catch { return '(无法读取协议类型)'; }
}

// ── 语义能力（caps）──────────────────────────────────────────────────

/**
 * 该客户端版本（= 该协议）的语义能力。**所有"随版本变化"的判断都应经此**，
 * 而不是在断言里写版本正则。
 */
export function capabilitiesFor(clientVersion) {
  const pk = packetsFor(clientVersion);
  const posF = packetFields(clientVersion, pk.position);
  const cmdF = packetFields(clientVersion, pk.chatCommand);
  const useF = packetFields(clientVersion, pk.useItem);
  const digF = packetFields(clientVersion, pk.blockDig);
  const has = (name) => supportsPacket(clientVersion, name);
  const chatKind = cmdF.includes('message') ? 'chat' : 'chat_command';
  // 1.19–1.20.4 的 chat_command 带 timestamp/salt（防重放），服务端校验**已签名会话**；
  // 假客户端没有真实 profile key ⇒ 只能静默丢弃或被踢 ⇒ 命令类步骤**不可测**（由协议数据推导，不写版本号）。
  const chatSignature = (cmdF.includes('timestamp') || cmdF.includes('salt')) ? 'required' : 'none';
  return {
    schema: CAPS_SCHEMA,
    clientVersion,
    protocol: protocolNumber(clientVersion),
    chatKind,
    chatSignature,
    positionField: posF.includes('onGround') ? 'onGround' : 'flags',
    useItemSequence: useF.includes('sequence'),
    useItemRotation: useF.includes('rotation'),
    blockDigSequence: digF.includes('sequence'),
    hasPlayerInput: has(pk.playerInput),
    hasPlayerLoaded: has('player_loaded'),
    // 丢弃/破坏的包族（按协议数据判定，不硬编码）
    dropVia: has('window_click') ? 'window_click' : 'player_action',
    breakVia: has(pk.blockDig) ? 'block_dig' : 'player_action',
    // 空物品栈形态（1.21.8/26.x 是 option 形态 ⇒ null；旧版是 {itemCount:0}）——实测编码派生
    emptyItem: emptyItemFor(clientVersion),
  };
}

/**
 * 解析一次测试运行的完整协议描述。serverVersion 与 clientVersion 分开：
 * 服务端补丁号可能不被客户端库支持（如服务端 26.1.2 → 客户端 26.1，协议同为 775）。
 */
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

// ── 载荷构造（按版本协议的真实字段名/类型派生）──────────────────────

const OPTIONAL_PACKETS = new Set(['playerInput', 'tickEnd']);

/** 用 minecraft-data 校验：包名必须存在于该版本的协议数据（不可用或缺失即抛错）。 */
export function assertPacketsSupported(mcVersion, table = packetsFor(mcVersion)) {
  const data = protocolDataFor(mcVersion);
  if (!data) throw new Error(`minecraft-data 无 ${mcVersion} 的协议数据（假客户端无法使用该版本）`);
  const json = JSON.stringify(data.play?.toServer ?? {});
  const missing = Object.entries(table)
    .filter(([key, name]) => !OPTIONAL_PACKETS.has(key) && !json.includes('"' + name + '"'))
    .map(([k, v]) => `${k}=${v}`);
  if (missing.length) throw new Error(`${mcVersion} 协议数据缺少包名：${missing.join(', ')}`);
  return table;
}


/**
 * 按该版本协议**真实声明的字段与类型**构造聊天/命令载荷。
 *
 * 为什么不用库的 `client.chat()`：当前 minecraft-protocol 版本**没有**该 API（实测 `client.chat is not
 * a function`），而"包名/字段随版本变化"的事实本来就该由协议层负责。
 *
 * ⚠️ 必须按**类型**填、不能想当然的两个字段（都是本会话踩过的坑）：
 *   · `acknowledged` 是 **`["buffer",{count:3}]`（LastSeenMessages.b）**，不是布尔！填 `false` 会
 *     **序列化失败**——不只是"包没发出"，未捕获的异常还会**打断库的内部循环**（keep-alive 回包也坏掉），
 *     服务端因此 +30s `Timed out`，表现为"之后所有客户端动作都被忽略"（1.21.4 上实测到，19 项红）。
 *   · `offset`/`signature`/`messageCount` 按需填；`signature`（option buffer）留空 = 未签名。
 * 1.19–1.20.4 的服务端要求**已签名会话**，其命令类步骤按 `caps.chatSignature` 判为不可测（套件会跳过）。
 */
let CHAT_MESSAGE_COUNT = 0; // 1.19+ 防重放：messageCount 必须**单调递增**

function chatPayload(mcVersion, packet, text, isCommand) {
  const fields = packetFields(mcVersion, packet) ?? [];
  const p = {};
  if (fields.includes('message')) p.message = isCommand ? (String(text).startsWith('/') ? text : '/' + text) : text;
  if (fields.includes('command')) p.command = String(text).replace(/^\//, '');
  if (fields.includes('timestamp')) p.timestamp = Date.now();
  if (fields.includes('salt')) p.salt = Math.floor(Math.random() * 0x7fffffff);
  if (fields.includes('messageCount')) p.messageCount = ++CHAT_MESSAGE_COUNT;
  if (fields.includes('argumentSignatures')) p.argumentSignatures = [];
  if (fields.includes('offset')) p.offset = 0;
  // acknowledged = LastSeenMessages.b（3 字节 buffer）：全 0 = "没有待确认消息"（协议常规形态）
  if (fields.includes('acknowledged')) p.acknowledged = Buffer.alloc(3, 0);
  return p;
}

/**
 * 该版本的载荷构造器表：**按该版本协议数据的真实字段名/类型**派生（不硬编码某一个版本的形态）。
 * 覆盖：`position`（onGround vs flags）、`chat_command`（1.19–1.20.4 需签名相关字段；<1.19 为 message）、
 * `use_item`/`block_dig`（sequence/rotation 是否存在）、以及物品栈（`emptyItemFor`，见上）。
 */
export function payloadsFor(mcVersion) {
  const pk = packetsFor(mcVersion);
  const caps = capabilitiesFor(mcVersion);
  const piF = packetFields(mcVersion, pk.playerInput);

  return {
    ...payloads,
    // 位移：1.21.1 及更早是 onGround(boolean)，1.21.4+ 是 flags(byte)
    position: caps.positionField === 'onGround'
      ? (x, y, z, onGround = true) => ({ x, y, z, onGround })
      : (x, y, z, onGround = true) => ({ x, y, z, flags: onGround ? 1 : 0 }),
    // 26.3+ 的 teleport_confirm 带解析后的坐标/朝向；旧版本只有 teleportId（由协议字段派生）。
    teleportConfirm: (p) => {
      const tp = p && typeof p === 'object' ? p : { teleportId: p };
      const fields = packetFields(mcVersion, pk.teleportConfirm);
      return fields.includes('x')
        ? { teleportId: tp.teleportId, x: tp.x, y: tp.y, z: tp.z, yaw: tp.yaw, pitch: tp.pitch }
        : { teleportId: tp.teleportId };
    },
    // 物品栈：按该版本协议的**真实类型**派生空物品（1.21.8+/26.x 是 option 形态 ⇒ 必须为 null）
    windowClick: (windowId, stateId, slot, mode, mouseButton = 0) => ({
      windowId, stateId, slot, mouseButton, mode, changedSlots: [], cursorItem: emptyItemFor(mcVersion),
    }),
    blockDig: caps.blockDigSequence
      ? (status, location, face, sequence) => ({ status, location, face, sequence })
      : (status, location, face) => ({ status, location, face }),
    useItem: caps.useItemRotation
      ? (hand, sequence) => ({ hand, sequence: sequence ?? 0, rotation: { x: 0, y: 0 } })
      : (hand, sequence) => (caps.useItemSequence ? { hand, sequence: sequence ?? 0 } : { hand }),
    // 输入包字段名按该版本协议派生（1.21.2+ 实测为 `inputs`；bit5 = 潜行）
    playerInput: piF.length ? (on) => ({ [piF[0]]: on ? 0x20 : 0 }) : (on) => ({ inputs: on ? 0x20 : 0 }),
    /** 普通聊天文本（探针）。 */
    chatMessage: (text) => chatPayload(mcVersion, pk.chatMessage, text, false),
    /** 命令（1.18.x 走 legacy `chat` 带 '/' 前缀；1.19+ 走 `chat_command`）。 */
    command: (cmd) => chatPayload(mcVersion, pk.chatCommand, cmd, true),
  };
}
