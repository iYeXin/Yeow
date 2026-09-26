#!/usr/bin/env node
// 版本矩阵报告聚合：把"每版本一份报告"（`<prefix>.<mc>.<platform>.md`）汇总为
//   ① 版本 × 平台 × 结果表（通过/失败计数 + 主要失败项）
//   ② 失败项 × 出现版本 的反向索引（用于判断"是某个平台的普遍问题还是个别版本"）
//
// ⚠️ 陈旧报告会污染结论：本脚本按**前缀**聚合目录里所有匹配文件。若反复用同一个前缀
//   （如固定 --report=.work/matrix.md），旧运行的结果会与新结果混在一起，被误当成"本次矩阵结果"。
//   因此：**每次运行使用唯一前缀**（例如 --report=.work/2026-09-26-matrix.md），或先清理旧报告；
//   脚本会打印每份报告的 mtime，并对"最新与最旧相差 > 2 小时"给出显式告警（可用 --max-age-min 过滤）。
//
// 用法：
//   node tests/e2e/matrix-report.mjs                       # 默认扫 tests/e2e/.work/matrix.*.md
//   node tests/e2e/matrix-report.mjs --prefix=matrix3
//   node tests/e2e/matrix-report.mjs --out=tests/e2e/.work/matrix-summary.md
//
// 命名约定来源：`tests/run.mjs --mc-versions=…` 为每个版本生成 `<report 去掉 .md>.<mc>.<platform>.md`
// （注意 mc 本身含点，如 `1.18.2`，因此从**末尾**解析 platform、再用剩余部分拼回 mc）。
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const arg = (name, dflt = null) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.substring(name.length + 3) : dflt;
};
const dir = arg('dir', 'tests/e2e/.work');
const prefix = arg('prefix', 'matrix');
const out = arg('out', null);
const maxAgeMin = Number(arg('max-age-min', '0')) || 0; // >0 时忽略更旧的报告

if (!existsSync(dir)) {
  console.error(`目录不存在：${dir}`);
  process.exit(2);
}

// 只认"版本报告"：<prefix>.<mc>.<platform>.md；排除父级汇总报告（<prefix>.md / <prefix>2.md 之类）
const PLATFORMS = new Set(['paper', 'folia']);
const files = readdirSync(dir)
  .filter((f) => f.startsWith(prefix + '.') && f.endsWith('.md'))
  .filter((f) => {
    const rest = f.slice(prefix.length + 1, -'.md'.length);
    const parts = rest.split('.');
    return parts.length >= 2 && PLATFORMS.has(parts[parts.length - 1]);
  })
  .sort();
if (files.length === 0) {
  console.error(`没有匹配的报告：${dir}/${prefix}.*.md`);
  process.exit(2);
}

// 采集 mtime：陈旧报告会污染结论，必须可见
const nowMs = Date.now();
const sources = files.map((f) => ({ f, mtimeMs: statSync(join(dir, f)).mtimeMs }))
  .filter((e) => maxAgeMin <= 0 || (nowMs - e.mtimeMs) <= maxAgeMin * 60_000);
if (sources.length === 0) {
  console.error(`全部报告都已被 --max-age-min=${maxAgeMin} 过滤掉`);
  process.exit(2);
}
const mtimes = sources.map((e) => e.mtimeMs);
const spreadH = (Math.max(...mtimes) - Math.min(...mtimes)) / 3_600_000;
if (spreadH > 2) {
  console.error(`⚠️ 被聚合的报告时间跨度 ${spreadH.toFixed(1)} 小时（> 2h）：可能混入了陈旧报告——` +
    '建议每次运行使用唯一前缀（如 --report=.work/<日期>-matrix.md）或先清理旧报告');
}

const rows = [];
const byCheck = new Map();
for (const { f, mtimeMs } of sources) {
  const text = readFileSync(join(dir, f), 'utf8');
  // <prefix>.<mc 可含点>.<platform>.md —— 从末尾剥 platform，再拼回 mc
  const rest = f.slice(prefix.length + 1, -'.md'.length);
  const parts = rest.split('.');
  const platform = parts.pop();
  const mc = parts.join('.');

  const fails = [...text.matchAll(/^\| ❌ \| ([^|]+) \| (.*) \|$/gm)].map((m) => [m[1].trim(), m[2].trim()]);
  const sum = text.match(/\*\*(✅|❌) e2e · \w+ — ([^*]+)\*\*/);
  const hint = (text.match(/^> ⚠️ (.+)$/m) ?? [])[1] ?? '';
  rows.push({
    mc,
    platform,
    status: sum ? sum[1] : '⚠️',
    counts: sum ? sum[2].trim() : hint.trim() || '未收到上报',
    fails,
  });
  for (const [name] of fails) byCheck.set(name, [...(byCheck.get(name) ?? []), `${mc}.${platform}`]);
}

const cmp = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
rows.sort((a, b) => cmp(a.mc, b.mc) || a.platform.localeCompare(b.platform));

const lines = [];
lines.push('## 版本矩阵结果', '');
lines.push('| Minecraft | 平台 | 结果 | 计数 | 失败项 |', '| --- | --- | :--: | --- | --- |');
for (const r of rows) {
  const icon = r.status === '✅' ? '✅ 全绿' : r.status === '❌' ? '❌ 有失败' : '⚠️ 未上报';
  const list = r.fails.slice(0, 6).map((x) => x[0]).join(', ');
  const more = r.fails.length > 6 ? ` …(+${r.fails.length - 6})` : '';
  lines.push(`| ${r.mc} | ${r.platform} | ${icon} | ${r.counts} | ${list}${more} |`);
}

const green = rows.filter((r) => r.status === '✅').length;
const red = rows.filter((r) => r.status === '❌').length;
const unknown = rows.length - green - red;
lines.push('', '### 来源报告（mtime）', '');
for (const e of sources) lines.push(`- \`${e.f}\` — ${new Date(e.mtimeMs).toLocaleString('sv-SE')}`);
lines.push('', `报告时间跨度 **${spreadH.toFixed(2)} 小时**${spreadH > 2 ? ' ⚠️ 可能混入陈旧报告' : ''}`, '');
lines.push(`合计 **${rows.length}** 格：✅ 全绿 **${green}** · ❌ 有失败 **${red}** · ⚠️ 未上报/未运行 **${unknown}**`, '');

if (byCheck.size > 0) {
  lines.push('### 失败项 × 出现版本', '');
  lines.push('| 失败项 | 覆盖 | 版本 |', '| --- | --: | --- |');
  for (const [name, vers] of [...byCheck.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    lines.push(`| ${name} | ${vers.length} | ${vers.join(' ')} |`);
  }
  lines.push('');
}

const md = lines.join('\n');
if (out) {
  writeFileSync(out, md + '\n');
  console.error(`已写入 ${out}`);
}
process.stdout.write(md);
