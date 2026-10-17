// Folia 适配器：Folia 服务端 jar + folia 运行时 jar（复用 minecraftAdapter 的启动/日志/假玩家）。
import { join } from 'node:path';
import { ensureServerJar, awaitStableJar } from '../../lib/serverjar.mjs';
import { minecraftAdapter, newestJar, explicitRuntimeJar, RUNTIME_FOLIA_JAR_RE } from './minecraft.mjs';

export function foliaAdapter() {
  return minecraftAdapter({
    name: 'folia',
    resolveServerJar: (opts) => ensureServerJar({
      project: 'folia', explicit: opts.serverArg, env: 'YEOW_FOLIA_JAR', root: opts.root,
      version: opts.mcVersion, cacheDir: join(opts.here, '.folia'), regex: /^folia-.*\.jar$/,
    }),
    // 同 paper：等本地构建产物稳定，必要时回退模板 assets 并告警。
    // 显式指定只看 `--runtime` / `$YEOW_RUNTIME_FOLIA_JAR`——**不再**接受 `$YEOW_RUNTIME_JAR`
    //（那是 Paper 构件；旧行为会让 folia 行悄悄跑起 Paper 运行时）。
    resolveRuntimeJar: async (opts) => {
      const explicit = explicitRuntimeJar([
        ['--runtime', opts.runtimeArg],
        ['$YEOW_RUNTIME_FOLIA_JAR', process.env.YEOW_RUNTIME_FOLIA_JAR],
      ]);
      if (explicit) return explicit;
      const assets = join(opts.root, 'create-yeow', 'templates', 'default', '.yeow', 'assets');
      const assetJar = newestJar(assets, (n) => RUNTIME_FOLIA_JAR_RE.test(n));
      const local = newestJar(join(opts.root, 'yeow-runtime', 'jvm', 'folia', 'target'),
        (n) => RUNTIME_FOLIA_JAR_RE.test(n));
      if (!local) return assetJar;
      return awaitStableJar(local, { fallback: assetJar, log: opts.log, label: 'folia 运行时 jar' });
    },
  });
}
