// Yeow e2e CLI：选择平台适配器并运行平台无关套件（suite.mjs）。
//   node tests/e2e/harness.mjs [--platform=paper|folia] [--server=<dir>] [--server-jar=<jar>] [--runtime=<jar>]
//                              [--clients=<n>] [--client-prefix=<name>] [--mc-version=<ver>]
//                              [--only=<plugins>] [--suite=<capabilities>]
//                              [--build-only] [--keep] [--keep-world] [--outfile=<path>] [--timeout=<sec>] [--server-log]
//                              [--no-block-bench]
//
// 适配器契约见 suite.mjs；Minecraft 系适配器见 adapters/。测试插件位于 tests/e2e/plugins/<name>/，
// 由套件构建为 .yeow.zip 并交给适配器加载；插件输出 [YEOW-E2E] {json} 哨兵。
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendFileSync } from 'node:fs';
import { runSuite } from './suite.mjs';
import { paperAdapter } from './adapters/paper.mjs';
import { foliaAdapter } from './adapters/folia.mjs';
import { color, stripAnsi } from '../lib/theme.mjs';
import { createReport } from '../lib/report.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const PORT = 17367;

function arg(name, def) {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : def;
}
const has = (n) => process.argv.includes(`--${n}`) || process.argv.some((x) => x.startsWith(`--${n}=`));

const PLATFORM = arg('platform', 'paper').toLowerCase();
const OUT = arg('outfile', null) ? resolve(arg('outfile')) : null;
const MARKDOWN = arg('markdown', null) ? resolve(arg('markdown')) : null;
const report = createReport({ markdownPath: MARKDOWN });
// 终端输出保留色彩；落盘内容剥离 ANSI（--outfile 供检索/贴附）
function log(line) { report.raw(line); if (OUT) appendFileSync(OUT, stripAnsi(line) + '\n'); }

const opts = {
  root: ROOT,
  here: HERE,
  pluginsSrc: join(HERE, 'plugins'),
  report,
  only: (arg('only', null) ? arg('only').split(',').map((s) => s.trim()).filter(Boolean) : null),
  suites: (arg('suite', null) ? arg('suite').split(',').map((s) => s.trim()).filter(Boolean) : null),
  serverDir: resolve(arg('server', join(HERE, '.work', PLATFORM === 'folia' ? 'server-folia' : 'server'))),
  serverArg: arg('server-jar', arg('paper', null)), // --paper 为历史别名
  runtimeArg: arg('runtime', null),
  port: PORT,
  timeout: parseInt(arg('timeout', '240'), 10),
  buildOnly: has('build-only'),
  keep: has('keep'),
  serverLog: has('server-log'),
  mcVersion: arg('mc-version', '1.21.4'),
  clientPrefix: arg('client-prefix', 'E2EPlayer'),
  clientsArg: arg('clients', null),
  // 方块基准在 Folia 上默认关闭：长同步写方块循环 + 世界为**同一插件**派发事件会造成
  // 双向互等（JS 线程等区域线程执行 setBlockSync；区域线程在 SpinPump 里等 JS 线程处理事件），
  // 直到 5s 事件超时并触发 watchdog。功能覆盖不受影响，仅跳过该性能基准。
  blockBench: has('block-bench') ? true : (has('no-block-bench') ? false : PLATFORM !== 'folia'),
  keepWorld: has('keep-world'),
  outfile: OUT,
  log,
};

const adapter = PLATFORM === 'folia' ? foliaAdapter() : paperAdapter();
try {
  process.exit(await runSuite(adapter, opts));
} catch (e) {
  log(`${color.red('✘')} ${e.message}`);
  process.exit(1);
}
