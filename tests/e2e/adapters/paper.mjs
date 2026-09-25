// Paper 适配器：Paper 服务端 jar + paper 运行时 jar（复用 minecraftAdapter 的启动/日志/假玩家）。
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { ensureServerJar } from '../../lib/serverjar.mjs';
import { minecraftAdapter, newestJar } from './minecraft.mjs';

export function paperAdapter() {
  return minecraftAdapter({
    name: 'paper',
    resolveServerJar: (opts) => ensureServerJar({
      project: 'paper', explicit: opts.serverArg, env: 'YEOW_PAPER_JAR', root: opts.root,
      version: opts.mcVersion, cacheDir: join(opts.here, '.paper'), regex: /^paper-.*\.jar$/,
    }),
    resolveRuntimeJar: (opts) => {
      const cands = [opts.runtimeArg, process.env.YEOW_RUNTIME_JAR].filter(Boolean);
      for (const c of cands) if (existsSync(c)) return resolve(c);
      const assets = join(opts.root, 'create-yeow', 'templates', 'default', '.yeow', 'assets');
      return newestJar(join(opts.root, 'yeow-runtime', 'jvm', 'paper', 'target'), (n) => !n.includes('-folia-'))
        ?? newestJar(assets, (n) => !n.includes('-folia-'))
        ?? join(assets, 'yeow-runtime.jar');
    },
  });
}
