import { onMessage, postMessage } from 'yeow-api';

/**
 * e2e Worker 入口（由构建期 dev.worker 打成 IIFE 注入 assets，经 getAssetsPath 定位）。
 * 验证点：Worker 是**独立 QuickJS 上下文**（自己的 `__workerId` 与 `__plugin.name = <主>.<worker>`），
 * 与主插件通过 postMessage/onMessage 双向通信。
 */
onMessage((msg: Record<string, unknown>) => {
  const g = globalThis as unknown as { __workerId?: string; __plugin?: { name?: string } };
  const workerId = g.__workerId;
  const plugin = g.__plugin?.name;
  if (msg?.op === 'identity') postMessage({ from: 'worker', kind: 'identity', workerId, plugin });
  else postMessage({ from: 'worker', kind: 'echo', echo: msg, workerId });
});
