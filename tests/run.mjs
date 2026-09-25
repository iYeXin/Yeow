#!/usr/bin/env node
// Yeow 统一测试入口。
//   node tests/run.mjs quickjs [--build] [--filter=...] [--json=...] [--api]
//   node tests/run.mjs full     [--only=...] [--suite=...] [--no-block-bench] ...
//   node tests/run.mjs full-folia [...]
//
// quickjs：离线快速 —— QuickJS 桥测试组件 + runtime JUnit（maven）；--api 追加 yeow-api 类型检查。
// full   ：实机 Paper（缓存 jar）+ 测试插件 + 假客户端协同 + 断言；full-folia 复用同一套件切 Folia 适配器。
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectSystemInfo, formatSystemInfo } from './lib/systeminfo.mjs';
import * as ui from './lib/theme.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [tier = 'quickjs', ...rest] = process.argv.slice(2);
const has = (f) => rest.includes(f) || rest.some((a) => a.startsWith(f + '='));
const WIN = process.platform === 'win32';

const steps = { ok: 0, fail: 0 };
const startedAt = Date.now();

function secs(from) {
  return `${((Date.now() - from) / 1000).toFixed(1)}s`;
}

function step(title, fn) {
  console.log(ui.stepStart(title));
  const t0 = Date.now();
  const code = fn();
  if (code !== 0) {
    steps.fail++;
    console.log(ui.stepFail(title, `exit ${code}`));
    console.log(ui.hint(`已中止：${title} 失败（可用 --server-log / --outfile 查看细节）`));
    console.log(ui.stepsSummary(`${tier} tier`, steps.ok, steps.fail, secs(startedAt)));
    process.exit(code);
  }
  steps.ok++;
  console.log(ui.stepOk(title, secs(t0)));
}

function nodeScript(rel, args) {
  const r = spawnSync(process.execPath, [resolve(ROOT, rel), ...args], { cwd: ROOT, stdio: 'inherit', shell: false });
  return r.status ?? 1;
}

function sh(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: WIN });
  return r.status ?? 1;
}

/** quickjs 层：桥测试组件 + runtime JUnit（+ 可选 yeow-api 类型检查）。 */
async function runQuickjs(args) {
  const quickjsArgs = args.filter((a) => a !== '--api');
  step('quickjs bridge tests', () => nodeScript('tests/quickjs/build.mjs', quickjsArgs));
  step('runtime JUnit (maven)', () => sh('mvn', ['-q', 'test'], join(ROOT, 'yeow-runtime', 'jvm')));
  if (has('--api')) {
    step('yeow-api typecheck (tsc)', () =>
      sh('npx', ['--yes', 'typescript@5', 'tsc', '-p', 'yeow-api'], ROOT));
  }
  return 0;
}

async function runFull(args) {
  step('paper e2e', () => nodeScript('tests/e2e/harness.mjs', args));
  return 0;
}

async function runFullFolia(args) {
  step('folia e2e', () => nodeScript('tests/e2e/harness.mjs', ['--platform=folia', ...args]));
  return 0;
}

const tiers = { quickjs: runQuickjs, full: runFull, 'full-folia': runFullFolia };
const fn = tiers[tier];
if (!fn) {
  // `simple` 是 quickjs 层的旧名（2026-09-25 改名）
  const hint = tier === 'simple' ? '（simple 已更名为 quickjs）' : '';
  console.log(ui.banner('test suite'));
  console.log(ui.hint(`unknown tier: ${ui.color.red(tier)}${hint} — expected: quickjs | full | full-folia`));
  process.exit(2);
}

console.log(ui.banner('test suite', `tier ${ui.color.bold(tier)}`));
console.log(ui.kv('root', ui.color.dim(ROOT)));
console.log(ui.kv('args', rest.length ? rest.join(' ') : ui.color.dim('(none)')));
console.log(ui.section('system'));
console.log(formatSystemInfo(await collectSystemInfo()));

const code = await fn(rest);
console.log(ui.stepsSummary(`${tier} tier`, steps.ok, steps.fail, secs(startedAt)));
process.exit(code);
