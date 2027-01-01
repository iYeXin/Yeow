// CLI：连接本地 daemon，创建/关闭虚拟客户端并执行常用玩家行为。
import { homedir } from 'node:os';
import { mkdirSync, readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ClientDaemon } from './daemon.js';
import { parseServerAddress } from './ping.js';

const STATE_DIR = process.env.YEOW_TEST_CLIENT_HOME || join(homedir(), '.yeow-test-client');
const STATE_FILE = join(STATE_DIR, 'daemon.json');

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq >= 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else if (a === '--') { positional.push(...argv.slice(i + 1)); break; }
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) { flags[a.slice(2)] = argv[++i]; }
      else flags[a.slice(2)] = true;
    } else positional.push(a);
  }
  return { flags, positional };
}

function readState() {
  if (!existsSync(STATE_FILE)) return null;
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { return null; }
}

function writeState(state) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
}

function removeState() {
  try { unlinkSync(STATE_FILE); } catch { /* ignore */ }
}

function daemonTarget() {
  const url = process.env.YEOW_TEST_CLIENT_URL || readState()?.url;
  const token = process.env.YEOW_TEST_CLIENT_TOKEN || readState()?.token;
  if (!url || !token) {
    throw new Error(`未发现本地 daemon。先运行：yeow-test-client serve（状态文件 ${STATE_FILE}）`);
  }
  return { url: url.replace(/\/$/, ''), token };
}

async function request(method, path, body, target = daemonTarget()) {
  const res = await fetch(target.url + path, {
    method,
    headers: {
      authorization: `Bearer ${target.token}`,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : undefined; } catch { /* ignore */ }
  if (!res.ok) {
    const err = json?.error;
    throw new Error(err ? `${err.code}: ${err.message}` : `HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  return json;
}

function print(value, flags) {
  if (flags.json) {
    process.stdout.write(JSON.stringify(value ?? null, null, 2) + '\n');
    return;
  }
  if (value && typeof value === 'object' && value.ok === true) {
    if ('result' in value && value.result !== null && value.result !== undefined) print(value.result, flags);
    else process.stdout.write('ok\n');
    return;
  }
  if (typeof value === 'string') { process.stdout.write(value + '\n'); return; }
  if (Array.isArray(value)) { for (const x of value) process.stdout.write(String(x) + '\n'); return; }
  process.stdout.write(JSON.stringify(value ?? null, null, 2) + '\n');
}

function action(clientId, action, params) {
  return request('POST', `/v1/clients/${encodeURIComponent(clientId)}/actions`, { action, ...params });
}

function parseTriple(text) {
  const parts = String(text).split(',').map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) throw new Error('需要形如 1,64,0 的三个数字');
  return parts;
}

function parseBool(v, dflt) {
  if (v === undefined) return dflt;
  return !(v === 'false' || v === '0' || v === false);
}

function parseEventStream(res, onEvent) {
  return (async () => {
    const decoder = new TextDecoder();
    let buf = '';
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let event = 'message';
        const data = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
        }
        if (data.length) {
          let payload;
          try { payload = JSON.parse(data.join('\n')); } catch { payload = data.join('\n'); }
          if (await onEvent(event, payload) === false) return;
        }
      }
    }
  })();
}

async function cmdServe(flags) {
  const host = typeof flags.host === 'string' ? flags.host : '127.0.0.1';
  const port = Number(flags.port ?? 25580);
  const token = typeof flags.token === 'string' ? flags.token : undefined;
  if (port === 25580) {
    // 端口已被占用时明确报错，避免误以为启动成功。
  }
  const daemon = new ClientDaemon({ host, port, token });
  await daemon.start();
  writeState({ url: daemon.url, token: daemon.token, pid: process.pid });
  process.stdout.write(`@yeow/test-client daemon running at ${daemon.url}\n`);
  process.stdout.write(`token: ${daemon.token}\n`);
  process.stdout.write(`state: ${STATE_FILE}\n`);
  const shutdown = async () => {
    removeState();
    try { await daemon.close(); } catch { /* ignore */ }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function cmdConnect(args, flags) {
  const server = flags.server ?? args[1];
  if (!server) throw new Error('用法：yeow-test-client connect <host:port> --username=Bot [--version=auto]');
  const { host, port } = parseServerAddress(server);
  const body = {
    host,
    port,
    username: flags.username ?? flags.name ?? 'YeowBot',
    version: flags.version ?? 'auto',
    auth: flags.auth ?? 'offline',
    timeout: flags.timeout ? Number(flags.timeout) : undefined,
  };
  const created = await request('POST', '/v1/clients', body);
  if (flags.json) print(created, flags);
  else {
    process.stdout.write(`${created.id}\n`);
    process.stderr.write(`connected ${created.username} → ${created.host}:${created.port} (${created.version}, protocol ${created.protocol})\n`);
  }
}

async function cmdList(flags) {
  const { clients } = await request('GET', '/v1/clients');
  if (flags.json) { print(clients, flags); return; }
  if (!clients.length) { process.stdout.write('(no clients)\n'); return; }
  for (const c of clients) process.stdout.write(`${c.id}\t${c.username}\t${c.version}\t${c.connected ? 'connected' : 'closed'}\t${c.host}:${c.port}\n`);
}

async function cmdEvents(args, flags) {
  const id = args[1];
  if (!id) throw new Error('用法：yeow-test-client events <id> [--raw]');
  const { url, token } = daemonTarget();
  const q = new URLSearchParams();
  if (flags.raw) q.set('raw', '1');
  q.set('token', token);
  const res = await fetch(`${url}/v1/clients/${encodeURIComponent(id)}/events?${q}`);
  if (!res.ok) throw new Error(`connect events failed: HTTP ${res.status}`);
  await parseEventStream(res, (event, payload) => {
    if (flags.json) process.stdout.write(JSON.stringify({ event, payload }) + '\n');
    else process.stdout.write(`[${event}] ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n`);
  });
}

async function cmdWait(args, flags) {
  const id = args[1];
  if (!id) throw new Error('用法：yeow-test-client wait <id> --event=message --contains=foo [--timeout=5000]');
  const event = flags.event ?? 'message';
  const contains = flags.contains;
  const timeout = Number(flags.timeout ?? 5000);
  const { url, token } = daemonTarget();
  const q = new URLSearchParams({ token });
  if (flags.raw) q.set('raw', '1');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let found = null;
  try {
    const res = await fetch(`${url}/v1/clients/${encodeURIComponent(id)}/events?${q}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`connect events failed: HTTP ${res.status}`);
    await parseEventStream(res, (ev, payload) => {
      if (ev !== event) return true;
      const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
      if (contains === undefined || text.includes(String(contains))) { found = { event: ev, payload }; return false; }
      return true;
    });
    // 流被关闭时可能已找到
    if (found) { print(found, flags); return; }
    throw new Error(`timeout waiting for ${event}${contains ? ` containing ${contains}` : ''}`);
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`timeout waiting for ${event}${contains ? ` containing ${contains}` : ''}`);
    throw e;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function usage() {
  return `@yeow/test-client — headless Minecraft protocol test client

Daemon / SDK:
  yeow-test-client serve [--host=127.0.0.1] [--port=25580] [--token=...]
  yeow-test-client versions
  yeow-test-client connect <host:port> [--username=Bot] [--version=auto] [--auth=offline]
  yeow-test-client list
  yeow-test-client status <id>
  yeow-test-client actions

Player behaviors:
  yeow-test-client chat <id> <text...>
  yeow-test-client command <id> <command...>
  yeow-test-client tab <id> <text...>
  yeow-test-client move <id> --to=x,y,z | --by=dx,dy,dz
  yeow-test-client look <id> --yaw=<n> --pitch=<n>
  yeow-test-client sneak <id> on|off
  yeow-test-client use <id> [--hand=0]
  yeow-test-client dig <id> [--x= --y= --z= --instant=true]
  yeow-test-client click <id> --slot=<n> [--mode=0] [--button=0]
  yeow-test-client drop <id> [--slot=0]
  yeow-test-client held <id> <slot>
  yeow-test-client window-close <id> [--window-id=<n>]
  yeow-test-client respawn <id>
  yeow-test-client raw <id> <packet> [json]
  yeow-test-client close <id>              # disconnect client
  yeow-test-client events <id> [--raw]     # stream SSE events
  yeow-test-client wait <id> --event=message --contains=foo [--timeout=5000]
  --event 可选 message / title / subtitle / actionBar / bossBar / inventory / scoreboard / recipe / recipeBook / advancement
  --json                                    # machine-readable output
`;
}

export async function runCli(argv = process.argv.slice(2)) {
  const { flags, positional } = parseArgs(argv);
  const cmd = positional[0] || 'help';
  const args = positional;
  try {
    if (cmd === 'help' || cmd === '--help' || cmd === '-h') { process.stdout.write(usage()); return; }
    if (cmd === 'serve' || cmd === 'daemon') { await cmdServe(flags); return; }
    if (cmd === 'versions') { print(await request('GET', '/v1/versions'), flags); return; }
    if (cmd === 'actions') { print(await request('GET', '/v1/actions'), flags); return; }
    if (cmd === 'connect') { await cmdConnect(args, flags); return; }
    if (cmd === 'list') { await cmdList(flags); return; }
    if (cmd === 'status') { if (!args[1]) throw new Error('用法：status <id>'); print(await request('GET', `/v1/clients/${encodeURIComponent(args[1])}`), flags); return; }
    if (cmd === 'events') { await cmdEvents(args, flags); return; }
    if (cmd === 'wait') { await cmdWait(args, flags); return; }
    if (cmd === 'close') {
      if (!args[1]) throw new Error('用法：close <id>');
      print(await request('DELETE', `/v1/clients/${encodeURIComponent(args[1])}`), flags);
      return;
    }
    const id = args[1];
    if (!id) throw new Error(`missing client id for ${cmd}`);
    if (cmd === 'chat') { print(await action(id, 'chat', { text: args.slice(2).join(' ') }), flags); return; }
    if (cmd === 'command' || cmd === 'cmd') { print(await action(id, 'command', { command: args.slice(2).join(' ') }), flags); return; }
    if (cmd === 'tab' || cmd === 'tab-complete') { print(await action(id, 'tabComplete', { text: args.slice(2).join(' ') }), flags); return; }
    if (cmd === 'move') {
      if (flags.to !== undefined) {
        const [x, y, z] = parseTriple(flags.to);
        print(await action(id, 'moveTo', { x, y, z, onGround: parseBool(flags.onGround, true) }), flags);
      } else if (flags.by !== undefined) {
        const [dx, dy, dz] = parseTriple(flags.by);
        print(await action(id, 'moveBy', { dx, dy, dz, onGround: parseBool(flags.onGround, true) }), flags);
      } else {
        const [dx, dy, dz] = args.slice(2).map(Number);
        if (![dx, dy, dz].every(Number.isFinite) || args.length < 5) throw new Error('用法：move <id> --to=x,y,z | --by=dx,dy,dz');
        print(await action(id, 'moveBy', { dx, dy, dz }), flags);
      }
      return;
    }
    if (cmd === 'look') {
      const yaw = Number(flags.yaw ?? args[2]);
      const pitch = Number(flags.pitch ?? args[3]);
      if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) throw new Error('用法：look <id> --yaw=<n> --pitch=<n>');
      print(await action(id, 'look', { yaw, pitch }), flags);
      return;
    }
    if (cmd === 'sneak') { print(await action(id, 'sneak', { on: args[2] === 'on' || args[2] === 'true' }), flags); return; }
    if (cmd === 'use') { print(await action(id, 'useItem', { hand: Number(flags.hand ?? args[2] ?? 0) }), flags); return; }
    if (cmd === 'dig') {
      const params = {};
      for (const k of ['x', 'y', 'z']) if (flags[k] !== undefined) params[k] = Number(flags[k]);
      if (flags.face !== undefined) params.face = Number(flags.face);
      if (flags.instant !== undefined) params.instant = parseBool(flags.instant, true);
      print(await action(id, 'dig', params), flags);
      return;
    }
    if (cmd === 'click') {
      if (flags.slot === undefined) throw new Error('用法：click <id> --slot=<n> [--mode=0] [--button=0]');
      print(await action(id, 'click', {
        slot: Number(flags.slot),
        mode: Number(flags.mode ?? 0),
        button: Number(flags.button ?? 0),
        ...(flags.windowId !== undefined ? { windowId: Number(flags.windowId) } : {}),
      }), flags);
      return;
    }
    if (cmd === 'drop') { print(await action(id, 'drop', { slot: Number(flags.slot ?? args[2] ?? 0) }), flags); return; }
    if (cmd === 'held') { print(await action(id, 'heldItem', { slot: Number(args[2] ?? 0) }), flags); return; }
    if (cmd === 'window-close') { print(await action(id, 'closeWindow', flags.windowId !== undefined ? { windowId: Number(flags.windowId) } : {}), flags); return; }
    if (cmd === 'respawn') { print(await action(id, 'respawn', {}), flags); return; }
    if (cmd === 'raw') {
      if (!args[2]) throw new Error('用法：raw <id> <packet> [json]');
      let data = {};
      if (args[3]) { try { data = JSON.parse(args.slice(3).join(' ')); } catch (e) { throw new Error(`raw payload 不是 JSON：${e.message}`); } }
      print(await request('POST', `/v1/clients/${encodeURIComponent(id)}/raw`, { packet: args[2], data }), flags);
      return;
    }
    throw new Error(`unknown command: ${cmd}\n\n${usage()}`);
  } catch (e) {
    process.stderr.write(`error: ${e?.message ?? e}\n`);
    process.exitCode = 1;
  }
}
