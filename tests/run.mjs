#!/usr/bin/env node
// Yeow 统一测试入口。
//   node tests/run.mjs quickjs [--build] [--filter=...] [--json=...] [--api]
//   node tests/run.mjs full     [--only=...] [--suite=...] [--no-block-bench] ...
//   node tests/run.mjs full-folia [...]
//   --report=<path>：测试结束后另写一份 Markdown 报告（旧名 --markdown 仍可用）
//
// 报告由**模型**驱动：本进程产出前言与尾声，子进程（harness）产出 e2e 段（JSON），
// 退出时合并模型并一次性渲染；终端始终实时输出。
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectSystemInfo } from './lib/systeminfo.mjs';
import { createReport } from './lib/report.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [tier = 'quickjs', ...rest] = process.argv.slice(2);
const has = (f) => rest.includes(f) || rest.some((a) => a.startsWith(f + '='));
const arg = (name, dflt = null) => {
  const a = rest.find((x) => x.startsWith(`--${name}=`));
  return a ? a.substring(name.length + 3) : dflt;
};
const WIN = process.platform === 'win32';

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

function runChild(cmd, args, cwd) {
  return spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: WIN }).status ?? 1;
}
function nodeScript(rel, args) {
  return runChild(process.execPath, [resolve(ROOT, rel), ...childArgs(args)], ROOT);
}
function sh(cmd, args, cwd) {
  return runChild(cmd, args, cwd);
}

/** quickjs 层：桥测试组件 + runtime JUnit（+ 可选 yeow-api 类型检查）。 */
async function runQuickjs(args) {
  step('quickjs bridge tests', () => nodeScript('tests/quickjs/build.mjs', args.filter((a) => a !== '--api')));
  step('runtime JUnit (maven)', () => sh('mvn', ['-q', 'test'], join(ROOT, 'yeow-runtime', 'jvm')));
  if (has('--api')) step('yeow-api typecheck (tsc)', () => sh('npx', ['--yes', 'typescript@5', 'tsc', '-p', 'yeow-api'], ROOT));
  return 0;
}

const tiers = {
  quickjs: runQuickjs,
  full: async (args) => { step('paper e2e', () => nodeScript('tests/e2e/harness.mjs', args)); return 0; },
  'full-folia': async (args) => { step('folia e2e', () => nodeScript('tests/e2e/harness.mjs', ['--platform=folia', ...args])); return 0; },
};

const fn = tiers[tier];
if (!fn) {
  const hint = tier === 'simple' ? '（simple 已更名为 quickjs）' : '';
  report.banner('test suite');
  report.hint(`unknown tier: ${tier}${hint} — expected: quickjs | full | full-folia`);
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

await fn(rest);
const code = firstFail ?? 0;
report.stepsSummary(`${tier} tier`, steps.ok, steps.fail,
  [secs(startedAt), steps.warn > 0 ? `${steps.warn} 个步骤已跑完但存在未通过断言（预计结果）` : ''].filter(Boolean).join('  ·  '));
process.exit(code);
