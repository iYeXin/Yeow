/**
 * 开发/测试扩展：与 Yeow 运行时测试桥（`test.enabled: true`）配合的插件侧钩子。
 *
 * 这不是 Core 生产合同的一部分；未启用测试桥时调用为无副作用 no-op（`$send` 无接收方）。
 * 运行时只监听 127.0.0.1 + token；测试脚本通过 `@yeow/test-client` 的 TestBridgeClient 调用。
 *
 * 用法（仅在测试构建/测试入口中）：
 * ```ts
 * import { test } from 'yeow-api';
 * test.handle('getState', () => state);
 * test.ready({ plugin: 'my-plugin' });
 * test.emit('heal-done', { health: 20 });
 * ```
 */

export type TestProbeHandler = (args?: unknown) => unknown | Promise<unknown>;

const handlers = new Map<string, TestProbeHandler>();
let probeCallbackId: string | null = null;

function ensureProbeCallback(): string {
    if (probeCallbackId) return probeCallbackId;
    probeCallbackId = _registerCallback((data: any) => {
        const probeId = data?._probeId;
        const name = data?.name;
        const args = data?.args;
        const complete = (result?: unknown, error?: string) => {
            try {
                const payload: Record<string, unknown> = { probeId, result: result === undefined ? null : result };
                if (error) payload.error = error;
                $send('test', 'complete', payload);
            } catch { /* runtime/test bridge unavailable */ }
        };
        const fn = handlers.get(String(name));
        if (!fn) {
            complete(null, `unknown test probe: ${String(name)}`);
            return;
        }
        try {
            const r = fn(args);
            if (r && typeof (r as Promise<unknown>).then === 'function') {
                (r as Promise<unknown>).then(
                    (v) => complete(v),
                    (e) => complete(null, String((e as { message?: string } | null)?.message ?? e)),
                );
            } else {
                complete(r);
            }
        } catch (e) {
            complete(null, String((e as { message?: string } | null)?.message ?? e));
        }
    }, { persistent: true });
    try {
        $send('test', 'register', { callbackId: probeCallbackId });
    } catch { /* no-op without test bridge */ }
    return probeCallbackId;
}

export const test = {
    /** 声明插件测试就绪（可由 bridge.ready() / waitForEvent('ready') 等待）。 */
    ready(data?: unknown): void {
        ensureProbeCallback();
        try {
            $send('test', 'ready', { data: data === undefined ? null : data });
        } catch { /* test bridge disabled */ }
    },

    /** 向测试桥发出一条具名事件（bridge.waitForEvent('emit', { name }) 等待）。 */
    emit(name: string, data?: unknown): void {
        try {
            $send('test', 'emit', { name, data: data === undefined ? null : data });
        } catch { /* test bridge disabled */ }
    },

    /**
     * 注册一个可由测试脚本反向调用的探针；返回注销函数。
     * 处理器可以返回普通值或 Promise（运行时等待结果，有超时）。
     */
    handle(name: string, handler: TestProbeHandler): () => void {
        if (typeof name !== 'string' || !name) throw new Error('test.handle: name is required');
        if (typeof handler !== 'function') throw new Error('test.handle: handler must be a function');
        handlers.set(name, handler);
        ensureProbeCallback();
        try {
            $send('test', 'probes', { names: [...handlers.keys()] });
        } catch { /* test bridge disabled */ }
        return () => {
            handlers.delete(name);
            try {
                $send('test', 'probes', { names: [...handlers.keys()] });
            } catch { /* ignore */ }
        };
    },
};
