export interface WorkerOptions {
  /** Worker 名（必填；不允许 'main'；同一主插件内不重复，全局可重复）。 */
  name: string;
  /** 资源路径（通过 `getAssetsPath` 获取）；与 `code` 互斥（不可同时传递）。 */
  entry?: string;
  /** 代码字符串；与 `entry` 互斥。 */
  code?: string;
  /**
   * 权限覆盖（可选）。默认继承主插件全部权限。
   * - `allow`：白名单——只有命中的节点允许（未声明时继承主插件权限）
   * - `deny`：黑名单——优先级最高（先于 allow 与继承）
   *
   * 节点格式 `channel:op`（如 `fs:server.readFile`、`http:*`、`task:player.*`、`*`）。
   * **不能提权**：主插件未声明的权限，`allow` 无效（仍按默认拒绝）。
   * 例：`deny: ['*']` 只允许标准 ES 代码；`deny: ['fs:*', 'http:*']` 仅禁用这两类。
   */
  permissions?: {
    allow?: string[];
    deny?: string[];
  };
}

let _seq = 0;
/** 本主插件已创建的 worker 名（同主插件内唯一校验；unload 后允许重建）。 */
const _created: Record<string, boolean> = {};
/** 主插件侧：每个 worker 的 onMessage 回调 id。 */
const _msgCbs: Record<string, string> = {};

/**
 * worker 通行的重发（**只发送**）：不读 `$send` 的返回值。
 *
 * 失败可见性：`load` / `unload` / `post` / `destroy` 都走带 `cb` 的异步路径，错误在那里 reject；
 * 剩下的 `create` 与 `postToMain` 是"发出去就算"的通知——前者的问题会在随后的 `load()` 暴露，
 * 后者在目标 Worker 未运行时由运行时记录日志。这正是"插件 API 只依赖发送语义"的代价与边界。
 */
function _sendWorker(payload: Record<string, unknown>): void {
  $send('worker', payload.t as string, payload.p as Record<string, unknown>);
}

/** 内部：异步调用 worker 通道（cb 回调）。 */
function _sendWorkerAsync(t: string, p: Record<string, unknown>): Promise<void> {
  return new Promise((resolve, reject) => {
    const cbId = _registerCallback((result: unknown) => {
      if ((result as any)?.err) reject(new Error((result as any).err));
      else resolve();
    });
    _sendWorker({ t, p: { ...p, cb: cbId } });
  });
}

/**
 * Worker —— 虚拟插件（独立 QuickJS 上下文 + 线程）。
 *
 * - 事件/命令/服务以独立实体注册；调度器任务独立统计
 * - 共享主插件的**数据目录**；权限默认继承主插件，可按需用 `allow`/`deny` 收紧（不可提权）
 * - 不能创建新的 Worker（嵌套被拒绝）
 * - `unload()` 卸载（物理销毁 JS 上下文，句柄保留——可重新 load）；
 *   `destroy()` **彻底销毁**（移除注册，句柄作废，同名可重建）
 * - 主插件卸载时连带卸载；/yeow 管理命令不覆盖 Worker；profiler 会统计（标记 created by 主插件）
 * - Worker 的 JS 错误与主插件同样回传（dev 模式经 source-map 定位）
 */
export class Worker {
  private readonly name: string;
  private readonly entry?: string;
  private readonly code?: string;
  private readonly key: string;
  private readonly permissions?: { allow?: string[]; deny?: string[] };
  private _loaded = false;
  private _destroyed = false;
  private _onMessage: ((msg: any) => void) | null = null;
  /** 内部 workerId（主插件 JS 侧分配；跨主插件可重复）。 */
  readonly id: string;

  constructor(name: string, entry: string | undefined, code: string | undefined, permissions?: { allow?: string[]; deny?: string[] }) {
    this.name = name;
    this.entry = entry;
    this.code = code;
    this.permissions = permissions;
    this.id = 'worker_' + (++_seq);
    this.key = (__plugin?.name || 'unknown') + ':' + name;
    // 主插件侧 onMessage 回调（worker → main 时 Java 投递到这里）
    _msgCbs[this.id] = _registerCallback((msg: unknown) => {
      const cb = this._onMessage;
      if (cb) { try { cb(msg); } catch (e) { console.error('[worker] onMessage error', e); } }
    }, { persistent: true });
  }

  /** 注册接收 Worker 发来的消息。 */
  onMessage(cb: (msg: any) => void): void {
    this._onMessage = cb;
  }

  /** 启动 Worker：执行 init.js → worker-inject.js → Worker 代码 → INIT → LOAD（已加载为 no-op）。 */
  load(): Promise<void> {
    if (this._destroyed) return Promise.reject(new Error('worker has been destroyed'));
    if (this._loaded) return Promise.resolve();
    this._loaded = true;
    return _sendWorkerAsync('load', { name: this.name });
  }

  /** 卸载 Worker（物理销毁 JS 上下文并清理其事件/命令/服务/任务；句柄保留，可重新 load）。 */
  unload(): Promise<void> {
    if (this._destroyed) return Promise.reject(new Error('worker has been destroyed'));
    this._loaded = false;
    return _sendWorkerAsync('unload', { name: this.name });
  }

  /** 向 Worker 发送消息（其 onMessage 回调接收；未 load 时抛错）。 */
  postMessage(msg: Record<string, unknown>): Promise<void> {
    if (this._destroyed) return Promise.reject(new Error('worker has been destroyed'));
    return _sendWorkerAsync('post', { name: this.name, msg });
  }

  /** 重载 Worker 代码（需已 load；旧上下文销毁、新代码重新加载）。 */
  reload(): Promise<void> {
    if (this._destroyed) return Promise.reject(new Error('worker has been destroyed'));
    const p: Record<string, unknown> = { name: this.name };
    if (this.entry) p.entry = this.entry;
    else p.code = this.code;
    return _sendWorkerAsync('reload', p);
  }

  /**
   * **彻底销毁** Worker：卸载并移除注册（清理事件/命令/服务/任务），句柄作废——
   * 之后 load/post/reload 均 reject；同名 Worker 可重新 `createWorker`。
   */
  destroy(): Promise<void> {
    if (this._destroyed) return Promise.resolve();
    return _sendWorkerAsync('destroy', { name: this.name }).then(() => {
      this._destroyed = true;
      this._loaded = false;
      const cb = _msgCbs[this.id];
      if (cb) { _unregisterCallback(cb); delete _msgCbs[this.id]; }
      delete _created[this.key];
    });
  }
}

/**
 * 创建 Worker（虚拟插件）：**仅注册到注册表并返回句柄**——`worker.load()` 才真正启动
 * （执行 init.js → worker-inject.js → Worker 代码 → INIT → LOAD）。
 *
 * `entry`（资源路径，经 getAssetsPath）与 `code` 二选一，同时传递抛错；
 * `name` 必填、非 'main'、同主插件内不重复。
 */
export function createWorker(options: WorkerOptions): Worker {
  const name = options?.name;
  if (!name || typeof name !== 'string' || name.trim() === '') {
    throw new Error('createWorker: name is required');
  }
  if (name === 'main') {
    throw new Error('createWorker: name must not be "main"');
  }
  if (options.entry && options.code) {
    throw new Error('createWorker: entry and code cannot be passed together');
  }
  if (!options.entry && !options.code) {
    throw new Error('createWorker: either entry or code is required');
  }
  const key = (__plugin?.name || 'unknown') + ':' + name;
  if (_created[key]) {
    throw new Error('createWorker: duplicate worker name "' + name + '" in plugin ' + (__plugin?.name || 'unknown'));
  }
  _created[key] = true;
  const w = new Worker(name, options.entry, options.code, options.permissions);
  // 注册到运行时（本 API 同步返回句柄，无法 await）。运行时只经 cb 回投结果
  //（handler 不抛错），因此必须带 cb——否则非法名/入口缺失的 {"err"} 会被静默丢弃。
  // 失败时回滚本地状态（_created/_msgCbs）并上报，允许调用方修正后重试。
  const createCb = _registerCallback((r: any) => {
    if (r?.err) {
      delete _created[key];
      const msgCb = _msgCbs[w.id];
      if (msgCb) { _unregisterCallback(msgCb); delete _msgCbs[w.id]; }
      try { reportError(new Error('createWorker: ' + r.err)); } catch { /* ignore */ }
    }
  });
  const p: Record<string, unknown> = { name, msgCb: _msgCbs[w.id], cb: createCb };
  if (options.entry) p.entry = options.entry;
  else p.code = options.code;
  if (options.permissions) p.permissions = options.permissions;
  _sendWorker({ t: 'create', p });
  return w;
}

// ── Worker 侧 API（仅 Worker 环境可用）──────────────────────────────

const _isWorker = typeof (globalThis as any).__workerId !== 'undefined';

/** Worker 侧：注册消息接收回调（主插件 `worker.postMessage` 触发）。主插件环境调用抛错。 */
export function onMessage(cb: (msg: any) => void): void {
  if (!_isWorker) throw new Error('onMessage is only available inside a Worker');
  // 链式挂接：worker-inject.js 注入的是基于 _msgCbs 的扇出实现，
  // 直接覆盖会让后一次 onMessage 顶掉前一次（多注册静默失效）。
  const prev = (globalThis as any)._workerOnMessage;
  (globalThis as any)._workerOnMessage = (msg: any) => {
    if (typeof prev === 'function') { try { prev(msg); } catch (e) { reportError(e); } }
    try { cb(msg); } catch (e) { reportError(e); }
  };
}

/** Worker 侧：向主插件发送消息（主插件侧 `worker.onMessage` 回调接收）。主插件环境调用抛错。 */
export function postMessage(msg: Record<string, unknown>): void {
  if (!_isWorker) throw new Error('postMessage is only available inside a Worker');
  _sendWorker({ t: 'postToMain', p: { msg } });
}
