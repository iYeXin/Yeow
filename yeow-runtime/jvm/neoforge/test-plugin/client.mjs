// PoC 假客户端：连上 NeoForge 开发服务器（离线模式），触发 playerJoin / playerQuit 事件。
// 复用 tests/lib/mc.mjs（minecraft-protocol + 协议能力表）；26.1 对应客户端版本 '26.1'。
import { connectFake } from '../../../../tests/lib/mc.mjs';

const port = Number(process.env.PORT || 25599);
const version = process.env.MC_VERSION || '26.1';
const username = process.env.USERNAME_POC || 'PocPlayer';
const holdMs = Number(process.env.HOLD_MS || 3000);

const c = connectFake({ host: '127.0.0.1', port, username, version });

// 26.1 的 configuration 阶段：服务端会发 `ping`，客户端必须回 `pong` 才会收到
// `finish_configuration`。minecraft-protocol 对此版本未自动应答，这里手动补上（否则永远停在该阶段）。
const raw = c.client;
for (const ev of ['ping', 'config_ping']) {
    raw.on(ev, (payload) => {
        try { raw.write('pong', payload ?? {}); } catch (e) { /* 包名不匹配时忽略 */ }
    });
}

const timeout = setTimeout(() => {
    console.error('[poc-client] join timeout (10s)');
    try { c.disconnect(); } catch { /* ignore */ }
    process.exit(1);
}, 10_000);

try {
    await c.joined;
    clearTimeout(timeout);
    console.log('[poc-client] joined as ' + username + ' (protocol ' + version + ')');
    await new Promise((r) => setTimeout(r, holdMs));
    c.disconnect();
    console.log('[poc-client] disconnected');
    // 给服务端时间派发 playerQuit
    await new Promise((r) => setTimeout(r, 1500));
    process.exit(0);
} catch (e) {
    clearTimeout(timeout);
    console.error('[poc-client] failed: ' + (e && e.message ? e.message : e));
    process.exit(1);
}
