// 本地 HTTP Daemon：把 VirtualClient 暴露为 REST + SSE，供 CLI 或任何语言的控制面使用。
import http from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { VirtualClient } from './client.js';
import { describeSupportedVersions } from './versions.js';
import { TestClientError, TimeoutError, UnsupportedBehaviorError, InvalidStateError, ConnectionClosedError } from './errors.js';

const SSE_EVENTS = [
  'message', 'title', 'subtitle', 'actionBar', 'bossBar', 'health', 'inventory', 'window',
  'scoreboard', 'recipe', 'recipeBook', 'advancement', 'disconnect', 'kick', 'error', 'end',
];

const ACTIONS = {
  chat: (c, p) => c.chat(p.text ?? p.message ?? ''),
  command: (c, p) => c.command(p.command ?? p.text ?? ''),
  tabComplete: (c, p) => c.tabComplete(p.text ?? '', { timeout: p.timeout ?? 5000 }),
  moveTo: (c, p) => c.moveTo(p.x, p.y, p.z, { onGround: p.onGround ?? true }),
  moveBy: (c, p) => c.moveBy(p.dx, p.dy, p.dz, { onGround: p.onGround ?? true }),
  look: (c, p) => c.look(p.yaw, p.pitch, { onGround: p.onGround ?? true }),
  sneak: (c, p) => c.sneak(p.on ?? p.sneaking ?? false),
  useItem: (c, p) => c.useItem(p.hand ?? 0),
  dig: (c, p) => c.dig({ x: p.x, y: p.y, z: p.z, face: p.face ?? 1, instant: p.instant ?? true }),
  drop: (c, p) => c.dropHeld(p.hotbarSlot ?? p.slot ?? 0),
  dropHeld: (c, p) => c.dropHeld(p.hotbarSlot ?? p.slot ?? 0),
  click: (c, p) => c.click(p.slot ?? 0, { mode: p.mode ?? 0, button: p.button ?? 0, windowId: p.windowId }),
  closeWindow: (c, p) => c.closeWindow(p.windowId),
  heldItem: (c, p) => c.heldItem(p.slot ?? 0),
  respawn: (c) => c.respawn(),
};

function safeJson(value) {
  return JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new TestClientError('request body too large', { code: 'invalid-argument' }));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw.trim()) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new TestClientError(`invalid JSON body: ${e.message}`, { code: 'invalid-argument' })); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, value) {
  const body = safeJson(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function errorStatus(err) {
  if (err instanceof UnsupportedBehaviorError || err?.code === 'unsupported-behavior') return 422;
  if (err instanceof InvalidStateError || err?.code === 'invalid-state') return 409;
  if (err instanceof TimeoutError || err?.code === 'timeout') return 408;
  if (err instanceof ConnectionClosedError || err?.code === 'connection-closed') return 410;
  if (err?.code === 'invalid-argument') return 400;
  return 500;
}

function sendError(res, err) {
  const status = errorStatus(err);
  const code = err?.code ?? 'error';
  sendJson(res, status, { error: { code: typeof code === 'string' ? code : 'error', message: String(err?.message ?? err), details: err?.details } });
}

/**
 * 本地控制 daemon。默认只绑定回环地址并要求 bearer token。
 * 用法：`const daemon = await createDaemon({ port: 0 }); daemon.url / daemon.token`。
 */
export class ClientDaemon {
  constructor({ host = '127.0.0.1', port = 0, token = null } = {}) {
    this.host = host;
    this.requestedPort = port;
    this.token = token || randomBytes(24).toString('hex');
    this.clients = new Map();
    this._server = null;
    this._sse = new Set();
    this._closed = false;
    this.port = null;
  }

  get url() {
    if (!this.port) throw new TestClientError('daemon has not started yet', { code: 'invalid-state' });
    const host = this.host === '0.0.0.0' || this.host === '::' ? '127.0.0.1' : this.host;
    return `http://${host.includes(':') ? `[${host}]` : host}:${this.port}`;
  }

  async start() {
    this._server = http.createServer((req, res) => {
      this._handle(req, res).catch((e) => {
        if (!res.headersSent) sendError(res, e);
        else try { res.end(); } catch { /* ignore */ }
      });
    });
    await new Promise((resolve, reject) => {
      this._server.once('error', reject);
      this._server.listen(this.requestedPort, this.host, () => resolve());
    });
    this.port = this._server.address().port;
    return this;
  }

  async close() {
    if (this._closed) return;
    this._closed = true;
    for (const sse of this._sse) {
      try { sse.end(); } catch { /* ignore */ }
    }
    this._sse.clear();
    for (const c of this.clients.values()) {
      try { await c.close('daemon shutdown'); } catch { /* ignore */ }
    }
    this.clients.clear();
    if (this._server) {
      await new Promise((resolve) => this._server.close(() => resolve()));
      this._server = null;
    }
  }

  _auth(req, url) {
    const header = req.headers.authorization || '';
    const bearer = header.startsWith('Bearer ') ? header.slice(7) : null;
    const alt = req.headers['x-yeow-token'] ?? url.searchParams.get('token');
    return bearer === this.token || alt === this.token;
  }

  async _handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    if (!this._auth(req, url)) {
      sendJson(res, 401, { error: { code: 'unauthorized', message: 'missing or invalid daemon token' } });
      return;
    }
    const seg = url.pathname.split('/').filter(Boolean);
    if (seg[0] !== 'v1') { sendJson(res, 404, { error: { code: 'not-found', message: 'unknown route' } }); return; }

    if (req.method === 'GET' && seg[1] === 'health') {
      sendJson(res, 200, { ok: true, clients: this.clients.size, version: '0.1.0' });
      return;
    }
    if (req.method === 'GET' && seg[1] === 'versions') {
      sendJson(res, 200, { versions: describeSupportedVersions() });
      return;
    }
    if (req.method === 'GET' && seg[1] === 'actions') {
      sendJson(res, 200, { actions: Object.keys(ACTIONS) });
      return;
    }
    if (seg[1] === 'clients') {
      await this._clientsRoute(req, res, seg, url);
      return;
    }
    sendJson(res, 404, { error: { code: 'not-found', message: 'unknown route' } });
  }

  async _clientsRoute(req, res, seg, url) {
    const id = seg[2];
    if (!id && req.method === 'GET') {
      sendJson(res, 200, { clients: [...this.clients.values()].map((c) => c.describe()) });
      return;
    }
    if (!id && req.method === 'POST') {
      const body = await readJson(req);
      if (!body.username) throw new TestClientError('username is required', { code: 'invalid-argument' });
      const client = await VirtualClient.connect({
        host: body.host ?? '127.0.0.1',
        port: body.port ?? 25565,
        username: body.username,
        version: body.version ?? 'auto',
        auth: body.auth ?? 'offline',
        timeout: body.timeout ?? 15000,
      });
      const cid = randomUUID().slice(0, 8);
      client.id = cid;
      this.clients.set(cid, client);
      sendJson(res, 201, client.describe());
      return;
    }

    const client = this.clients.get(id);
    if (!client) { sendJson(res, 404, { error: { code: 'not-found', message: `unknown client: ${id}` } }); return; }

    if (req.method === 'GET' && !seg[3]) {
      sendJson(res, 200, client.describe());
      return;
    }
    if (req.method === 'DELETE' && !seg[3]) {
      this.clients.delete(id);
      await client.close('closed via api');
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === 'GET' && seg[3] === 'state') {
      sendJson(res, 200, client.describe().state);
      return;
    }
    if (req.method === 'GET' && seg[3] === 'packets') {
      const limit = Number(url.searchParams.get('limit') ?? 100);
      const direction = url.searchParams.get('direction') ?? undefined;
      const name = url.searchParams.get('name') ?? undefined;
      sendJson(res, 200, { packets: client.raw.history({ limit, direction, name }) });
      return;
    }
    if (req.method === 'GET' && seg[3] === 'events') {
      this._sse(req, res, client, url);
      return;
    }
    if (req.method === 'POST' && seg[3] === 'raw') {
      const body = await readJson(req);
      if (!body.packet) throw new TestClientError('packet is required', { code: 'invalid-argument' });
      client.raw.send(body.packet, body.data ?? {});
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === 'POST' && seg[3] === 'actions') {
      const body = await readJson(req);
      const action = body.action;
      const fn = ACTIONS[action];
      if (!fn) { sendJson(res, 400, { error: { code: 'unknown-action', message: `unknown action: ${action}` } }); return; }
      const params = body.params && typeof body.params === 'object' ? body.params : body;
      const result = await fn(client, params);
      sendJson(res, 200, { ok: true, result: result ?? null });
      return;
    }
    sendJson(res, 404, { error: { code: 'not-found', message: 'unknown route' } });
  }

  _sse(req, res, client, url) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(': connected\n\n');
    this._sse.add(res);
    const wantRaw = url.searchParams.get('raw') === '1';
    const events = [...SSE_EVENTS, ...(wantRaw ? ['packet', 'state'] : [])];
    const listeners = [];
    const write = (name, payload) => {
      if (res.writableEnded) return;
      try { res.write(`event: ${name}\ndata: ${safeJson(payload)}\n\n`); } catch { /* closed */ }
    };
    for (const name of events) {
      const fn = (payload) => write(name, payload);
      client.on(name, fn);
      listeners.push([name, fn]);
    }
    const heartbeat = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15000);
    heartbeat.unref?.();
    const cleanup = () => {
      clearInterval(heartbeat);
      for (const [name, fn] of listeners) client.off(name, fn);
      this._sse.delete(res);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
  }
}

/** 创建并启动 daemon 的便捷函数。 */
export async function createDaemon(options = {}) {
  return new ClientDaemon(options).start();
}
