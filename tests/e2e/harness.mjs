// Yeow e2e CLI：选择平台适配器并运行平台无关套件（suite.mjs）。
//   node tests/e2e/harness.mjs [--platform=paper|folia] [--server=<dir>] [--server-jar=<jar>] [--runtime=<jar>]
//                              [--clients=<n>] [--client-prefix=<name>] [--mc-version=<ver>]
//                              [--only=<plugins>] [--suite=<capabilities>]
//                              [--build-only] [--keep] [--keep-world] [--outfile=<path>] [--timeout=<sec>] [--server-log]
//                              [--no-block-bench] [--force-run] [--no-reload-probe]
//
// 适配器契约见 suite.mjs；Minecraft 系适配器见 adapters/。测试插件位于 tests/e2e/plugins/<name>/，
// 由套件构建为 .yeow.zip 并交给适配器加载；插件输出 [YEOW-E2E] {json} 哨兵。
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { runSuite } from './suite.mjs';
import { clientVersionFor } from './versions.mjs';
import { paperAdapter } from './adapters/paper.mjs';
import { foliaAdapter } from './adapters/folia.mjs';
import { neoforgeAdapter } from './adapters/neoforge.mjs';
import { color, stripAnsi } from '../lib/theme.mjs';
import { createReport } from '../lib/report.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
// Minecraft 服务器端口在下面 `pickFreePort()` 处解析：默认向 OS 申请空闲端口，`--port=<n>` 可显式指定
//（矩阵父进程会为每个并行子进程预留互不相同的端口）。写死端口的旧实现无法并行——第二个服务器会
// 因端口占用而起不来，表现为"插件不上报"的幽灵失败。

function arg(name, def) {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : def;
}
const has = (n) => process.argv.includes(`--${n}`) || process.argv.some((x) => x.startsWith(`--${n}=`));

/** 向 OS 申请一个空闲端口（listen(0) 后取实际端口再关闭）。 */
async function pickFreePort() {
  const { createServer } = await import('node:net');
  return await new Promise((res, rej) => {
    const srv = createServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => res(p));
    });
  });
}
/** 服务器端口：`--port=<n>` 优先（矩阵父进程为每个子进程预留不同端口），否则自动申请空闲端口。 */
const PORT = Number(arg('port', '0')) || (await pickFreePort());

const PLATFORM = arg('platform', 'paper').toLowerCase();
const OUT = arg('outfile', null) ? resolve(arg('outfile')) : null;
const REPORT = (arg('report') ?? arg('markdown')) ? resolve(arg('report') ?? arg('markdown')) : null;
const report = createReport({ jsonPath: REPORT ? REPORT + '.json' : null, role: 'child', includeLogs: has('details') });
// 终端输出保留色彩；落盘内容剥离 ANSI（--outfile 供检索/贴附）
function log(line) { report.raw(line); if (OUT) appendFileSync(OUT, stripAnsi(line) + '\n'); }

const MC_VERSION = arg('mc-version', '1.21.4');

// ── 运行锁：**按 (平台, 版本) 粒度** ──────────────────────────────────────────
// 为什么需要：同一版本 + 同一平台并发会共用 `server-<mc>` 目录与端口，互相干扰并产生**幽灵失败**
//（本会话多次把并发干扰误判成"实体回归"）。
// 为什么不再全局：不同版本各有自己的服务器目录与（现在动态分配的）端口，**可以安全并行**——
// 矩阵据此用 `--matrix-jobs` 并行跑多个版本。
// 锁文件写入 pid 与起始时间：
//   · 锁存在且 pid **仍存活** → 直接拒绝（退出码 2），提示明确；
//   · 锁存在但 pid 已不存在（陈旧锁，例如上次被强杀）→ 覆盖继续；
//   · 正常/异常退出都会删除锁；`--force-run` 供人工强制忽略存活的锁。
const LOCK_FILE = join(HERE, '.work', `.run-${PLATFORM}-${MC_VERSION}.lock`);
(function acquireRunLock() {
  mkdirSync(join(HERE, '.work'), { recursive: true });
  const force = has('force-run');
  if (existsSync(LOCK_FILE)) {
    let info = {};
    try { info = JSON.parse(readFileSync(LOCK_FILE, 'utf8')); } catch { /* 损坏的锁按陈旧处理 */ }
    const pid = Number(info.pid);
    let alive = false;
    if (Number.isFinite(pid) && pid > 0) { try { process.kill(pid, 0); alive = true; } catch { alive = false; } }
    if (alive && !force) {
      log(`${color.red('✘')} another e2e run is active (pid=${pid}, started=${info.started ?? '?'}, platform=${info.platform ?? '?'})`);
      log('   同一版本 + 同一平台同时只允许一个 e2e run：并发会共用 server-<mc> 目录与端口并互相干扰（幽灵失败）。');
      log(`   不同版本可以并行（矩阵用 --matrix-jobs=<n>）；本次锁 = ${PLATFORM} ${MC_VERSION}。`);
      log('   确认没有其它 run 后可加 --force-run 强制继续。');
      process.exit(2);
    }
    if (alive) log(`${color.yellow('!')} --force-run：忽略仍在运行的 run (pid=${pid})`);
    else log(`${color.dim('[e2e]')} 清理陈旧的运行锁（pid=${pid} 已不存在）`);
  }
  writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, started: new Date().toISOString(), platform: PLATFORM, mcVersion: MC_VERSION }));
  const release = () => {
    try {
      if (!existsSync(LOCK_FILE)) return;
      const info = JSON.parse(readFileSync(LOCK_FILE, 'utf8'));
      if (Number(info.pid) === process.pid) unlinkSync(LOCK_FILE);
    } catch { /* 忽略 */ }
  };
  process.on('exit', release);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { release(); process.exit(130); });
})();

const opts = {
  root: ROOT,
  here: HERE,
  pluginsSrc: join(HERE, 'plugins'),
  report,
  only: (arg('only', null) ? arg('only').split(',').map((s) => s.trim()).filter(Boolean) : null),
  suites: (arg('suite', null) ? arg('suite').split(',').map((s) => s.trim()).filter(Boolean) : null),
  // 服务器目录**按版本隔离**：不同版本的服务器各自写入 config/versions/libraries，复用同一目录会把
  // 新版本的配置带进旧版（实测 1.19.4 因 server 目录里 paper-world-defaults.yml 的 `default` 占位值
  // 在启动阶段抛 NumberFormatException 直接退出）；同时也避免并发运行争抢同一目录（EPERM）。
  serverDir: resolve(arg('server', join(HERE, '.work',
    `${PLATFORM === 'folia' ? 'server-folia' : PLATFORM === 'neoforge' ? 'server-neoforge' : 'server'}-${MC_VERSION}`))),
  serverArg: arg('server-jar', arg('paper', null)), // --paper 为历史别名
  runtimeArg: arg('runtime', null),
  port: PORT,
  noBuild: has('no-build'), // 复用已有构建产物（矩阵父进程先串行构建一次，随后并行子进程不再各自构建）
  timeout: parseInt(arg('timeout', '240'), 10),
  buildOnly: has('build-only'),
  keep: has('keep'),
  serverLog: has('server-log'),
  mcVersion: MC_VERSION,
  clientVersion: clientVersionFor(MC_VERSION), // 假客户端版本（可与服务端补丁号不同）
  javaHome: arg('java-home', null), // 服务器进程使用的 JDK（矩阵按版本指定）
  clientPrefix: arg('client-prefix', 'E2EPlayer'),
  clientsArg: arg('clients', null),
  blockBench: !has('no-block-bench'),
  // 重载探针（默认开）：所有报告到齐后 `/yeow reload <plugin>`，要求插件重新 onLoad 并再次 /ready
  reloadProbe: !has('no-reload-probe'),
  details: has('details'), // 失败时才输出服务器日志尾部与完整堆栈（默认关闭）
  keepWorld: has('keep-world'),
  outfile: OUT,
  log,
};

const ADAPTER_NOTES = {
  // 平台已知差异：不做特判、不影响判定，仅在报告中单列一节；测试项该失败就失败。
  folia: [
    'Folia 不支持创建全局记分板目标（registerNewObjective 抛 UnsupportedOperationException）。',
    'Folia 的 CraftEntity#teleportAsync 不构造 PlayerTeleportEvent（字节码可证），该事件不会到达插件。',
    'Folia 的 World#getPlayers 是区域范围的：任务所在 region 无玩家时返回空数组。',
    'Folia 禁止在区域线程内同步传送（Player#teleport 抛 Must use teleportAsync）。',
  ],
  paper: [],
  neoforge: [
    '开发预览：只实现了一小部分任务/事件/命令（见 yeow-runtime/jvm/neoforge/README.md），未实现的任务返回统一的 not-implemented 错误（`Not implemented: <type>`）。',
    '没有 Bukkit 权限系统：权限走 Yeow 模型（onPermissionCheck → 节点默认值），/yeow 用 OP 等级判定。',
    '世界名用维度路径（overworld / the_nether / the_end），与 Bukkit 的 world / world_nether 不同。',
    '服务器由 Gradle 开发模式启动（无独立 server jar），首次运行会先编译，启动耗时高于 Paper/Folia。',
  ],
};
const adapter = PLATFORM === 'folia' ? foliaAdapter()
  : PLATFORM === 'neoforge' ? neoforgeAdapter()
  : paperAdapter();
opts.notes = ADAPTER_NOTES[adapter.name] ?? []; // → 报告"平台已知差异"专区
try {
  process.exit(await runSuite(adapter, opts));
} catch (e) {
  log(`${color.red('✘')} ${e.message}`);
  process.exit(1);
}

