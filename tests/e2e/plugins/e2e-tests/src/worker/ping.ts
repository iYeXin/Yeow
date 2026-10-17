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
  // 内部帧回归探针：主动发送一条与 init.js `_flushGC` 完全相同的 `lifecycle:gc-collect`
  // （句柄回收上报，并非卸载信号）。故意**不回复**——由主插件侧紧接着的 echo 判定
  // Worker 的消息循环是否仍然存活。
  if (msg?.op === 'lifecycle-gc-collect') {
    $send('lifecycle', 'gc-collect', { ids: [] });
    return;
  }
  if (msg?.op === 'identity') postMessage({ from: 'worker', kind: 'identity', workerId, plugin });
  else postMessage({ from: 'worker', kind: 'echo', echo: msg, workerId });
});
