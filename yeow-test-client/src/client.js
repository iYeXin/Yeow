// 版本无关的虚拟客户端：真实协议连接 + 高层玩家行为 + 状态/事件观察 + 底层逃生舱。
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import {
  clientLibraryFor, packetFields, supportsPacket, itemIdFor,
  payloadsFor, packetsFor,
} from './protocol.js';
import { resolveProfile, resolveProfileFromPing } from './versions.js';
import {
  TestClientError, UnsupportedBehaviorError, TimeoutError, ConnectionClosedError, InvalidStateError,
} from './errors.js';
import { pingServer, parseServerAddress } from './ping.js';

const DEFAULT_TIMEOUT = 15000;
const MAX_HISTORY = 800;

/** minecraft-protocol 会把 anonymousNbt 解析成 {type:'compound', value:{...}}；展开为普通组件对象。 */
function unwrapNbt(value, depth = 0) {
  if (depth > 12 || value == null) return value;
  if (Array.isArray(value)) return value.map((v) => unwrapNbt(v, depth + 1));
  if (typeof value !== 'object') return value;
  if (typeof value.type === 'string' && Object.prototype.hasOwnProperty.call(value, 'value')) {
    const kind = value.type;
    const inner = value.value;
    if (kind === 'compound' && inner && typeof inner === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(inner.value ?? inner)) out[k] = unwrapNbt(v, depth + 1);
      return out;
    }
    if (kind === 'list') {
      const list = inner && typeof inner === 'object' && 'value' in inner ? inner.value : inner;
      return Array.isArray(list) ? list.map((v) => unwrapNbt(v, depth + 1)) : [];
    }
    if (['string', 'byte', 'short', 'int', 'long', 'float', 'double'].includes(kind)) return inner;
    if (kind.endsWith('Array') && Array.isArray(inner)) return inner;
    return unwrapNbt(inner, depth + 1);
  }
  // 普通对象也可能是 compound 的内容（没有顶层 type wrapper）：递归展开其子字段。
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = unwrapNbt(v, depth + 1);
  return out;
}

/** 将组件树尽量还原为纯文本（用于 message/title 等可读视图；原始包仍在 raw 中）。 */
function extractText(value, depth = 0) {
  if (value == null || depth > 10) return '';
  if (typeof value === 'string') {
    // 旧版本（1.19 及以前）聊天组件的 message 字段是 JSON 字符串，而不是已解析对象。
    const s = value.trim();
    if ((s.startsWith('{') || s.startsWith('[')) && s.length > 1) {
      try {
        const parsed = JSON.parse(s);
        if (parsed && typeof parsed === 'object' && ('text' in parsed || 'translate' in parsed || 'extra' in parsed || 'with' in parsed)) {
          return extractText(parsed, depth + 1);
        }
      } catch { /* 普通文本 */ }
    }
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map((v) => extractText(v, depth + 1)).join('');
  if (typeof value !== 'object') return '';
  if (typeof value.type === 'string' && Object.prototype.hasOwnProperty.call(value, 'value')) {
    return extractText(unwrapNbt(value), depth + 1);
  }
  let out = '';
  if (typeof value.text === 'string') out += value.text;
  if (typeof value.translate === 'string') {
    out += value.translate;
    if (Array.isArray(value.with)) out += value.with.map((v) => extractText(v, depth + 1)).join('');
  }
  if (Array.isArray(value.extra)) out += value.extra.map((v) => extractText(v, depth + 1)).join('');
  if (!out) {
    for (const k of ['content', 'value', 'message']) {
      if (typeof value[k] === 'string') { out = value[k]; break; }
      if (value[k] && typeof value[k] === 'object') { out = extractText(value[k], depth + 1); if (out) break; }
    }
  }
  return out;
}

function messageText(data) {
  if (data == null) return '';
  if (typeof data === 'string') return data;
  if (typeof data.plainMessage === 'string') return data.plainMessage;
  if (data.content !== undefined) return extractText(data.content);
  if (data.message !== undefined) return extractText(data.message);
  if (data.text !== undefined) return extractText(data.text);
  return extractText(data);
}

function normalizeConnectInput(input, extra) {
  if (typeof input === 'string') {
    return { ...parseServerAddress(input), ...(extra ?? {}) };
  }
  return { ...(input ?? {}), ...(extra ?? {}) };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(message)), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}

export class VirtualClient extends EventEmitter {
  constructor(profile, options) {
    super();
    // 客户端错误不应因为用户没有注册 'error' listener 而杀死进程；用户仍可监听。
    this.on('error', () => {});
    this.id = options.id || randomUUID();
    this.username = options.username;
    this.host = options.host;
    this.port = options.port;
    this.version = profile.mc;
    this.clientVersion = profile.clientVersion;
    this.protocolVersion = profile.protocol;
    this.profile = profile;
    this.capabilities = profile.capabilities;

    this._options = options;
    this._lib = null;
    this._client = null;
    this._closed = false;
    this._closedError = null;
    this._ready = false;
    this._history = new Map();
    this._packets = [];
    this._connectDeferred = null;

    this._state = {
      connected: false,
      joined: false,
      playerLoaded: false,
      position: null,
      health: 20,
      food: 20,
      foodSaturation: 0,
      experience: { level: 0, progress: 0, total: 0 },
      gameMode: null,
      entityId: null,
      window: { windowId: 0, stateId: 0, inventoryType: null, title: null },
      windowState: { 0: 0 },
      selectedSlot: 0,
      tabTransactionId: 0,
      actionSequence: 0,
      sneaking: false,
      lastError: null,
      disconnect: null,
    };

    this.protocol = {
      serverVersion: profile.mc,
      clientVersion: profile.clientVersion,
      protocol: profile.protocol,
      rawCapabilities: profile.rawCapabilities,
      packets: packetsFor(profile.clientVersion),
      packetFields: (name) => packetFields(profile.clientVersion, name),
      supportsPacket: (name) => supportsPacket(profile.clientVersion, name),
      itemId: (name) => itemIdFor(profile.clientVersion, name),
      payloads: () => payloadsFor(profile.clientVersion),
    };

    const self = this;
    this.raw = {
      send: (packet, data = {}) => self._rawSend(packet, data),
      waitFor: (name, predicate = () => true, opts = {}) => self.waitFor('packet', (rec) => (
        rec.direction === 'in' && rec.name === name && predicate(rec.data)
      ), opts),
      history: (opts = {}) => self._packetHistory(opts),
      get client() { return self._client; },
      protocol: this.protocol,
    };

    this.messages = {
      waitFor: (predicate = () => true, opts = {}) => self.waitFor('message', predicate, opts),
      history: () => (this._history.get('message') ?? []).slice(),
    };

    this.player = {
      moveTo: (x, y, z, opts) => this.moveTo(x, y, z, opts),
      moveBy: (dx, dy, dz, opts) => this.moveBy(dx, dy, dz, opts),
      look: (yaw, pitch, opts) => this.look(yaw, pitch, opts),
      sneak: (on) => this.sneak(on),
      respawn: () => this.respawn(),
    };
    this.world = {
      dig: (opts) => this.dig(opts),
      useItem: (hand) => this.useItem(hand),
    };
    this.inventory = {
      click: (slot, opts) => this.click(slot, opts),
      dropHeld: (hotbarSlot) => this.dropHeld(hotbarSlot),
      close: (windowId) => this.closeWindow(windowId),
      heldItem: (slot) => this.heldItem(slot),
    };
  }

  static async connect(input, extra) {
    const options = normalizeConnectInput(input, extra);
    const host = options.host || '127.0.0.1';
    const port = Number(options.port ?? 25565);
    const username = options.username;
    if (!username) throw new TestClientError('username is required', { code: 'invalid-argument' });
    const timeout = Number(options.timeout ?? DEFAULT_TIMEOUT);
    const requestedVersion = options.version ?? 'auto';
    let profile;
    if (requestedVersion === 'auto' || requestedVersion === true) {
      const ping = await pingServer({ host, port, timeout: Math.min(timeout, 5000) });
      profile = resolveProfileFromPing(ping);
    } else {
      profile = resolveProfile(requestedVersion);
    }
    const client = new VirtualClient(profile, { ...options, host, port, username, version: requestedVersion });
    await client._open(timeout);
    return client;
  }

  get state() { return this._state; }
  get connected() { return this._state.connected; }
  get closed() { return this._closed; }

  supports(action) {
    return (this.capabilities?.[action]?.level ?? 'none') !== 'none';
  }

  capability(action) {
    return this.capabilities?.[action] ?? { level: 'none', reason: 'unknown behavior' };
  }

  _require(action) {
    const cap = this.capabilities?.[action];
    if (!cap || cap.level === 'none') {
      throw new UnsupportedBehaviorError(action, this.profile, cap?.reason);
    }
  }

  _ensureOpen() {
    if (this._closed) throw this._closedError ?? new ConnectionClosedError();
  }

  _ensureJoined() {
    this._ensureOpen();
    if (!this._state.joined) throw new InvalidStateError('client has not joined the game yet');
  }

  _snapshotState() {
    // state 只含普通 JSON 值；测试/事件中的状态使用副本，避免后续变化影响已触发事件。
    return JSON.parse(JSON.stringify(this._state));
  }

  _emitEvent(event, payload) {
    const hist = this._history.get(event) ?? [];
    hist.push(payload);
    if (hist.length > MAX_HISTORY) hist.shift();
    this._history.set(event, hist);
    if (event === 'state') return; // 状态事件高频，不通过 EventEmitter 泛洪；只存历史供 wait 使用
    this.emit(event, payload);
  }

  _updateState() {
    const snap = this._snapshotState();
    const hist = this._history.get('state') ?? [];
    hist.push(snap);
    if (hist.length > 100) hist.shift();
    this._history.set('state', hist);
  }

  _recordPacket(rec) {
    this._packets.push(rec);
    if (this._packets.length > 1200) this._packets.shift();
    this._emitEvent('packet', rec);
  }

  _packetHistory({ limit = 100, direction, name } = {}) {
    return this._packets
      .filter((p) => (!direction || p.direction === direction) && (!name || p.name === name))
      .slice(-Math.max(1, limit));
  }

  _write(packet, data = {}) {
    this._ensureOpen();
    try {
      this._client.write(packet, data);
    } catch (e) {
      throw new TestClientError(`failed to write packet ${packet}: ${e?.message ?? e}`, {
        code: 'packet-write-failed', cause: e, details: { packet },
      });
    }
    this._recordPacket({ direction: 'out', name: packet, data, time: Date.now() });
  }

  _rawSend(packet, data = {}) {
    this._ensureOpen();
    this._write(packet, data);
  }

  _endTick() {
    if (this.profile.rawCapabilities?.hasTickEnd) {
      this._write(this.protocol.packets.tickEnd, {});
    }
  }

  async _open(timeout) {
    const lib = clientLibraryFor(this.clientVersion);
    if (!lib) throw new TestClientError(`协议库不可用：${this.clientVersion}`, { code: 'protocol-unavailable' });
    this._lib = lib;
    const auth = typeof this._options.auth === 'string' ? this._options.auth : (this._options.auth?.type ?? 'offline');
    const authOptions = typeof this._options.auth === 'object' && this._options.auth ? this._options.auth.options : {};
    const clientOptions = {
      host: this.host,
      port: this.port,
      username: this.username,
      auth,
      version: this.clientVersion,
      disableChatSigning: true,
      ...(this._options.clientOptions ?? {}),
      ...(authOptions ?? {}),
    };
    this._connectDeferred = deferred();
    this._joinDeferred = deferred();
    this._positionDeferred = deferred();
    this._loadedDeferred = deferred();
    this._loadedScheduled = false;
    this._initialPositionSeen = false;
    if (!this.profile.rawCapabilities?.hasPlayerLoaded) this._loadedDeferred.resolve();

    let client;
    try {
      client = lib.mc.createClient(clientOptions);
    } catch (e) {
      throw new TestClientError(`创建客户端失败：${e?.message ?? e}`, { code: 'client-create-failed', cause: e });
    }
    this._client = client;

    // NeoForge configuration 阶段会发 ping，客户端必须回 pong。
    for (const ev of ['ping', 'config_ping']) {
      client.on(ev, (payload) => {
        try { client.write('pong', payload ?? {}); } catch { /* ignore */ }
      });
    }

    client.on('packet', (data, meta) => {
      if (!meta || !meta.name) return;
      const rec = { direction: 'in', name: meta.name, state: meta.state, data, time: Date.now() };
      this._recordPacket(rec);
      this._handleInbound(rec);
    });
    client.on('playerJoin', () => {
      this._state.joined = true;
      this._state.connected = true;
      this._updateState();
      this._joinDeferred.resolve();
    });
    client.on('login', () => this._schedulePlayerLoaded());
    client.on('error', (err) => {
      this._state.lastError = String(err?.message ?? err);
      this.emit('error', err);
    });
    client.on('end', () => {
      const info = this._state.disconnect ?? { reason: 'connection ended' };
      this._markClosed(new ConnectionClosedError('connection ended'), info);
    });

    try {
      await withTimeout(
        Promise.all([this._joinDeferred.promise, this._positionDeferred.promise, this._loadedDeferred.promise]),
        timeout,
        `连接 ${this.host}:${this.port} 超时（${timeout}ms）`,
      );
      this._ready = true;
      this._state.connected = true;
      this._updateState();
    } catch (e) {
      try { client.end('connect failed'); } catch { /* ignore */ }
      this._markClosed(e instanceof Error ? e : new ConnectionClosedError(String(e)));
      throw e;
    }
  }

  _schedulePlayerLoaded() {
    if (!this.profile.rawCapabilities?.hasPlayerLoaded || this._loadedScheduled) return;
    this._loadedScheduled = true;
    // 与现有 e2e 客户端一致：进入 play 后稍等再发送 player_loaded，确保服务端已接纳玩家。
    setTimeout(() => {
      try {
        this._client.write('player_loaded', {});
        this._state.playerLoaded = true;
        this._updateState();
        this._loadedDeferred.resolve();
      } catch (e) {
        this._state.lastError = String(e?.message ?? e);
        this._loadedDeferred.reject(new TestClientError(`player_loaded 发送失败：${e?.message ?? e}`, { code: 'player-loaded-failed' }));
      }
    }, 300).unref?.();
  }

  _handleInbound(rec) {
    const { name, data } = rec;
    if (rec.state === 'play' || name === 'login') {
      switch (name) {
        case 'login':
          if (rec.state !== 'play') break;
          this._handlePlayLogin(data);
          break;
        case 'position':
          this._handlePosition(data);
          break;
        case 'system_chat':
          this._onMessage('system', data);
          break;
        case 'player_chat':
          this._onMessage('player', data);
          break;
        case 'chat':
          this._onMessage('chat', data);
          break;
        case 'systemChat':
          this._onMessage('system', { content: { text: data?.formattedMessage ?? '' } });
          break;
        case 'playerChat':
          this._onMessage('player', { plainMessage: data?.formattedMessage ?? '' });
          break;
        case 'set_title_text':
          this._emitEvent('title', { text: extractText(data?.text), raw: data });
          break;
        case 'set_title_subtitle':
          this._emitEvent('subtitle', { text: extractText(data?.text), raw: data });
          break;
        case 'action_bar':
        case 'set_action_bar_text':
          this._emitEvent('actionBar', { text: extractText(data?.text), raw: data });
          break;
        case 'boss_bar':
          this._emitEvent('bossBar', data);
          break;
        case 'update_health':
          if (data) {
            this._state.health = Number(data.health ?? this._state.health);
            this._state.food = Number(data.food ?? this._state.food);
            this._state.foodSaturation = Number(data.foodSaturation ?? this._state.foodSaturation);
            this._updateState();
            this._emitEvent('health', { health: this._state.health, food: this._state.food, foodSaturation: this._state.foodSaturation, raw: data });
          }
          break;
        case 'set_experience':
          if (data) {
            this._state.experience = {
              progress: Number(data.experienceBar ?? data.progress ?? this._state.experience.progress),
              level: Number(data.level ?? this._state.experience.level),
              total: Number(data.totalExperience ?? this._state.experience.total),
            };
            this._updateState();
          }
          break;
        case 'window_items':
          if (data) {
            this._state.window = { windowId: data.windowId, stateId: data.stateId };
            this._state.windowState = { ...(this._state.windowState ?? {}), [data.windowId]: data.stateId };
            this._updateState();
            this._emitEvent('inventory', { windowId: data.windowId, stateId: data.stateId, items: data.items, raw: data });
          }
          break;
        case 'open_window':
          if (data) {
            this._state.window = {
              windowId: data.windowId,
              stateId: this._state.window?.windowId === data.windowId ? this._state.window.stateId : 0,
              inventoryType: data.inventoryType,
              title: extractText(data.windowTitle),
            };
            this._updateState();
            this._emitEvent('window', { ...this._state.window, raw: data });
          }
          break;
        case 'set_slot':
          if (data) {
            this._state.windowState = { ...(this._state.windowState ?? {}), [data.windowId]: data.stateId };
            this._updateState();
            this._emitEvent('inventory', { windowId: data.windowId, stateId: data.stateId, slot: data.slot, item: data.item, raw: data });
          }
          break;
        case 'close_window':
          if (data) {
            this._state.window = { windowId: 0, stateId: this._state.windowState?.[0] ?? 0, inventoryType: null, title: null };
            this._updateState();
            this._emitEvent('window', { closed: data.windowId, raw: data });
          }
          break;
        case 'game_state_change':
          if (data && (data.reason === 3 || data.reason === 'change_game_mode') && typeof data.gameMode === 'number') {
            this._state.gameMode = data.gameMode;
            this._updateState();
          }
          break;
        case 'kick_disconnect':
        case 'disconnect':
          this._onDisconnect(name === 'kick_disconnect' ? 'kick' : 'disconnect', data);
          break;
        default:
          break;
      }
    }
  }

  _handlePlayLogin(data) {
    if (data && typeof data === 'object') {
      if (data.entityId !== undefined) this._state.entityId = data.entityId;
      if (typeof data.gameMode === 'number') this._state.gameMode = data.gameMode;
    }
    this._schedulePlayerLoaded();
    this._updateState();
  }

  _handlePosition(data) {
    if (!data || typeof data.x !== 'number') return;
    const prev = this._state.position ?? { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    const f = data.flags;
    const rel = (name, bit) => {
      if (f && typeof f === 'object') return !!f[name];
      if (typeof f === 'number') return (f & (1 << bit)) !== 0;
      return false;
    };
    const resolved = {
      x: rel('x', 0) ? prev.x + data.x : data.x,
      y: rel('y', 1) ? prev.y + data.y : data.y,
      z: rel('z', 2) ? prev.z + data.z : data.z,
      yaw: rel('yaw', 3) ? prev.yaw + data.yaw : data.yaw,
      pitch: rel('pitch', 4) ? prev.pitch + data.pitch : data.pitch,
    };
    this._state.position = resolved;
    this._updateState();
    if (data.teleportId !== undefined) {
      const PL = payloadsFor(this.clientVersion);
      this._write(this.protocol.packets.teleportConfirm, PL.teleportConfirm({ teleportId: data.teleportId, ...resolved }));
      this._endTick();
    }
    if (!this._initialPositionSeen) {
      this._initialPositionSeen = true;
      this._positionDeferred.resolve();
    }
  }

  _onMessage(type, data) {
    const payload = { type, text: messageText(data), raw: data, time: Date.now() };
    this._emitEvent('message', payload);
  }

  _onDisconnect(kind, data) {
    const reason = data?.reason ?? data ?? null;
    this._state.connected = false;
    this._state.disconnect = { kind, reason };
    this._updateState();
    this._emitEvent(kind === 'kick' ? 'kick' : 'disconnect', { kind, reason, raw: data });
  }

  _markClosed(error, info) {
    if (this._closed) return;
    this._closed = true;
    this._closedError = error ?? new ConnectionClosedError();
    this._state.connected = false;
    this._updateState();
    // 先让显式等待 'end' 的调用收到事件，再唤醒/拒绝内部等待者。
    const endInfo = info ?? { reason: 'connection ended' };
    const hist = this._history.get('end') ?? [];
    hist.push(endInfo);
    this._history.set('end', hist);
    this.emit('end', endInfo);
    this.emit('_closed', this._closedError);
  }

  history(event, limit = 100) {
    return (this._history.get(event) ?? []).slice(-Math.max(1, limit));
  }

  waitFor(event, predicate = () => true, options = {}) {
    const { timeout = 5000, signal } = options;
    const history = this._history.get(event) ?? [];
    for (const item of history) {
      try { if (predicate(item)) return Promise.resolve(item); } catch { /* ignore predicate errors */ }
    }
    return new Promise((resolve, reject) => {
      let done = false;
      let timer;
      const cleanup = () => {
        this.off(event, onEvent);
        this.off('_closed', onClosed);
        if (timer) clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      };
      const onEvent = (v) => {
        if (done) return;
        let matched = false;
        try { matched = predicate(v); } catch { matched = false; }
        if (!matched) return;
        done = true;
        cleanup();
        resolve(v);
      };
      const onClosed = (err) => {
        if (done) return;
        done = true;
        cleanup();
        reject(err);
      };
      const onAbort = () => {
        if (done) return;
        done = true;
        cleanup();
        reject(new TestClientError('waitFor aborted', { code: 'aborted' }));
      };
      this.on(event, onEvent);
      this.once('_closed', onClosed);
      if (signal) {
        if (signal.aborted) { onAbort(); return; }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      if (timeout > 0) {
        timer = setTimeout(() => {
          if (done) return;
          done = true;
          cleanup();
          reject(new TimeoutError(`timed out waiting for "${event}"`));
        }, timeout);
        timer.unref?.();
      }
      if (this._closed) onClosed(this._closedError);
    });
  }

  waitForMessage(predicate = () => true, options = {}) {
    return this.messages.waitFor(predicate, options);
  }

  /** 发送聊天消息。 */
  chat(text) {
    this._require('chat');
    this._ensureJoined();
    this._write(this.protocol.packets.chatMessage, payloadsFor(this.clientVersion).chatMessage(text));
  }

  /** 发送命令（允许带或不带前导 `/`）。 */
  command(text) {
    this._require('command');
    this._ensureJoined();
    this._write(this.protocol.packets.chatCommand, payloadsFor(this.clientVersion).command(text));
  }

  /** 请求 Tab 补全并返回服务端 matches（等待对应 transactionId，默认 5s）。 */
  async tabComplete(text, { timeout = 5000 } = {}) {
    this._require('tabComplete');
    this._ensureJoined();
    const transactionId = ++this._state.tabTransactionId;
    const waiter = this.waitFor('packet', (rec) => rec.direction === 'in' && rec.name === 'tab_complete'
      && (rec.data?.transactionId === undefined || rec.data.transactionId === transactionId), { timeout });
    this._write(this.protocol.packets.tabComplete, payloadsFor(this.clientVersion).tabComplete(transactionId, text));
    const rec = await waiter;
    const rawMatches = Array.isArray(rec.data?.matches) ? rec.data.matches : [];
    return rawMatches.map((m) => (typeof m === 'string' ? m : (m?.match ?? m?.text ?? m)));
  }

  _moveTo(x, y, z, { onGround = true } = {}) {
    this._require('move');
    this._ensureJoined();
    this._write(this.protocol.packets.position, payloadsFor(this.clientVersion).position(x, y, z, onGround));
    this._endTick();
    const prev = this._state.position ?? { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    this._state.position = { ...prev, x, y, z };
    this._updateState();
  }

  moveTo(x, y, z, options) {
    const nums = [x, y, z].map(Number);
    if (nums.some((n) => !Number.isFinite(n))) throw new TestClientError('moveTo requires finite x, y, z', { code: 'invalid-argument' });
    this._moveTo(nums[0], nums[1], nums[2], options);
  }

  moveBy(dx, dy, dz, options) {
    const p = this._state.position;
    if (!p) throw new InvalidStateError('current position is unknown (no position packet received yet)');
    const nums = [dx, dy, dz].map(Number);
    if (nums.some((n) => !Number.isFinite(n))) throw new TestClientError('moveBy requires finite dx, dy, dz', { code: 'invalid-argument' });
    this._moveTo(p.x + nums[0], p.y + nums[1], p.z + nums[2], options);
  }

  look(yaw, pitch, { onGround = true } = {}) {
    this._require('look');
    this._ensureJoined();
    const y = Number(yaw);
    const p = Number(pitch);
    if (!Number.isFinite(y) || !Number.isFinite(p)) throw new TestClientError('look requires finite yaw and pitch', { code: 'invalid-argument' });
    this._write(this.protocol.packets.look, payloadsFor(this.clientVersion).look(y, p, onGround));
    this._endTick();
    const prev = this._state.position ?? { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    this._state.position = { ...prev, yaw: y, pitch: p };
    this._updateState();
  }

  sneak(on) {
    this._require('sneak');
    this._ensureJoined();
    const raw = this.profile.rawCapabilities;
    // 1.21.2+ 服务端从 player_input 推导潜行；旧版本用 entity_action 的 press/release shift。
    // entity_action 在 26.x 的 actionId 已改为枚举且不再包含潜行，不能对现代版本发送数字 action。
    if (raw.hasPlayerInput) {
      this._write(this.protocol.packets.playerInput, payloadsFor(this.clientVersion).playerInput(!!on));
      this._endTick();
    } else {
      this._write(this.protocol.packets.entityAction, payloadsFor(this.clientVersion).entityAction(this._state.entityId ?? 0, on ? 0 : 1));
    }
    this._state.sneaking = !!on;
    this._updateState();
  }

  respawn() {
    this._require('respawn');
    this._ensureJoined();
    this._write(this.protocol.packets.clientCommand, { actionId: 0 });
  }

  dig({ x, y, z, face = 1, instant = true } = {}) {
    this._require('dig');
    this._ensureJoined();
    const p = this._state.position;
    if (p == null && [x, y, z].some((v) => !Number.isFinite(Number(v)))) {
      throw new InvalidStateError('dig requires coordinates when current position is unknown');
    }
    const loc = {
      x: Number.isFinite(Number(x)) ? Number(x) : Math.floor(p.x),
      y: Number.isFinite(Number(y)) ? Number(y) : Math.floor(p.y) - 1,
      z: Number.isFinite(Number(z)) ? Number(z) : Math.floor(p.z),
    };
    const PL = payloadsFor(this.clientVersion);
    const next = () => ++this._state.actionSequence;
    if (instant) {
      this._write(this.protocol.packets.blockDig, PL.blockDig(0, loc, face, next()));
      this._write(this.protocol.packets.blockDig, PL.blockDig(2, loc, face, next()));
    } else {
      this._write(this.protocol.packets.blockDig, PL.blockDig(0, loc, face, next()));
    }
    return loc;
  }

  useItem(hand = 0) {
    this._require('useItem');
    this._ensureJoined();
    this._write(this.protocol.packets.useItem, payloadsFor(this.clientVersion).useItem(hand, ++this._state.actionSequence));
  }

  click(slot = 0, { mode = 0, button = 0, windowId } = {}) {
    this._require('click');
    this._ensureJoined();
    const w = this._state.window ?? { windowId: 0, stateId: 0 };
    const win = windowId ?? w.windowId ?? 0;
    const stateId = this._state.windowState?.[win] ?? w.stateId ?? 0;
    this._write(this.protocol.packets.windowClick, payloadsFor(this.clientVersion).windowClick(win, stateId, slot, mode, button));
  }

  dropHeld(hotbarSlot = 0) {
    this._require('drop');
    this._ensureJoined();
    const stateId = this._state.windowState?.[0] ?? 0;
    this._write(this.protocol.packets.windowClick, payloadsFor(this.clientVersion).windowClick(0, stateId, 36 + hotbarSlot, 4, 1));
  }

  closeWindow(windowId) {
    this._require('closeWindow');
    this._ensureJoined();
    const id = windowId ?? this._state.window?.windowId ?? 0;
    this._write(this.protocol.packets.closeWindow, { windowId: id });
    if (id === (this._state.window?.windowId ?? 0)) {
      this._state.window = { windowId: 0, stateId: this._state.windowState?.[0] ?? 0, inventoryType: null, title: null };
      this._updateState();
    }
  }

  heldItem(slot = 0) {
    this._require('heldItem');
    this._ensureJoined();
    this._write(this.protocol.packets.heldItem, { slotId: slot });
    this._state.selectedSlot = slot;
    this._updateState();
  }

  async close(reason = 'bye') {
    if (this._closed) return;
    try { this._client?.end(reason); } catch { /* ignore */ }
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 1000);
      this.once('end', () => { clearTimeout(timer); resolve(); });
      if (this._closed) { clearTimeout(timer); resolve(); }
    });
    this._markClosed();
  }

  describe() {
    return {
      id: this.id,
      username: this.username,
      host: this.host,
      port: this.port,
      version: this.version,
      clientVersion: this.clientVersion,
      protocol: this.protocolVersion,
      connected: this._state.connected,
      joined: this._state.joined,
      capabilities: this.capabilities,
      state: this._snapshotState(),
    };
  }
}

/** 便捷函数：`connect({ ... })`。 */
export function connect(input, extra) {
  return VirtualClient.connect(input, extra);
}


