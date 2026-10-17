export interface TaskOptions {
  /** 任务优先级：high / normal（默认）/ low */
  priority?: 'high' | 'normal' | 'low';
}

/** 透传参数：TaskOptions 对象，或旧式字符串优先级。 */
type TaskOptionsArg = TaskOptions | string;

function applyOptions(pld: Record<string, unknown>, options?: TaskOptionsArg) {
  if (!options) return;
  pld.priority = typeof options === 'string' ? options : options.priority;
}

export function post<T = unknown>(
  type: string,
  params: Record<string, unknown> = {},
  options?: TaskOptionsArg
): Promise<T> {
  return new Promise((resolve, reject) => {
    const cbId = _registerCallback((result: any) => {
      if (result?.err) {
        const msg = result.type ? `[${result.type}] ${result.err}` : result.err;
        const e = new Error(msg);
        if ($dev && typeof _attachCbStack === 'function') {
          _attachCbStack(e);
        }
        if (result.stack) {
          e.stack += '\n    --- runtime executer error(for reference) ---\n' + result.stack;
        }
        (e as any).javaType = result.type || null;
        (e as any).taskType = result.task || null;
        reject(e);
      } else resolve(result as T);
    });
    const pld: Record<string, unknown> = { params, cb: cbId };
    applyOptions(pld, options);
    $send('task', type, pld);
  });
}

export function call<T = unknown>(
  type: string,
  params: Record<string, unknown> = {},
  options?: TaskOptionsArg
): T {
  const pld: Record<string, unknown> = { params };
  applyOptions(pld, options);
  const r = $send('task', type, pld);
  if (r == null) return undefined as T;
  if ((r as any)?.err) {
    // 与 post() 对齐的错误上下文（type/task/Java 堆栈），2026-08-13 审计修复
    const errObj = r as any;
    const msg = errObj.type ? `[${errObj.type}] ${errObj.err}` : errObj.err;
    const e = new Error(msg);
    if (errObj.stack) {
      e.stack += '\n    --- runtime executer error(for reference) ---\n' + errObj.stack;
    }
    (e as any).javaType = errObj.type || null;
    (e as any).taskType = errObj.task || null;
    throw e;
  }
  return r as T;
}

/**
 * 内部：**无回执**任务提交（控制帧专用）。
 *
 * 任务照常在游戏线程执行，但不回投结果、JS 线程也不等待——用于 `event.complete` /
 * `command.tabComplete` 这类"发出即完成"的确认帧。此前它们用空 `cb`（= 同步阻塞），
 * 每个事件都要让 JS 线程 park 一次跨线程往返。
 *
 * 不属于插件公开 API：`noReply` 是 task 帧的内部字段（见平台规范 message/task）。
 */
export function postNoReply(
  type: string,
  params: Record<string, unknown> = {},
  options?: TaskOptionsArg
): void {
  const pld: Record<string, unknown> = { params, noReply: true };
  applyOptions(pld, options);
  $send('task', type, pld);
}

// ══════════════════════════════════════════════════════════════════
// 批量任务：一次提交任务数组，结果按原顺序返回（逐个独立执行，无原子性）。
// 依赖包可基于此构造自己的批量优化（如批量发物品、批量写方块）。
// ══════════════════════════════════════════════════════════════════

export interface BatchTask {
  type: string;
  params?: Record<string, unknown>;
  priority?: 'high' | 'normal' | 'low';
}

/** 同步批量：阻塞直到全部任务完成，返回结果数组（顺序对应 tasks；单个任务失败时对应项为 `{err}` 对象——与单任务 call/post 抛 Error 不同，批量保留部分结果）。 */
export function callBatch(tasks: BatchTask[]): unknown[] {
  if (tasks.length === 0) return [];
  const r = $send('task', null, { tasks });
  if (r == null) return [];
  if ((r as any)?.err) {
    // 与 call/post 对齐的错误上下文（type/task/Java 堆栈）
    const errObj = r as any;
    const msg = errObj.type ? `[${errObj.type}] ${errObj.err}` : errObj.err;
    const e = new Error(msg);
    if (errObj.stack) {
      e.stack += '\n    --- runtime executer error(for reference) ---\n' + errObj.stack;
    }
    (e as any).javaType = errObj.type || null;
    (e as any).taskType = errObj.task || null;
    throw e;
  }
  return r as unknown[];
}

/** 异步批量：全部任务完成后 Promise resolve 结果数组（顺序对应 tasks；单个任务失败时对应项为 `{err}` 对象）。 */
export function postBatch<T = unknown>(tasks: BatchTask[]): Promise<T[]> {
  return new Promise((resolve, reject) => {
    if (tasks.length === 0) { resolve([] as T[]); return; }
    const cbId = _registerCallback((result: any) => {
      if (result?.err) {
        // 与 post() 对齐的错误上下文（type/task/Java 堆栈 + dev 栈）
        const msg = result.type ? `[${result.type}] ${result.err}` : result.err;
        const e = new Error(msg);
        if ($dev && typeof _attachCbStack === 'function') _attachCbStack(e);
        if (result.stack) {
          e.stack += '\n    --- runtime executer error(for reference) ---\n' + result.stack;
        }
        (e as any).javaType = result.type || null;
        (e as any).taskType = result.task || null;
        reject(e);
      } else {
        resolve(result as T[]);
      }
    });
    $send('task', null, { tasks, cb: cbId });
  });
}
