import { registerCommand, log } from 'yeow-api';

/**
 * 「跨插件同名命令注销」探针所用的命令：命名为 `e2eshared`，与 `minimal` 测试插件**同名注册**
 * （Bukkit 允许同名命令并存，第二个注册者落到 `fallbackPrefix:name` 键下）。
 *
 * 执行体只回显阶段标记 `[e2e-log] INFO e2eshared-<phase>`；套件在卸载 `minimal` 前后各派发一次，
 * 据标记出现与否判定"本插件注册的条目是否仍可解析"。
 *
 * **必须在每次入口执行时调用**：套件的该探针在 `/yeow reload` **之后**运行，而重进入路径
 * 刻意不重跑静态套件——若不在这里注册，命令根本不存在，探针会因"命令缺失"而非"被误删"失败
 *（即假阳性）。
 */
export function registerSharedProbeCommand(): Promise<void> {
  return registerCommand('e2eshared', {
    description: 'cross-plugin command-name ownership probe (also registered by minimal)',
    executor: (payload) => {
      const phase = payload.args?.[0] ?? 'none';
      log.info(`[e2e-log] INFO e2eshared-${phase}`);
    },
  });
}
