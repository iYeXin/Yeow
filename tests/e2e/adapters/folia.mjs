// Folia 适配器：Folia 服务端 jar + folia 运行时 jar（复用 minecraftAdapter 的启动/日志/假玩家）。
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { ensureServerJar, awaitStableJar } from '../../lib/serverjar.mjs';
import { minecraftAdapter, newestJar } from './minecraft.mjs';

export function foliaAdapter() {
  return minecraftAdapter({
    name: 'folia',
    resolveServerJar: (opts) => ensureServerJar({
      project: 'folia', explicit: opts.serverArg, env: 'YEOW_FOLIA_JAR', root: opts.root,
      version: opts.mcVersion, cacheDir: join(opts.here, '.folia'), regex: /^folia-.*\.jar$/,
    }),
    // 同 paper：等本地构建产物稳定，必要时回退模板 assets 并告警
    resolveRuntimeJar: async (opts) => {
      const explicit = [opts.runtimeArg, process.env.YEOW_RUNTIME_FOLIA_JAR, process.env.YEOW_RUNTIME_JAR]
        .filter(Boolean).find((c) => existsSync(c));
      if (explicit) return resolve(explicit);
      const assets = join(opts.root, 'create-yeow', 'templates', 'default', '.yeow', 'assets');
      const assetJar = newestJar(assets, (n) => n.includes('-folia-')) ?? join(assets, 'yeow-runtime-folia.jar');
      const local = newestJar(join(opts.root, 'yeow-runtime', 'jvm', 'folia', 'target'), (n) => n.includes('-folia-'));
      if (!local) return assetJar;
      return awaitStableJar(local, { fallback: assetJar, log: opts.log, label: 'folia 运行时 jar' });
    },
  });
}
