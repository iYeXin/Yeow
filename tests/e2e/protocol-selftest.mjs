#!/usr/bin/env node
// 协议能力层自检（**纯 Node，不启动服务器**）：把"从 minecraft-data 协议数据推导的语义能力"
// 与已知事实对照。协议数据漂移（包名/字段改名）时这里会先失败，而不是在多版本 e2e 里表现为
// "服务端不理会我们的动作"。
//
//   node tests/e2e/protocol-selftest.mjs
//
// 期望值是**语义事实**（如"1.19.4 的命令包携带 last-seen ack 字段"），不是协议号硬编码；
// minecraft-data 缺某版本协议数据时跳过该版本（如实报告，不伪造通过）。
import { resolveProtocol, capabilitiesFor, protocolDataFor, CAPS_SCHEMA } from '../lib/protocol.mjs';

const CASES = [
  { client: '1.18.2', expect: { chatKind: 'chat', chatSignature: 'none', commandAck: 'none' } },
  { client: '1.19.4', expect: { chatKind: 'chat_command', chatSignature: 'required', commandAck: 'lastSeen' } },
  { client: '1.20.4', expect: { chatKind: 'chat_command', chatSignature: 'required', commandAck: 'lastSeen' } },
  { client: '1.21.1', expect: { chatKind: 'chat_command', chatSignature: 'none', hasPlayerInput: false } },
  { client: '1.21.4', expect: { chatKind: 'chat_command', chatSignature: 'none', positionField: 'flags', hasPlayerInput: true, hasPlayerLoaded: true, sneakVia: 'entity_action' } },
  { client: '1.21.8', expect: { emptyItem: null, sneakVia: 'player_input' } },
  { client: '26.1', expect: { emptyItem: null, hasPlayerInput: true, sneakVia: 'player_input' } },
  { client: '26.3', expect: { emptyItem: null, hasPlayerInput: true, hasPlayerLoaded: true, sneakVia: 'player_input' } },
];

let failed = 0;
let skipped = 0;

if (typeof CAPS_SCHEMA !== 'number') { console.error('CAPS_SCHEMA missing'); failed++; }

for (const c of CASES) {
  if (!protocolDataFor(c.client)) { console.log(`skip  ${c.client}  (minecraft-data 无协议数据)`); skipped++; continue; }
  const caps = capabilitiesFor(c.client);
  const bad = [];
  for (const [k, v] of Object.entries(c.expect)) {
    if (caps[k] !== v) bad.push(`${k}=${JSON.stringify(caps[k])} (expected ${JSON.stringify(v)})`);
  }
  if (bad.length) { console.log(`FAIL  ${c.client}  ${bad.join('; ')}`); failed++; }
  else console.log(`ok    ${c.client}  chat=${caps.chatKind} sig=${caps.chatSignature} pos=${caps.positionField} empty=${JSON.stringify(caps.emptyItem)}`);
}

// resolveProtocol 的版本分离：服务端补丁号可以不被客户端库支持（26.1.2 → 26.1）
try {
  const r = resolveProtocol({ serverVersion: '26.1.2', clientVersion: '26.1' });
  if (r.serverVersion !== '26.1.2' || r.clientVersion !== '26.1') { console.log('FAIL  resolveProtocol version split'); failed++; }
  else if (!r.caps || r.caps.schema !== CAPS_SCHEMA) { console.log('FAIL  resolveProtocol caps schema'); failed++; }
  else console.log(`ok    resolveProtocol  server=26.1.2 client=26.1 proto=${r.protocol}`);
} catch (e) { console.log('FAIL  resolveProtocol: ' + e.message); failed++; }

if (failed) { console.log(`\n${failed} failed${skipped ? `, ${skipped} skipped` : ''}`); process.exit(1); }
console.log(`\nall ok${skipped ? ` (${skipped} skipped)` : ''}`);
