#!/usr/bin/env node
// Generate the reference-runtime capability matrix (docs/{cn,en}/specifications/capability-matrix.md)
// from the implementations + spec-tiers.json. Supports --check (used by tests/consistency.mjs).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE = resolve(HERE, '..');
const ROOT = resolve(SITE, '..');
const meta = JSON.parse(readFileSync(join(SITE, 'spec-tiers.json'), 'utf8'));
const supportPath = join(SITE, 'spec-support.json');
const support = existsSync(supportPath) ? JSON.parse(readFileSync(supportPath, 'utf8')) : { overrides: {} };
const OVERRIDES = support.overrides || {};
const TIERS = ['core', 'standard', 'extension'];

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const matchAll = (text, re) => [...text.matchAll(re)].map((m) => m[1]);
const uniq = (a) => [...new Set(a)];

const paperTasks = new Set(matchAll(read('yeow-runtime/jvm/paper/src/main/java/yeow/task/Tasks.java'), /case\s+"([^"]+)"\s*->/g));
const paperEvents = new Set(matchAll(read('yeow-runtime/jvm/paper/src/main/java/yeow/paper/EventBridge.java'), /EVENTS\.put\("([^"]+)"/g));

const foliaTasks = new Set(matchAll(read('yeow-runtime/jvm/folia/src/main/java/yeow/folia/FoliaTasks.java'), /case\s+"([^"]+)"\s*(?:,|->)/g).filter((t) => t.includes('.')));
const foliaEventText = read('yeow-runtime/jvm/folia/src/main/java/yeow/folia/FoliaEventBridge.java');
const foliaEvents = new Set(
  [...foliaEventText.matchAll(/case\s+([^:]*?)\s*->\s*pm\.registerEvent/g)]
    .flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])),
);

const nfTasks = new Set(matchAll(read('yeow-runtime/jvm/neoforge/common/src/main/java/yeow/neoforge/common/TaskTable.java'), /case\s+"([^"]+)"\s*->/g));
const nfEventText = read('yeow-runtime/jvm/neoforge/versions/_family26/src/main/java/yeow/neoforge/v26/V26Events.java');
const nfEvents = new Set(matchAll(nfEventText, /case\s+"([A-Za-z][A-Za-z0-9]*)"\s*->/g));
for (const m of nfEventText.matchAll(/TICK_DIFF_EVENTS\s*=\s*Set\.of\(([^)]*)\)/g)) {
  for (const k of matchAll(m[1], /"([A-Za-z][A-Za-z0-9]*)"/g)) nfEvents.add(k);
}
// Core-ish event keys that Paper/Folia only expose externally (serverCommand etc.) are covered above;
// no manual additions here: the matrix must reflect implementation registrations.

const platforms = {
  paper: { tasks: paperTasks, events: paperEvents },
  folia: { tasks: foliaTasks, events: foliaEvents },
  neoforge: { tasks: nfTasks, events: nfEvents },
};
const PLATFORM_NAMES = { paper: 'Paper', folia: 'Folia', neoforge: 'NeoForge' };
const MODULE_ORDER = ['server', 'player', 'world', 'entity', 'inventory', 'pdc', 'command', 'event', 'permission', 'block', 'material', 'scoreboard', 'bossbar', 'advancement', 'recipe', 'chunk'];

const tasks = Object.keys(meta.tasks);
const events = Object.keys(meta.events);
const eventTier = (k) => meta.events[k].tier;

function counts(name, kind) {
  const out = { core: 0, standard: 0, extension: 0 };
  const ids = kind === 'tasks' ? tasks : events;
  for (const id of ids) {
    const tier = kind === 'tasks' ? meta.tasks[id] : eventTier(id);
    if (platforms[name][kind].has(id)) out[tier]++;
  }
  return out;
}
function totals(kind) {
  const out = { core: 0, standard: 0, extension: 0 };
  for (const id of kind === 'tasks' ? tasks : events) {
    const tier = kind === 'tasks' ? meta.tasks[id] : eventTier(id);
    out[tier]++;
  }
  return out;
}

const L = {
  cn: {
    code: 'cn',
    file: 'yeow-doc-website/docs/cn/specifications/capability-matrix.md',
    title: '能力矩阵（参考运行时）',
    note:
      '> 本页由 `yeow-doc-website/scripts/spec-matrix.mjs` 从实现源码生成，**请勿手改**；修改实现后重新生成。\n> 档位定义见 [三档规范](tiers.md)；核心档全量清单见 [核心规范清单](core.md)。\n> 图例：✅ 完整实现（任务有对应 case / 事件有注册，且无声明限制）；≈ 已实现但存在已声明的近似（见 `spec-support.json` 与各平台文档，如 NeoForge 的 `COVERAGE.md`）；⬜ 未实现。汇总中 ≈ 计入「已实现」。',
    summary: '## 汇总',
    summaryHead: '| 平台 | 核心任务 | 标准任务 | 扩展任务 | 核心事件 | 标准事件 | 扩展事件 |',
    tasksHead: '## 任务',
    eventsHead: '## 事件',
    cols: ['任务', '档位', 'Paper', 'Folia', 'NeoForge'],
    eventCols: ['事件', '档位', 'Paper', 'Folia', 'NeoForge'],
    yes: '✅', no: '⬜',
    total: '总数',
    tier: { core: '核心', standard: '标准', extension: '扩展' },
  },
  en: {
    code: 'en',
    file: 'yeow-doc-website/docs/en/specifications/capability-matrix.md',
    title: 'Capability Matrix (Reference Runtimes)',
    note:
      '> Generated from implementation sources by `yeow-doc-website/scripts/spec-matrix.mjs`; **do not edit by hand**. Regenerate after changing implementations.\n> See [Three-Tier Specification](tiers.md) for tiers and the [Core Specification Checklist](core.md) for the full Core checklist.\n> Legend: ✅ fully implemented (task case / event registration present, no declared limitation); ≈ implemented with a declared approximation (see `spec-support.json` and platform docs such as NeoForge `COVERAGE.md`); ⬜ not implemented. The summary counts ≈ as implemented.',
    summary: '## Summary',
    summaryHead: '| Platform | Core tasks | Standard tasks | Extension tasks | Core events | Standard events | Extension events |',
    tasksHead: '## Tasks',
    eventsHead: '## Events',
    cols: ['Task', 'Tier', 'Paper', 'Folia', 'NeoForge'],
    eventCols: ['Event', 'Tier', 'Paper', 'Folia', 'NeoForge'],
    yes: '✅', no: '⬜',
    total: 'Total',
    tier: { core: 'Core', standard: 'Standard', extension: 'Extension' },
  },
};

function mark(platform, kind, id) {
  const override = OVERRIDES[platform]?.[kind]?.[id];
  if (override === 'none') return '⬜';
  if (!platforms[platform][kind].has(id)) return '⬜';
  return override === 'approx' ? '≈' : '✅';
}

function render(lang) {
  const out = [];
  out.push(`# ${lang.title}`, '', lang.note, '');
  out.push(lang.summary, '', lang.summaryHead, '| --- | --- | --- | --- | --- | --- | --- |');
  const tTot = totals('tasks');
  const eTot = totals('events');
  for (const p of Object.keys(platforms)) {
    const tc = counts(p, 'tasks');
    const ec = counts(p, 'events');
    out.push(`| ${PLATFORM_NAMES[p]} | ${tc.core}/${tTot.core} | ${tc.standard}/${tTot.standard} | ${tc.extension}/${tTot.extension} | ${ec.core}/${eTot.core} | ${ec.standard}/${eTot.standard} | ${ec.extension}/${eTot.extension} |`);
  }
  out.push('');
  out.push(lang.tasksHead, '');
  out.push(`| ${lang.cols.join(' | ')} |`, `| ${lang.cols.map(() => '---').join(' | ')} |`);
  for (const m of MODULE_ORDER) {
    const ids = tasks.filter((t) => t.startsWith(m + '.'));
    if (!ids.length) continue;
    for (const id of ids) {
      const row = [`\`${id}\``, lang.tier[meta.tasks[id]], ...Object.keys(platforms).map((p) => mark(p, 'tasks', id))];
      out.push(`| ${row.join(' | ')} |`);
    }
  }
  out.push('');
  out.push(lang.eventsHead, '');
  out.push(`| ${lang.eventCols.join(' | ')} |`, `| ${lang.eventCols.map(() => '---').join(' | ')} |`);
  for (const id of events) {
    const row = [`\`${id}\``, lang.tier[eventTier(id)], ...Object.keys(platforms).map((p) => mark(p, 'events', id))];
    out.push(`| ${row.join(' | ')} |`);
  }
  out.push('');
  return out.join('\n');
}

// Generation is Chinese-only by default: the English docs site is a **read-only archive**
// (no regular updates). Pass `--en` only when explicitly thawing/syncing English.
const WITH_EN = process.argv.includes('--en');
let failed = false;
if (process.argv.includes('--check')) {
  const drifted = [];
  for (const lang of Object.values(L)) {
    if (lang.code === 'en' && !WITH_EN) continue;
    const p = join(ROOT, lang.file);
    const expected = render(lang).replace(/\r\n/g, '\n');
    let actual = '';
    try { actual = readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); } catch { drifted.push(p + ' (missing)'); continue; }
    if (actual !== expected) drifted.push(p);
  }
  if (drifted.length) {
    failed = true;
    console.error('spec-matrix: docs out of date:');
    for (const p of drifted) console.error('  ' + p.replace(ROOT + '/', '').replace(ROOT + '\\', ''));
    console.error('run: node yeow-doc-website/scripts/spec-matrix.mjs');
  } else console.log('spec-matrix: up to date');
} else {
  for (const lang of Object.values(L)) {
    if (lang.code === 'en' && !WITH_EN) continue;
    writeFileSync(join(ROOT, lang.file), render(lang).replace(/\r\n/g, '\n'));
  }
  console.log(`spec-matrix: wrote capability-matrix.md (${WITH_EN ? 'cn + en' : 'cn only'})`);
  for (const [name, p] of Object.entries(platforms)) {
    const tc = counts(name, 'tasks'); const ec = counts(name, 'events');
    console.log(`  ${name}: tasks ${tc.core}/${tc.standard}/${tc.extension} events ${ec.core}/${ec.standard}/${ec.extension}`);
  }
}
process.exit(failed ? 1 : 0);
