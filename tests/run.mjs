#!/usr/bin/env node
// Yeow 统一测试入口。
//   node tests/run.mjs quickjs [--build] [--filter=...] [--json=...] [--api]
//   node tests/run.mjs full     [--only=...] [--suite=...] [--no-block-bench] ...
//   node tests/run.mjs full-folia [...]
//   node tests/run.mjs core     [--platform=folia|neoforge] [...]   Core 档一致性套件
//   --report=<path>：测试结束后另写一份 Markdown 报告（旧名 --markdown 仍可用）
//
// 报告由**模型**驱动：本进程产出前言与尾声，子进程（harness）产出 e2e 段（JSON），
// 退出时合并模型并一次性渲染；终端始终实时输出。
import { spawn, spawnSync } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectSystemInfo } from './lib/systeminfo.mjs';
import { clientDataAvailable, clientVersionFor, hasBuild, resolveJavaHome, selectVersions, versionInfo } from './e2e/versions.mjs';
import { createReport } from './lib/report.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [tier = 'quickjs', ...rest] = process.argv.slice(2);
const has = (f) => rest.includes(f) || rest.some((a) => a.startsWith(f + '='));
const arg = (name, dflt = null) => {
  const a = rest.find((x) => x.startsWith(`--${name}=`));
  return a ? a.substring(name.length + 3) : dflt;
};
const WIN = process.platform === 'win32';

/**
 * 矩阵默认并行度：按 **CPU 与内存**推导，上限 8。
 * 每个服务器进程约 4G 堆（`-Xmx4G`）+ JVM 开销，所以不能只看核数——本机 20 核 /
 * 47.7G 内存时默认取 6 左右，避免并行把内存打爆反而更慢。
 */
function defaultMatrixJobs() {
  const cpus = os.cpus()?.length ?? 4;
  const freeGB = os.freemem() / 1024 ** 3;
  const byMem = Math.max(1, Math.floor(freeGB / 5));
  return Math.max(1, Math.min(cpus - 1, byMem, 8));
}

/** 预留一个互不相同的空闲端口（父进程一次性分配，避免并发子进程各自挑选时撞车）。 */
const reservedPorts = new Set();
async function reservePort() {
  for (;;) {
    const p = await new Promise((res, rej) => {
      const srv = createNetServer();
      srv.once('error', rej);
      srv.listen(0, '127.0.0.1', () => {
        const port = srv.address().port;
        srv.close(() => res(port));
      });
    });
    if (!reservedPorts.has(p)) { reservedPorts.add(p); return p; }
  }
}

const reportPath = (arg('report') ?? arg('markdown')) ? resolve(arg('report') ?? arg('markdown')) : null;
const childJson = reportPath ? reportPath + '.json' : null;
const report = createReport({ reportPath, jsonPath: childJson, role: 'parent', includeLogs: has('details') });

/** --report/--outfile 解析为**绝对路径**后透传（父进程 cwd 与子进程 cwd 可能不同）。 */
const childArgs = (args) => args.map((a) => {
  for (const flag of ['--report=', '--markdown=']) {
    if (a.startsWith(flag)) return '--report=' + (reportPath ?? resolve(a.substring(flag.length)));
  }
  if (a.startsWith('--outfile=')) return '--outfile=' + resolve(a.substring('--outfile='.length));
  return a;
});

const steps = { ok: 0, warn: 0, fail: 0 }; // warn = 已跑完但存在未通过断言（预计结果之一）
let firstFail = null; // 跑完全部步骤后再返回首个非零码

function secs(from) {
  return `${((Date.now() - from) / 1000).toFixed(1)}s`;
}

function step(title, fn) {
  report.stepStart(title);
  const t0 = Date.now();
  const code = fn();
  if (code === 0) { steps.ok++; report.stepOk(title, secs(t0)); return; }
  if (code === 1) {
    // 步骤正常跑完，仅部分断言未通过 —— 这是**预计的可能结果**，不按失败叙述
    steps.warn++;
    report.stepOk(`${title}（已跑完，部分断言未通过）`, secs(t0));
    firstFail = firstFail ?? 1;
    return;
  }
  steps.fail++;
  report.stepFail(title, `exit ${code}`);
  report.hint(`${title} 运行失败（非断言问题）——继续执行其余步骤；详情用 --details / --server-log`);
  firstFail = firstFail ?? code;
}

/**
 * 启动子进程。
 * @param useShell Windows 下是否需要 cmd 解析（仅 mvn/npx 等 .cmd 需要）；
 *                 **Node 子进程必须 false**——否则含空格参数（如 --java-home=C:\Program Files\…）
 *                 会被 cmd 二次分词，导致 spawn "C:\Program\bin\java.exe" 这类错误。
 */
function runChild(cmd, args, cwd, useShell = WIN) {
  return spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: useShell }).status ?? 1;
}
function nodeScript(rel, args) {
  return runChild(process.execPath, [resolve(ROOT, rel), ...childArgs(args)], ROOT, false);
}
function sh(cmd, args, cwd) {
  return runChild(cmd, args, cwd);
}

/** quickjs 层：桥测试组件 + runtime JUnit（+ 可选 yeow-api 类型检查）。 */
async function runQuickjs(args) {
  step('protocol capability self-test', () => nodeScript('tests/e2e/protocol-selftest.mjs', []));
  // 跨语言单一事实来源（事件键 / 任务类型 / 可回写字段 / 版本同构）：纯 Node，零依赖
  step('cross-language consistency', () => nodeScript('tests/consistency.mjs', []));
  step('quickjs bridge tests', () => nodeScript('tests/quickjs/build.mjs', args.filter((a) => a !== '--api')));
  step('runtime JUnit (maven)', () => sh('mvn', ['-q', 'test'], join(ROOT, 'yeow-runtime', 'jvm')));
  if (has('--api')) step('yeow-api typecheck (tsc)', () => sh('npx', ['--yes', '--package=typescript@7', 'tsc', '-p', 'yeow-api'], ROOT));
  return 0;
}

const tiers = {
  quickjs: runQuickjs,
  full: async (args) => { step('paper e2e', () => nodeScript('tests/e2e/harness.mjs', args)); return 0; },
  'full-folia': async (args) => { step('folia e2e', () => nodeScript('tests/e2e/harness.mjs', ['--platform=folia', ...args])); return 0; },
  // 开发预览：NeoForge 用**开发模式服务器**（Gradle :versions:<mc>:runServer），只支持 .yeow.zip。
  // 首次运行会先编译，启动明显慢于 Paper/Folia；建议配 --no-block-bench、--timeout=300。
  'full-neoforge': async (args) => { step('neoforge e2e', () => nodeScript('tests/e2e/harness.mjs', ['--platform=neoforge', ...args])); return 0; },
  // 核心规范一致性套件：只跑 Core 档（新平台接入验收面）。默认 Paper；`--platform=folia|neoforge` 切换。
  core: async (args) => {
    step('core e2e', () => nodeScript('tests/e2e/harness.mjs', ['--only=minimal,e2e-tests', '--suite=env,core', '--no-block-bench', '--no-reload-probe', ...args]));
    return 0;
  },
};

const fn = tiers[tier];
if (!fn) {
  const hint = tier === 'simple' ? '（simple 已更名为 quickjs）' : '';
  report.banner('test suite');
  report.hint(`unknown tier: ${tier}${hint} — expected: quickjs | core | full | full-folia | full-neoforge`);
  report.flush();
  process.exit(2);
}

const sysInfo = await collectSystemInfo();
const startedAt = Date.now();
report.banner('test suite', `tier ${tier}`);
report.legend();
report.kvTable([
  ['层级', tier],
  ['根目录', ROOT],
  ['参数', rest.length ? rest.join(' ') : '(无)'],
  ['报告文件', reportPath ?? '(仅终端)'],
  ['开始时间', new Date().toLocaleString('sv-SE')],
]);
report.section('system');
report.kvTable([
  ['cpu', sysInfo.cpu],
  ['ram', sysInfo.memory],
  ['os', `${sysInfo.os}  node ${sysInfo.node}`],
  ['java', sysInfo.java ? `${sysInfo.java.version} (${sysInfo.java.vendor})` : 'not found'],
]);
report.mid(); // 以下节点（步骤结果/总结）排在 e2e 详细结果之后

// ── 多版本矩阵：--mc-versions=<a,b>|matrix ──────────────────────────────
// 每个版本以**独立子进程**重新运行本脚本（各自一份完整报告），本进程只输出矩阵汇总表。
// JDK 或客户端协议数据缺失时**如实标注并计为非零退出**，不静默跳过、不伪造通过。
const mcVersionsSpec = arg('mc-versions') ?? (has('--matrix') ? 'matrix' : null);
if (mcVersionsSpec) {
  const platformFilter = arg('matrix-platform', 'all');
  const wanted = selectVersions(mcVersionsSpec);
  report.section('版本矩阵', `${wanted.length} 个版本 · 平台 ${platformFilter}`);
  const rows = [];
  let firstCode = 0;
  const bump = (c) => { if (c && !firstCode) firstCode = c; };

  // 先把"跑什么"规划出来（n/a、缺 JDK 的行立即定稿），再按并行度执行。
  const plan = [];
  for (const mc of wanted) {
    const info = versionInfo(mc) ?? { mc, java: 21, platforms: ['paper'] };
    const jdk = resolveJavaHome(mc);
    // 客户端协议数据按**假客户端版本**判断（服务端补丁号可能不被 minecraft-protocol 支持，如 26.1.2 → 26.1）
    const clientMc = clientVersionFor(mc);
    const hasClientData = clientDataAvailable(clientMc);
    for (const platform of info.platforms) {
      if (platformFilter !== 'all' && platformFilter !== platform) continue;
      if (!hasClientData) {
        plan.push({ row: [mc, platform, `未运行：minecraft-data 无 ${clientMc} 协议数据（假客户端不可用）`, '-'], code: 3 });
        continue;
      }
      // 上游是否提供该版本构建（旧版本/新命名版本可能尚未发布）：没有就如实标 n/a，不静默跳过
      const build = await hasBuild(platform, mc);
      if (build.known && !build.has) {
        plan.push({ row: [mc, platform, `未运行：${platform} 无 ${mc} 构建（n/a，上游未提供）`, '-'] });
        continue;
      }
      if (!build.known) report.hint(`${mc} ${platform}：构建可用性无法确认（网络/限流），照常运行`);
      if (!jdk) {
        plan.push({ row: [mc, platform, `未运行：缺 JDK ${info.java}（--java-home 或便携安装后可跑）`, '-'], code: 3 });
        continue;
      }
      const childTier = platform === 'folia' ? 'full-folia' : tier;
      const childReport = reportPath ? `${reportPath.replace(/\.md$/, '')}.${mc}.${platform}.md` : null;
      // 并行相关参数由父进程掌控（--port / --no-build），不向下透传
      const childRest = rest.filter((a) =>
        !a.startsWith('--mc-versions') && !a.startsWith('--report=') && !a.startsWith('--markdown=') &&
        !a.startsWith('--matrix-jobs') && !a.startsWith('--port=') && a !== '--matrix' && a !== '--no-build');
      plan.push({
        mc, platform, childReport, row: null, code: null,
        args: [childTier, ...childRest, `--mc-version=${mc}`, `--java-home=${jdk}`, ...(childReport ? [`--report=${childReport}`] : [])],
      });
    }
  }

  const runnable = plan.filter((p) => p.row === null);
  const jobs = Math.max(1, Math.min(parseInt(arg('matrix-jobs', '0'), 10) || defaultMatrixJobs(), 8));
  if (jobs > 1 && runnable.length > 1) {
    // 多个子进程同时构建同一份测试插件产物会互相覆盖 ⇒ 父进程**先串行构建一次**，子进程复用之（--no-build）。
    const buildArgs = [tier, '--build-only', ...(arg('only') ? [`--only=${arg('only')}`] : [])];
    const buildCode = runChild(process.execPath, [fileURLToPath(import.meta.url), ...buildArgs], ROOT, false);
    if (buildCode !== 0) report.hint(`构建步骤返回 ${buildCode}：并行子进程可能缺少产物（可用 --matrix-jobs=1 回退串行）`);
    // 端口在父进程一次性预留并去重，避免并发子进程各自挑选时撞车
    for (const p of runnable) p.args.push('--no-build', `--port=${await reservePort()}`);
  }
  if (runnable.length > 0) {
    const batches = Math.ceil(runnable.length / jobs);
    report.hint(`并行度 ${jobs}${runnable.length > jobs ? `（${runnable.length} 个版本行，分 ${batches} 批）` : ''}`);
  }

  // 并发池：每个子进程有独立服务器目录/端口/锁（锁粒度 = 平台 + 版本），输出加 `[mc platform]` 前缀避免互相插行。
  let nextRow = 0;
  const runner = async () => {
    for (;;) {
      const i = nextRow++;
      if (i >= runnable.length) return;
      const p = runnable[i];
      const tag = `[${p.mc} ${p.platform}]`;
      p.code = await new Promise((res) => {
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...p.args], { cwd: ROOT, shell: false });
        const pipe = (stream) => {
          let buf = '';
          stream.setEncoding('utf8');
          stream.on('data', (chunk) => {
            buf += chunk;
            const lines = buf.split('\n');
            buf = lines.pop();
            for (const l of lines) report.raw(`${tag} ${l}`);
          });
          stream.on('end', () => { if (buf) report.raw(`${tag} ${buf}`); });
        };
        pipe(child.stdout); pipe(child.stderr);
        child.on('error', (e) => { report.raw(`✘ ${tag} spawn failed: ${e.message}`); res(2); });
        child.on('close', (c) => res(c ?? 1));
      });
      p.row = [p.mc, p.platform, p.code === 0 ? '全绿' : p.code === 1 ? '跑完，部分断言未通过' : `运行失败 (exit ${p.code})`,
        p.childReport ? p.childReport.replace(ROOT + '\\', '') : '-'];
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, Math.max(runnable.length, 1)) }, runner));

  for (const p of plan) {
    if (p.code != null) bump(p.code);
    if (p.row) rows.push(p.row);
  }
  report.table(['mc', '平台', '结果', '报告'], rows, { indent: 2, max: 52 });
  report.flush();
  process.exit(firstCode);
}

await fn(rest);
const code = firstFail ?? 0;
report.stepsSummary(`${tier} tier`, steps.ok, steps.fail,
  [secs(startedAt), steps.warn > 0 ? `${steps.warn} 个步骤已跑完但存在未通过断言（预计结果）` : ''].filter(Boolean).join('  ·  '));
process.exit(code);

