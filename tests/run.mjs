#!/usr/bin/env node
// Yeow 统一测试入口。
//   node tests/run.mjs quickjs [--build] [--filter=...] [--json=...] [--api]
//   node tests/run.mjs full     [--only=...] [--suite=...] [--no-block-bench] ...
//   node tests/run.mjs full-folia [...]
//   --report=<path>：测试结束后另写一份 Markdown 报告（同一份结构化数据，两种渲染；旧名 --markdown 仍可用）
//
// quickjs：离线快速 —— QuickJS 桥测试组件 + runtime JUnit（maven）；--api 追加 yeow-api 类型检查。
// full   ：实机 Paper（缓存 jar）+ 测试插件 + 假客户端协同 + 断言；full-folia 复用同一套件切 Folia 适配器。
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectSystemInfo, formatSystemInfo } from './lib/systeminfo.mjs';
import { createReport } from './lib/report.mjs';
import * as ui from './lib/theme.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [tier = 'quickjs', ...rest] = process.argv.slice(2);
const has = (f) => rest.includes(f) || rest.some((a) => a.startsWith(f + '='));
const arg = (name, dflt = null) => {
  const a = rest.find((x) => x.startsWith(`--${name}=`));
  return a ? a.substring(name.length + 3) : dflt;
};
const WIN = process.platform === 'win32';

const reportPath = (arg('report') ?? arg('markdown')) ? resolve(arg('report') ?? arg('markdown')) : null;
/** 子进程参数：把 --report 透传给 harness（它写自己那一段；两段在退出时统一落盘）。 */
// --report/--outfile 解析为**绝对路径**后透传：父进程 cwd 与子进程（cwd=仓库根）可能不同，
  // 直接用相对路径会让两段报告落到不同文件（曾导致 e2e 段落"消失"）。
  const childArgs = (args) => args.map((a) => {
    for (const flag of ['--report=', '--markdown=']) {
      if (a.startsWith(flag)) return '--report=' + (reportPath ?? resolve(a.substring(flag.length)));
    }
    if (a.startsWith('--outfile=')) return '--outfile=' + resolve(a.substring('--outfile='.length));
    return a;
  });
// 子进程（e2e）把内容写到临时文件（每次尝试覆盖），父进程退出时合成最终文件：
  // 这样重试不会在报告里留下失败尝试的残段，顺序也恒为 [tier][e2e]。
  const e2eReport = reportPath ? reportPath + '.e2e' : null;
  const report = createReport({
    reportPath,
    finalize: reportPath
      ? (body) => {
          const tail = existsSync(e2eReport) ? readFileSync(e2eReport, 'utf8') : '';
          writeFileSync(reportPath, body + tail);
          if (existsSync(e2eReport)) rmSync(e2eReport, { force: true });
        }
      : null,
  });
if (reportPath && has('--md-only')) { /* 保留位：纯 markdown 输出（当前仍同时写终端） */ }

const steps = { ok: 0, fail: 0 };
let firstFail = null; // 首个失败步骤的退出码：跑完全部步骤后再返回
const startedAt = Date.now();

function secs(from) {
  return `${((Date.now() - from) / 1000).toFixed(1)}s`;
}

function step(title, fn) {
  report.stepStart(title);
  const t0 = Date.now();
  const code = fn();
  if (code !== 0) {
    steps.fail++;
    report.stepFail(title, `exit ${code}`);
    report.hint(`${title} 失败——继续执行其余步骤（详情用 --details / --server-log）`);
    firstFail = firstFail ?? code;
    return;
  }
  steps.ok++;
  report.stepOk(title, secs(t0));
}

/** 运行子进程：markdown 模式下捕获输出并逐行转发（同时进终端与 markdown）。 */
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
  process.exit(2);
}

const sysInfo = await collectSystemInfo();
report.banner('test suite', `tier ${tier}`);
report.legend();
report.kvTable([
  ['层级', tier],
  ['根目录', ROOT],
  ['参数', rest.length ? rest.join(' ') : '(无)'],
  ['报告文件（跑完统一写入）', reportPath ?? '(仅终端)'],
  ['开始时间', new Date().toLocaleString('sv-SE')],
]);
report.section('system');
report.kvTable([
  ['cpu', sysInfo.cpu],
  ['ram', sysInfo.memory],
  ['os', `${sysInfo.os}  node ${sysInfo.node}`],
  ['java', sysInfo.java ? `${sysInfo.java.version} (${sysInfo.java.vendor})` : 'not found'],
]);

await fn(rest);
const code = firstFail ?? 0;
report.stepsSummary(`${tier} tier`, steps.ok, steps.fail, secs(startedAt));
process.exit(code);
