// Paper 适配器：Paper 服务端 jar + paper 运行时 jar（复用 minecraftAdapter 的启动/日志/假玩家）。
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { ensureServerJar, awaitStableJar } from '../../lib/serverjar.mjs';
import { minecraftAdapter, newestJar } from './minecraft.mjs';

export function paperAdapter() {
  return minecraftAdapter({
    name: 'paper',
    resolveServerJar: (opts) => ensureServerJar({
      project: 'paper', explicit: opts.serverArg, env: 'YEOW_PAPER_JAR', root: opts.root,
      version: opts.mcVersion, cacheDir: join(opts.here, '.paper'), regex: /^paper-.*\.jar$/,
    }),
    // 运行时 jar：显式指定优先；否则用本地构建产物，但**必须等它稳定**
    //（读到 mvn 重建中的半成品会产生"幽灵失败"），不稳定则回退模板 assets 并显式告警。
    resolveRuntimeJar: async (opts) => {
      const explicit = [opts.runtimeArg, process.env.YEOW_RUNTIME_JAR].filter(Boolean).find((c) => existsSync(c));
      if (explicit) return resolve(explicit);
      const assets = join(opts.root, 'create-yeow', 'templates', 'default', '.yeow', 'assets');
      const assetJar = newestJar(assets, (n) => !n.includes('-folia-')) ?? join(assets, 'yeow-runtime.jar');
      const local = newestJar(join(opts.root, 'yeow-runtime', 'jvm', 'paper', 'target'), (n) => !n.includes('-folia-'));
      if (!local) return assetJar;
      return awaitStableJar(local, { fallback: assetJar, log: opts.log, label: 'paper 运行时 jar' });
    },
  });
}
