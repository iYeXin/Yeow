// 版本无关的虚拟客户端：真实协议连接 + 高层玩家行为 + 状态/事件观察 + 底层逃生舱。
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import {
  clientLibraryFor, packetFields, supportsPacket, itemIdFor, itemNameFor,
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

function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function uuidKey(value) {
  return value == null ? '' : String(value);
}

function teamModeOf(mode) {
  if (typeof mode === 'number') return ['add', 'remove', 'change', 'join', 'leave'][mode] ?? String(mode);
  return String(mode ?? '').toLowerCase();
}

function normalizeRecipe(recipe, clientVersion) {
  if (!recipe || typeof recipe !== 'object') return null;
  const name = String(recipe.name ?? recipe.recipeId ?? recipe.id ?? '');
  if (!name) return null;
  const type = recipe.type ?? null;
  const items = [];
  if (Array.isArray(recipe.items)) {
    for (const item of recipe.items) {
      if (typeof item === 'number' && Number.isFinite(item)) items.push(item);
    }
  } else if (recipe.data && recipe.data.result && typeof recipe.data.result === 'object') {
    const result = recipe.data.result;
    if (typeof result.itemId === 'number') items.push(result.itemId);
  }
  return {
    name,
    type,
    items,
    itemNames: items.map((id) => itemNameFor(clientVersion, id)).filter(Boolean),
  };
}

function normalizeAdvancement(key, value) {
  const out = { id: String(key), parentId: value?.parentId ?? null };
  const display = value?.displayData;
  if (display && typeof display === 'object') {
    out.title = extractText(display.title);
    out.description = extractText(display.description);
    if (display.frameType !== undefined) out.frameType = display.frameType;
    if (display.flags !== undefined) out.flags = display.flags;
    if (display.xCord !== undefined) out.x = display.xCord;
    if (display.yCord !== undefined) out.y = display.yCord;
    if (display.backgroundTexture !== undefined) out.backgroundTexture = display.backgroundTexture;
  }
  const requirements = value?.requirements ?? value?.criteria;
  if (requirements !== undefined) out.requirements = cloneJson(requirements);
  return out;
}

function normalizeAdvancementProgress(value) {
  const out = {};
  if (!Array.isArray(value)) return out;
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const criterion = String(item.criterionIdentifier ?? item.key ?? item.criterion ?? '');
    if (!criterion) continue;
    const progress = item.criterionProgress;
    out[criterion] = progress !== undefined && progress !== null;
  }
  return out;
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
      actionBar: { text: '', time: 0 },
      bossBars: {},
      scoreboard: { objectives: {}, scores: {}, displays: {}, teams: {} },
      recipes: {},
      recipeBook: [],
      recipeBookSettings: null,
      advancements: {},
      advancementProgress: {},
      advancementOrder: [],
      window: { windowId: 0, stateId: 0, inventoryType: null, title: null, items: [], carriedItem: null },
      windows: { 0: { windowId: 0, stateId: 0, inventoryType: null, title: null, items: [], carriedItem: null } },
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
      itemName: (id) => itemNameFor(profile.clientVersion, id),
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
      items: (windowId) => cloneJson(this._inventoryWindow(windowId)?.items ?? []),
      slot: (slot, windowId) => cloneJson(this._inventoryWindow(windowId)?.items?.[slot] ?? null),
      find: (predicate, windowId) => {
        const items = this._inventoryWindow(windowId)?.items ?? [];
        const index = items.findIndex((item) => predicate(item));
        return index >= 0 ? { slot: index, item: cloneJson(items[index]) } : null;
      },
      waitFor: (predicate = () => true, opts = {}) => this.waitFor('inventory', predicate, opts),
      history: () => (this._history.get('inventory') ?? []).slice(),
    };
    this.actionBar = {
      waitFor: (predicate = () => true, opts = {}) => this.waitFor('actionBar', predicate, opts),
      history: () => (this._history.get('actionBar') ?? []).slice(),
    };
    this.bossBars = {
      all: () => cloneJson(this._state.bossBars ?? {}),
      get: (uuid) => cloneJson(this._state.bossBars?.[uuidKey(uuid)] ?? null),
      waitFor: (predicate = () => true, opts = {}) => this.waitFor('bossBar', predicate, opts),
      history: () => (this._history.get('bossBar') ?? []).slice(),
    };
    this.scoreboard = {
      objectives: () => cloneJson(this._state.scoreboard?.objectives ?? {}),
      scores: (objective) => cloneJson(objective === undefined ? (this._state.scoreboard?.scores ?? {}) : (this._state.scoreboard?.scores?.[objective] ?? {})),
      displays: () => cloneJson(this._state.scoreboard?.displays ?? {}),
      teams: () => cloneJson(this._state.scoreboard?.teams ?? {}),
      snapshot: () => cloneJson(this._state.scoreboard ?? {}),
      waitFor: (predicate = () => true, opts = {}) => this.waitFor('scoreboard', predicate, opts),
      history: () => (this._history.get('scoreboard') ?? []).slice(),
    };
    this.recipes = {
      all: () => cloneJson(this._state.recipes ?? {}),
      get: (name) => cloneJson(this._state.recipes?.[name] ?? null),
      book: () => cloneJson(this._state.recipeBook ?? []),
      waitFor: (predicate = () => true, opts = {}) => this.waitFor('recipe', predicate, opts),
      history: () => (this._history.get('recipe') ?? []).slice(),
    };
    this.advancements = {
      all: () => cloneJson(this._state.advancements ?? {}),
      get: (id) => cloneJson(this._state.advancements?.[id] ?? null),
      progress: (id) => cloneJson(id === undefined ? (this._state.advancementProgress ?? {}) : (this._state.advancementProgress?.[id] ?? null)),
      waitFor: (predicate = () => true, opts = {}) => this.waitFor('advancement', predicate, opts),
      history: () => (this._history.get('advancement') ?? []).slice(),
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

  _inventoryWindow(windowId) {
    const id = windowId ?? this._state.window?.windowId ?? 0;
    return this._state.windows?.[id] ?? (id === 0 ? this._state.window : null);
  }

  _setCurrentWindow(windowId) {
    const fallback = { windowId: 0, stateId: this._state.windowState?.[0] ?? 0, inventoryType: null, title: null, items: [], carriedItem: null };
    this._state.window = cloneJson(this._state.windows?.[windowId] ?? fallback);
  }

  _ensureWindow(windowId, patch = {}) {
    const id = windowId ?? 0;
    const current = this._state.windows?.[id] ?? { windowId: id, stateId: 0, inventoryType: null, title: null, items: [], carriedItem: null };
    const next = { ...current, ...patch, windowId: id };
    this._state.windows = { ...(this._state.windows ?? {}), [id]: next };
    if (this._state.window?.windowId === id) this._state.window = cloneJson(next);
    return next;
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
        case 'set_action_bar_text': {
          const text = extractText(data?.text);
          const time = Date.now();
          this._state.actionBar = { text, time };
          this._updateState();
          this._emitEvent('actionBar', { text, time, raw: data });
          break;
        }
        case 'boss_bar':
          this._handleBossBar(data);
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
            const win = this._ensureWindow(data.windowId, {
              stateId: data.stateId,
              items: Array.isArray(data.items) ? cloneJson(data.items) : [],
              carriedItem: cloneJson(data.carriedItem ?? null),
            });
            this._state.windowState = { ...(this._state.windowState ?? {}), [data.windowId]: data.stateId };
            this._updateState();
            this._emitEvent('inventory', {
              windowId: data.windowId, stateId: data.stateId, items: cloneJson(win.items),
              carriedItem: cloneJson(win.carriedItem), window: cloneJson(win), raw: data,
            });
          }
          break;
        case 'open_window':
          if (data) {
            const win = this._ensureWindow(data.windowId, {
              stateId: 0,
              inventoryType: data.inventoryType,
              title: extractText(data.windowTitle),
              items: [],
              carriedItem: null,
            });
            this._state.window = cloneJson(win);
            this._updateState();
            this._emitEvent('window', { ...cloneJson(win), raw: data });
          }
          break;
        case 'set_slot':
          if (data) {
            const win = this._inventoryWindow(data.windowId) ?? this._ensureWindow(data.windowId);
            if (Array.isArray(win.items)) win.items[data.slot] = cloneJson(data.item);
            this._state.windowState = { ...(this._state.windowState ?? {}), [data.windowId]: data.stateId };
            this._ensureWindow(data.windowId, { stateId: data.stateId, items: win.items });
            this._updateState();
            this._emitEvent('inventory', {
              windowId: data.windowId, stateId: data.stateId, slot: data.slot, item: cloneJson(data.item),
              window: cloneJson(win), raw: data,
            });
          }
          break;
        case 'close_window':
          if (data) {
            if (data.windowId !== 0) {
              const windows = { ...(this._state.windows ?? {}) };
              delete windows[data.windowId];
              this._state.windows = windows;
            }
            this._setCurrentWindow(0);
            this._updateState();
            this._emitEvent('window', { closed: data.windowId, raw: data });
          }
          break;
        case 'scoreboard_objective':
          this._handleScoreboardObjective(data);
          break;
        case 'scoreboard_score':
          this._handleScoreboardScore(data);
          break;
        case 'reset_score':
          this._handleResetScore(data);
          break;
        case 'scoreboard_display_objective':
          this._handleScoreboardDisplay(data);
          break;
        case 'teams':
          this._handleScoreboardTeam(data);
          break;
        case 'declare_recipes':
          this._handleDeclareRecipes(data);
          break;
        case 'unlock_recipes':
          this._handleUnlockRecipes(data);
          break;
        case 'recipe_book_add':
          this._handleRecipeBookAdd(data);
          break;
        case 'recipe_book_remove':
          this._handleRecipeBookRemove(data);
          break;
        case 'recipe_book_settings':
          this._state.recipeBookSettings = cloneJson(data);
          this._updateState();
          this._emitEvent('recipeBook', { kind: 'settings', settings: cloneJson(data), raw: data });
          break;
        case 'advancements':
          this._handleAdvancements(data);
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

  _handleBossBar(data) {
    if (!data) return;
    const uuid = uuidKey(data.entityUUID ?? data.uuid);
    const action = Number(data.action ?? 0);
    const bars = { ...(this._state.bossBars ?? {}) };
    if (action === 1) {
      delete bars[uuid];
      this._state.bossBars = bars;
      this._updateState();
      this._emitEvent('bossBar', { uuid, action, removed: true, raw: data });
      return;
    }
    const prev = bars[uuid] ?? { uuid, title: '', health: 0, color: null, dividers: null, flags: null };
    const bar = { ...prev };
    if (data.title !== undefined) bar.title = extractText(data.title);
    if (data.health !== undefined) bar.health = Number(data.health);
    if (data.color !== undefined) bar.color = data.color;
    if (data.dividers !== undefined) bar.dividers = data.dividers;
    if (data.flags !== undefined) bar.flags = data.flags;
    bars[uuid] = bar;
    this._state.bossBars = bars;
    this._updateState();
    this._emitEvent('bossBar', { ...cloneJson(bar), action, raw: data });
  }

  _handleScoreboardObjective(data) {
    if (!data) return;
    const action = Number(data.action ?? 0);
    const name = String(data.name ?? '');
    if (!name) return;
    const sb = { ...(this._state.scoreboard ?? { objectives: {}, scores: {}, displays: {}, teams: {} }) };
    sb.objectives = { ...(sb.objectives ?? {}) };
    sb.scores = { ...(sb.scores ?? {}) };
    if (action === 1) {
      delete sb.objectives[name];
      delete sb.scores[name];
    } else {
      const prev = sb.objectives[name] ?? { name };
      const next = { ...prev, name };
      if (data.displayText !== undefined) next.displayText = extractText(data.displayText);
      if (data.type !== undefined) next.type = data.type;
      if (data.number_format !== undefined) next.numberFormat = data.number_format;
      if (data.styling !== undefined) next.styling = cloneJson(data.styling);
      sb.objectives[name] = next;
    }
    this._state.scoreboard = sb;
    this._updateState();
    this._emitEvent('scoreboard', {
      kind: 'objective', action, name, objective: cloneJson(sb.objectives[name] ?? null), raw: data,
    });
  }

  _handleScoreboardScore(data) {
    if (!data) return;
    const action = data.action !== undefined ? Number(data.action) : 1;
    const objective = String(data.scoreName ?? '');
    const entity = String(data.itemName ?? '');
    if (!objective || !entity) return;
    const sb = { ...(this._state.scoreboard ?? { objectives: {}, scores: {}, displays: {}, teams: {} }) };
    sb.scores = { ...(sb.scores ?? {}) };
    const scores = { ...(sb.scores[objective] ?? {}) };
    if (action === 0) delete scores[entity];
    else scores[entity] = Number(data.value ?? 0);
    if (Object.keys(scores).length) sb.scores[objective] = scores;
    else delete sb.scores[objective];
    this._state.scoreboard = sb;
    this._updateState();
    this._emitEvent('scoreboard', {
      kind: 'score', action, objective, entity, value: action === 0 ? null : Number(data.value ?? 0), raw: data,
    });
  }

  _handleResetScore(data) {
    if (!data) return;
    const entity = String(data.entity_name ?? data.entityName ?? data.itemName ?? '');
    const objectiveName = data.objective_name ?? data.objectiveName ?? null;
    const sb = { ...(this._state.scoreboard ?? { objectives: {}, scores: {}, displays: {}, teams: {} }) };
    sb.scores = { ...(sb.scores ?? {}) };
    if (objectiveName === null || objectiveName === undefined || objectiveName === '') {
      for (const [objective, scores] of Object.entries(sb.scores)) {
        const next = { ...scores };
        delete next[entity];
        if (Object.keys(next).length) sb.scores[objective] = next;
        else delete sb.scores[objective];
      }
    } else {
      const objective = String(objectiveName);
      const next = { ...(sb.scores[objective] ?? {}) };
      delete next[entity];
      if (Object.keys(next).length) sb.scores[objective] = next;
      else delete sb.scores[objective];
    }
    this._state.scoreboard = sb;
    this._updateState();
    this._emitEvent('scoreboard', { kind: 'reset-score', entity, objective: objectiveName ?? null, raw: data });
  }

  _handleScoreboardDisplay(data) {
    if (!data) return;
    const position = data.position;
    const name = String(data.name ?? '');
    const sb = { ...(this._state.scoreboard ?? { objectives: {}, scores: {}, displays: {}, teams: {} }) };
    sb.displays = { ...(sb.displays ?? {}) };
    if (!name) delete sb.displays[position];
    else sb.displays[position] = name;
    this._state.scoreboard = sb;
    this._updateState();
    this._emitEvent('scoreboard', {
      kind: 'display', position, objective: name || null, raw: data,
    });
  }

  _handleScoreboardTeam(data) {
    if (!data) return;
    const team = String(data.team ?? '');
    if (!team) return;
    const mode = teamModeOf(data.mode);
    const sb = { ...(this._state.scoreboard ?? { objectives: {}, scores: {}, displays: {}, teams: {} }) };
    sb.teams = { ...(sb.teams ?? {}) };
    const patch = {};
    if (data.name !== undefined) patch.name = extractText(data.name);
    if (data.prefix !== undefined) patch.prefix = extractText(data.prefix);
    if (data.suffix !== undefined) patch.suffix = extractText(data.suffix);
    if (data.friendlyFire !== undefined) patch.friendlyFire = data.friendlyFire;
    if (data.flags !== undefined) patch.flags = cloneJson(data.flags);
    if (data.nameTagVisibility !== undefined) patch.nameTagVisibility = data.nameTagVisibility;
    if (data.collisionRule !== undefined) patch.collisionRule = data.collisionRule;
    if (data.formatting !== undefined) patch.formatting = data.formatting;
    if (data.players !== undefined) patch.players = Array.isArray(data.players) ? data.players.slice() : [];
    if (mode === 'add') {
      sb.teams[team] = { team, ...patch, players: patch.players ?? [] };
    } else if (mode === 'remove') {
      delete sb.teams[team];
    } else if (mode === 'join' || mode === 'leave') {
      const current = sb.teams[team] ?? { team, players: [] };
      const members = new Set(current.players ?? []);
      for (const player of patch.players ?? []) {
        if (mode === 'join') members.add(player);
        else members.delete(player);
      }
      sb.teams[team] = { ...current, ...patch, players: [...members] };
    } else {
      sb.teams[team] = { ...(sb.teams[team] ?? { team, players: [] }), ...patch };
    }
    this._state.scoreboard = sb;
    this._updateState();
    this._emitEvent('scoreboard', {
      kind: 'team', mode, team, teamState: cloneJson(sb.teams[team] ?? null), raw: data,
    });
  }

  _handleDeclareRecipes(data) {
    if (!data) return;
    const recipes = { ...(this._state.recipes ?? {}) };
    const changed = [];
    for (const raw of Array.isArray(data.recipes) ? data.recipes : []) {
      const normalized = normalizeRecipe(raw, this.clientVersion);
      if (!normalized) continue;
      recipes[normalized.name] = normalized;
      changed.push(normalized);
    }
    this._state.recipes = recipes;
    this._updateState();
    this._emitEvent('recipe', { kind: 'declare', recipes: cloneJson(changed), raw: data });
  }

  _handleUnlockRecipes(data) {
    if (!data) return;
    const action = Number(data.action ?? 0);
    const ids = [
      ...(Array.isArray(data.recipes1) ? data.recipes1 : []),
      ...(Array.isArray(data.recipes2) ? data.recipes2 : []),
    ];
    let book = [...(this._state.recipeBook ?? [])];
    if (action === 0) {
      book = [...new Set(ids)];
    } else if (action === 1) {
      const set = new Set(book);
      for (const id of ids) set.add(id);
      book = [...set];
    } else if (action === 2) {
      const remove = new Set(ids);
      book = book.filter((id) => !remove.has(id));
    }
    this._state.recipeBook = book;
    this._updateState();
    this._emitEvent('recipeBook', {
      kind: action === 0 ? 'init' : action === 1 ? 'add' : 'remove', recipes: cloneJson(ids), raw: data,
    });
  }

  _handleRecipeBookAdd(data) {
    if (!data) return;
    const entries = Array.isArray(data.entries) ? data.entries : [];
    const ids = entries
      .map((entry) => entry?.recipe?.displayId ?? entry?.displayId ?? entry?.recipe?.name ?? entry?.name)
      .filter((id) => id !== undefined && id !== null);
    let book = data.replace ? [] : [...(this._state.recipeBook ?? [])];
    const set = new Set(book);
    for (const id of ids) set.add(id);
    book = [...set];
    this._state.recipeBook = book;
    this._updateState();
    this._emitEvent('recipeBook', {
      kind: 'add', replace: !!data.replace, recipes: cloneJson(ids), raw: data,
    });
  }

  _handleRecipeBookRemove(data) {
    if (!data) return;
    const ids = Array.isArray(data.recipeIds) ? data.recipeIds : [];
    const remove = new Set(ids);
    this._state.recipeBook = (this._state.recipeBook ?? []).filter((id) => !remove.has(id));
    this._updateState();
    this._emitEvent('recipeBook', { kind: 'remove', recipes: cloneJson(ids), raw: data });
  }

  _handleAdvancements(data) {
    if (!data) return;
    const reset = !!data.reset;
    const definitions = reset ? {} : { ...(this._state.advancements ?? {}) };
    const progress = reset ? {} : { ...(this._state.advancementProgress ?? {}) };
    let order = reset ? [] : [...(this._state.advancementOrder ?? [])];
    for (const entry of Array.isArray(data.advancementMapping) ? data.advancementMapping : []) {
      if (!entry || entry.key === undefined) continue;
      definitions[String(entry.key)] = normalizeAdvancement(entry.key, entry.value);
    }
    if (Array.isArray(data.identifiers)) order = data.identifiers.map(String);
    for (const entry of Array.isArray(data.progressMapping) ? data.progressMapping : []) {
      if (!entry || entry.key === undefined) continue;
      progress[String(entry.key)] = normalizeAdvancementProgress(entry.value);
    }
    this._state.advancements = definitions;
    this._state.advancementProgress = progress;
    this._state.advancementOrder = order;
    this._updateState();
    this._emitEvent('advancement', {
      kind: 'sync', reset, keys: order, advancements: cloneJson(definitions), progress: cloneJson(progress), raw: data,
    });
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

  waitForActionBar(predicate = () => true, options = {}) {
    return this.waitFor('actionBar', predicate, options);
  }

  waitForBossBar(predicate = () => true, options = {}) {
    return this.waitFor('bossBar', predicate, options);
  }

  waitForScoreboard(predicate = () => true, options = {}) {
    return this.waitFor('scoreboard', predicate, options);
  }

  waitForInventory(predicate = () => true, options = {}) {
    return this.waitFor('inventory', predicate, options);
  }

  waitForRecipe(predicate = () => true, options = {}) {
    return this.waitFor('recipe', predicate, options);
  }

  waitForAdvancement(predicate = () => true, options = {}) {
    return this.waitFor('advancement', predicate, options);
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
    // 1.21.8+ 的潜行事件由 player_input 触发；旧版本（entity_action.actionId 为数字）走 press/release shift。
    const via = raw.sneakVia ?? (raw.hasPlayerInput ? 'player_input' : 'entity_action');
    if (via === 'player_input') {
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


