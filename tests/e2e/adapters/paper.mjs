// Paper 适配器：Paper 服务端 jar + paper 运行时 jar（复用 minecraftAdapter 的启动/日志/假玩家）。
import { join } from 'node:path';
import { ensureServerJar, awaitStableJar } from '../../lib/serverjar.mjs';
import { minecraftAdapter, newestJar, explicitRuntimeJar, RUNTIME_JAR_RE } from './minecraft.mjs';

export function paperAdapter() {
  return minecraftAdapter({
    name: 'paper',
    resolveServerJar: (opts) => ensureServerJar({
      project: 'paper', explicit: opts.serverArg, env: 'YEOW_PAPER_JAR', root: opts.root,
      version: opts.mcVersion, cacheDir: join(opts.here, '.paper'), regex: /^paper-.*\.jar$/,
    }),
    // 运行时 jar：显式指定优先（给了但不存在即报错，不静默换构件）；否则用本地构建产物，
    // 但**必须等它稳定**（读到 mvn 重建中的半成品会产生"幽灵失败"），不稳定则回退模板 assets 并告警。
    resolveRuntimeJar: async (opts) => {
      const explicit = explicitRuntimeJar([
        ['--runtime', opts.runtimeArg],
        ['$YEOW_RUNTIME_JAR', process.env.YEOW_RUNTIME_JAR],
      ]);
      if (explicit) return explicit;
      const assets = join(opts.root, 'create-yeow', 'templates', 'default', '.yeow', 'assets');
      // 锚定匹配：同目录还躺着 yeow-template-*.jar（空骨架）与 original-*.jar（未 shaded 备份）
      const assetJar = newestJar(assets, (n) => RUNTIME_JAR_RE.test(n));
      const local = newestJar(join(opts.root, 'yeow-runtime', 'jvm', 'paper', 'target'),
        (n) => RUNTIME_JAR_RE.test(n));
      if (!local) return assetJar;
      return awaitStableJar(local, { fallback: assetJar, log: opts.log, label: 'paper 运行时 jar' });
    },
  });
}
