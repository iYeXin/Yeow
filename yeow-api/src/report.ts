/**
 * JS 侧上报（`debug` 通道的 `report`）：运行时会把它转发给 dev-server 做 source-map 定位，
 * 并始终在服务器日志打印一行 `[插件] JS Error|Warning: …`（生产环境唯一的可见出口）。
 *
 * 两种类型：
 * - `jserror`（{@link logError}，以及 init.js 的未捕获异常 / 未处理的 Promise 拒绝）；
 * - `warning`（{@link reportWarning}）——**用法告警**：主要是 yeow-api 自动检测到的问题
 *   （如"事件已结束仍写事件字段"），带稳定 `code` 便于检索与聚合。
 */

/** 上报类型。 */
export type ReportType = 'jserror' | 'warning';

function send(type: ReportType, payload: Record<string, unknown>): void {
    const $send = (globalThis as any).$send;
    if (typeof $send !== 'function') return;
    try {
        $send('debug', 'report', { type, ...payload });
    } catch {
        /* 上报失败绝不影响主流程（debug 通道不可用时静默） */
    }
}

/** 从 Error 上尽力提取位置信息（缺失时运行时还会按 stack 兜底解析）。 */
function locFields(err: any): Record<string, unknown> {
    const info: Record<string, unknown> = {
        message: err?.message || String(err),
        stack: err?.stack || '',
        fileName: err?.fileName || 'main.js',
        lineNumber: err?.lineNumber || 0,
        columnNumber: err?.columnNumber || 0,
    };
    if (!info.fileName || info.fileName === 'main.js' || !info.lineNumber) {
        const m = err?.stack?.match(/at\s+(?:\S+\s+)?\(?([^\s(]+):(\d+):(\d+)\)?/);
        if (m) {
            info.fileName = m[1];
            info.lineNumber = parseInt(m[2], 10);
            info.columnNumber = parseInt(m[3], 10);
        }
    }
    return info;
}

/**
 * 上报一个 JS 错误（`catch` 块里主动上报；未捕获异常由运行时自动上报）。
 *
 * `context` 为可选的附加说明，显示在 dev-server 头部与日志行里。
 */
export function logError(err: any, context?: string): void {
    const info = locFields(err);
    if (context) info.context = context;
    send('jserror', info);
}

/**
 * 上报一条 **JS 侧用法告警**（`debug.report` 的 `warning` 类型）。
 *
 * `code` 是稳定标识（如 `event.write-after-release`），`message` 是给人看的说明，
 * `details` 为附加字段（事件类型、被丢弃的字段名等），dev-server 会一并展示。
 *
 * `stack` 可选：由内部调用方传入**注册点**的调用栈（逃生舱），让 dev-server 定位到
 * 用户代码里的注册位置；不传时用当前调用栈。
 */
export function reportWarning(
    code: string,
    message: string,
    details?: Record<string, unknown>,
    stack?: string,
): void {
    let loc: Record<string, unknown> = { stack: stack || '', fileName: 'main.js', lineNumber: 0, columnNumber: 0 };
    if (!stack) {
        try {
            throw new Error(message);
        } catch (e) {
            loc = locFields(e);
        }
    }
    const payload: Record<string, unknown> = { ...loc, code, message };
    if (details) payload.details = details;
    send('warning', payload);
}
