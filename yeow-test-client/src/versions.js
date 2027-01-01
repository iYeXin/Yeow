// 版本 Profile：客户端支持声明的单一事实来源。
//
// 说明：
// - `mc` 是用户可传入的 Minecraft 服务端版本名（也是 auto 匹配时对外展示的名字）。
// - `clientVersion` 是协议库使用的客户端版本（服务端补丁号可能不在上游协议数据中，
//   例如 26.1.2 使用 26.1 的数据）。
// - 协议号从协议数据动态读取，避免在多个地方硬编码数字。
import {
  capabilitiesFor, protocolNumber, protocolSupports, cmpVersion, supportsPacket,
} from './protocol.js';

/** 已在 Yeow e2e 矩阵中验证过的服务端版本。 */
export const VERSION_DEFINITIONS = Object.freeze([
  { mc: '1.18.2', clientVersion: '1.18.2' },
  { mc: '1.19.4', clientVersion: '1.19.4' },
  { mc: '1.20.4', clientVersion: '1.20.4' },
  { mc: '1.21.1', clientVersion: '1.21.1' },
  { mc: '1.21.4', clientVersion: '1.21.4' },
  { mc: '1.21.8', clientVersion: '1.21.8' },
  { mc: '26.1.2', clientVersion: '26.1' },
  { mc: '26.3', clientVersion: '26.3' },
]);

const ALIASES = {
  '26.1': '26.1.2',
  '26.1.1': '26.1.2',
};

/** 已知的服务端行为限制（不依赖版本正则；仅在构建 Profile 时声明）。 */
function declaredLimitations(def, raw) {
  const out = {};
  // 1.19–1.20.4 的 chat_command 需要已签名会话；离线假客户端没有 profile key。
  if (raw.chatSignature === 'required') {
    out.command = {
      level: 'none',
      reason: 'chat_command requires a signed chat session on this protocol (offline client has no profile key)',
    };
  }
  // 现有 e2e 在 1.21.8 / 26.1.2 / 26.3 上未观察到 PlayerToggleSneakEvent。
  // 客户端仍会发送 player_input；在行为层修复前如实标记为 approx。
  if (cmpVersion(def.mc, '1.21.8') >= 0) {
    out.sneak = {
      level: 'approx',
      reason: 'player_input path does not reliably trigger PlayerToggleSneakEvent on this version yet',
    };
  }
  if (!supportsPacket(def.clientVersion, 'window_click')) out.drop = { level: 'none', reason: 'window_click unavailable' };
  if (!supportsPacket(def.clientVersion, 'tick_end')) {
    // tick_end 不是行为能力，这里仅作为调试信息保留在 raw 中。
  }
  return out;
}

function makeCapabilities(def, raw) {
  const limitations = declaredLimitations(def, raw);
  const cap = (name, fallback = 'full') => ({
    level: limitations[name]?.level ?? fallback,
    ...(limitations[name]?.reason ? { reason: limitations[name].reason } : {}),
  });
  return {
    chat: cap('chat'),
    command: cap('command'),
    tabComplete: cap('tabComplete'),
    move: cap('move'),
    look: cap('look'),
    sneak: cap('sneak'),
    dig: cap('dig'),
    useItem: cap('useItem'),
    drop: cap('drop'),
    click: cap('click'),
    closeWindow: cap('closeWindow'),
    heldItem: cap('heldItem'),
    respawn: cap('respawn'),
  };
}

function buildProfile(def) {
  if (!protocolSupports(def.clientVersion)) {
    return null;
  }
  const raw = capabilitiesFor(def.clientVersion);
  const protocol = protocolNumber(def.clientVersion);
  return Object.freeze({
    ...def,
    protocol,
    java: cmpVersion(def.mc, '26.1') >= 0 ? 25 : cmpVersion(def.mc, '1.21') >= 0 ? 21 : 17,
    capabilities: Object.freeze(makeCapabilities(def, raw)),
    rawCapabilities: Object.freeze(raw),
  });
}

let profileCache = null;
function allProfiles() {
  if (profileCache) return profileCache;
  profileCache = VERSION_DEFINITIONS.map(buildProfile).filter(Boolean);
  return profileCache;
}

/** 当前已声明支持的服务端版本（动态读取协议数据，缺失的会从列表移除并暴露 in diagnostics）。 */
export function getSupportedVersions() {
  return allProfiles().map((p) => ({
    mc: p.mc,
    protocol: p.protocol,
    clientVersion: p.clientVersion,
    java: p.java,
    capabilities: p.capabilities,
    rawCapabilities: p.rawCapabilities,
  }));
}

/** 按显式版本名解析 Profile。找不到时抛出可诊断错误。 */
export function resolveProfile(version) {
  const wanted = String(version ?? '').trim();
  const normalized = ALIASES[wanted] ?? wanted;
  const profile = allProfiles().find((p) => p.mc === normalized || p.clientVersion === normalized);
  if (!profile) {
    const supported = allProfiles().map((p) => p.mc).join(', ');
    throw new Error(`不支持的 Minecraft 版本 "${version}"；当前支持：${supported}`);
  }
  return profile;
}

/**
 * 通过服务端 Server List Ping 的 protocol 号自动匹配 Profile。
 * protocol 号优先于版本名字符串，因为同一协议可能对应多个补丁版本。
 */
export function resolveProfileFromPing(pingResponse) {
  const protocol = Number(pingResponse?.version?.protocol);
  if (!Number.isFinite(protocol)) {
    throw new Error('服务端 Ping 响应不包含 version.protocol，无法自动识别版本');
  }
  const byProtocol = allProfiles().filter((p) => p.protocol === protocol);
  if (byProtocol.length === 1) return byProtocol[0];
  if (byProtocol.length > 1) {
    const name = String(pingResponse?.version?.name ?? '');
    const hit = byProtocol.find((p) => name === p.mc || name === p.clientVersion);
    if (hit) return hit;
    return byProtocol[0];
  }
  const name = String(pingResponse?.version?.name ?? '');
  const byName = allProfiles().find((p) => name === p.mc || name === p.clientVersion);
  if (byName) return byName;
  const supported = allProfiles().map((p) => `${p.mc}(protocol ${p.protocol})`).join(', ');
  throw new Error(`服务端协议版本 ${protocol}（${name || 'unknown'}）不在测试客户端支持范围；当前支持：${supported}`);
}

/** 某个 Profile 的 capabilities 对象转成 supports() 查询。 */
export function capabilityLevel(profile, action) {
  return profile?.capabilities?.[action]?.level ?? 'none';
}

/** 用于诊断：列出所有 declared 版本与协议号（不建立连接）。 */
export function describeSupportedVersions() {
  return allProfiles().map((p) => ({
    mc: p.mc,
    protocol: p.protocol,
    clientVersion: p.clientVersion,
    java: p.java,
    capabilities: Object.fromEntries(
      Object.entries(p.capabilities).map(([k, v]) => [k, { level: v.level, ...(v.reason ? { reason: v.reason } : {}) }]),
    ),
  }));
}
