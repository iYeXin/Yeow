#!/usr/bin/env node
// Generate per-platform capability snapshots (embedded in each runtime jar as
// resources/yeow/spec-capabilities.json) and the Core id lists used by yeow-api's legacy fallback.
//
// Inputs: yeow-doc-website/spec-tiers.json (tier metadata)
//         yeow-doc-website/spec-support.json (declared approx/none overrides)
//         implementation sources (task cases / event registrations)
// Usage: node yeow-runtime/spec-capabilities.mjs [--check]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const matchAll = (text, re) => [...text.matchAll(re)].map((m) => m[1]);
const uniq = (a) => [...new Set(a)];

const meta = JSON.parse(read('yeow-doc-website/spec-tiers.json'));
const support = JSON.parse(read('yeow-doc-website/spec-support.json'));
const OVERRIDES = support.overrides || {};
const TIERS = ['core', 'standard', 'extension'];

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

const platforms = {
  paper: { tasks: paperTasks, events: paperEvents, file: 'yeow-runtime/jvm/paper/src/main/resources/yeow/spec-capabilities.json' },
  folia: { tasks: foliaTasks, events: foliaEvents, file: 'yeow-runtime/jvm/folia/src/main/resources/yeow/spec-capabilities.json' },
  neoforge: { tasks: nfTasks, events: nfEvents, file: 'yeow-runtime/jvm/neoforge/common/src/main/resources/yeow/spec-capabilities.json' },
};

const ALL_SECTIONS = ['tasks', 'events', 'text', 'formats', 'values'];
const taskTier = (id) => meta.tasks[id];
const eventTier = (id) => meta.events[id].tier;
const EXTRA_SECTIONS = ['text', 'formats', 'values'];

function supportOf(name, kind, id) {
  const override = OVERRIDES[name]?.[kind]?.[id];
  if (override === 'none') return 'none';
  // tasks/events 还要求实现侧存在（case/注册）；text/formats/values 没有实现扫描，默认 full + 覆盖表声明缺口。
  if ((kind === 'tasks' || kind === 'events') && !platforms[name][kind].has(id)) return 'none';
  return override === 'approx' ? 'approx' : 'full';
}

function tierOf(kind, id) {
  if (kind === 'tasks') return taskTier(id);
  if (kind === 'events') return eventTier(id);
  return meta[kind][id];
}

function build(name) {
  const capabilities = {};
  for (const kind of ALL_SECTIONS) {
    const m = {};
    for (const id of Object.keys(kind === 'tasks' || kind === 'events' ? meta[kind] : meta[kind])) {
      const s = supportOf(name, kind, id);
      if (s !== 'none') m[id] = s;
    }
    capabilities[kind] = m;
  }
  const all = (kind, tier) => Object.keys(meta[kind])
    .filter((id) => tierOf(kind, id) === tier)
    .every((id) => supportOf(name, kind, id) !== 'none');
  let level;
  if (ALL_SECTIONS.some((k) => !all(k, 'core'))) level = 'none';
  else if (ALL_SECTIONS.some((k) => !all(k, 'standard'))) level = 'core';
  else if (ALL_SECTIONS.some((k) => !all(k, 'extension'))) level = 'standard';
  else level = 'extension';
  return { level, capabilities };
}

const outputs = new Map();
for (const [name, p] of Object.entries(platforms)) {
  outputs.set(p.file, JSON.stringify(build(name), null, 2) + '\n');
}
const coreTasks = Object.keys(meta.tasks).filter((id) => taskTier(id) === 'core');
const coreEvents = Object.keys(meta.events).filter((id) => eventTier(id) === 'core');
const coreSection = (section) => Object.keys(meta[section]).filter((id) => meta[section][id] === 'core');
const coreTs = `// 由 yeow-runtime/spec-capabilities.mjs 从 yeow-doc-website/spec-tiers.json 生成，请勿手改。
// 供 yeow-api 的 supports() 在旧运行时（未注入 spec/capabilities）时按 Core-only 兜底。
export const CORE_TASKS: readonly string[] = ${JSON.stringify(coreTasks)};
export const CORE_EVENTS: readonly string[] = ${JSON.stringify(coreEvents)};
export const CORE_TEXT: readonly string[] = ${JSON.stringify(coreSection('text'))};
export const CORE_FORMATS: readonly string[] = ${JSON.stringify(coreSection('formats'))};
export const CORE_VALUES: readonly string[] = ${JSON.stringify(coreSection('values'))};
`;
outputs.set('yeow-api/src/spec-core.ts', coreTs);

let failed = false;
if (process.argv.includes('--check')) {
  const drifted = [];
  for (const [rel, expected] of outputs) {
    const p = join(ROOT, rel);
    if (!existsSync(p)) { drifted.push(rel + ' (missing)'); continue; }
    if (readFileSync(p, 'utf8').replace(/\r\n/g, '\n') !== expected.replace(/\r\n/g, '\n')) drifted.push(rel);
  }
  if (drifted.length) {
    failed = true;
    console.error('spec-capabilities: generated files are out of date:');
    for (const p of drifted) console.error('  ' + p);
    console.error('run: node yeow-runtime/spec-capabilities.mjs');
  } else console.log(`spec-capabilities: up to date (${outputs.size} files)`);
} else {
  for (const [rel, content] of outputs) {
    const p = join(ROOT, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content.replace(/\r\n/g, '\n'));
  }
  console.log(`spec-capabilities: wrote ${outputs.size} files`);
  for (const name of Object.keys(platforms)) {
    const b = build(name);
    const count = (m) => Object.values(m).reduce((a, s) => { a[s] = (a[s] || 0) + 1; return a; }, {});
    console.log(`  ${name}: level=${b.level} tasks=${JSON.stringify(count(b.capabilities.tasks))} events=${JSON.stringify(count(b.capabilities.events))} text=${JSON.stringify(count(b.capabilities.text))} formats=${JSON.stringify(count(b.capabilities.formats))} values=${JSON.stringify(count(b.capabilities.values))}`);
  }
}
process.exit(failed ? 1 : 0);
