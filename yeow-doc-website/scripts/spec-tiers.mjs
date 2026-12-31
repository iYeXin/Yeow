#!/usr/bin/env node
// Generate/check the tier labels in the docs from yeow-doc-website/spec-tiers.json.
//
// What it maintains (all generated, never hand-edit):
//   - a "tier quick list" block near the top of every task/event module page (task/*.md, event/*.md)
//   - summary blocks on task/index.md and event/index.md
//   - specifications/core.md (cn + en): the full Core conformance checklist
//
// Usage:
//   node yeow-doc-website/scripts/spec-tiers.mjs                # write generated Chinese blocks/pages
//   node yeow-doc-website/scripts/spec-tiers.mjs --check        # verify generated Chinese content is in sync
//   node yeow-doc-website/scripts/spec-tiers.mjs --en [--check] # also generate/check English (site is frozen; opt-in only)
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE = resolve(HERE, '..');
const META_PATH = join(SITE, 'spec-tiers.json');
const DOCS = join(SITE, 'docs');

const meta = JSON.parse(readFileSync(META_PATH, 'utf8'));
const TASKS = meta.tasks;
const EVENTS = Object.fromEntries(Object.entries(meta.events).map(([k, v]) => [k, v.tier]));
const TIERS = ['core', 'standard', 'extension'];
const TIER_SET = new Set(TIERS);

function assertTiers(obj, name, get = (v) => v) {
  for (const [k, v] of Object.entries(obj)) {
    const t = get(v);
    if (!TIER_SET.has(t)) throw new Error(`${name}.${k}: invalid tier "${t}"`);
  }
}
assertTiers(TASKS, 'tasks');
assertTiers(EVENTS, 'events');
assertTiers(meta.values, 'values');
assertTiers(meta.text, 'text');
assertTiers(meta.formats, 'formats');

const START = '<!-- spec-tiers:start -->';
const END = '<!-- spec-tiers:end -->';

const MODULE_ORDER = [
  'server', 'player', 'world', 'entity', 'inventory', 'pdc', 'command', 'event', 'permission',
  'block', 'material', 'scoreboard', 'bossbar', 'advancement', 'recipe', 'chunk',
];

const L = {
  cn: {
    code: 'cn',
    specDir: join(DOCS, 'cn', 'specifications'),
    tierNames: { core: '核心', standard: '标准', extension: '扩展' },
    quick: '档位速查',
    summary:
      '> **档位摘要**：任务条目 %TOTAL% 条（含控制帧及参考实现独有条目）：核心 %CORE% / 标准 %STD% / 扩展 %EXT%。各模块页顶部有「档位速查」；核心全量清单见 [core.md](../core.md)。',
    eventsSummary:
      '> **档位速查**：核心 — %CORE%；标准 — %STD%；扩展 — %EXT%。逐项字段见下表；核心全量清单见 [core.md](../core.md)。',
    listSep: '、',
    block(heading, parts) {
      return `${START}\n> **${heading}**：${parts.join('；')}\n${END}`;
    },
    coreHeading: '核心规范清单（Core）',
    coreNote:
      '> 本页由 `yeow-doc-website/scripts/spec-tiers.mjs` 从 `spec-tiers.json` 生成，**请勿手改**；分档调整请编辑元数据后重新生成。\n> 核心档定义见 [三档规范](tiers.md)。',
    tasksHeading: '核心任务',
    eventsHeading: '核心事件',
    valuesHeading: '核心值域',
    textHeading: '核心文本特性',
    formatsHeading: '核心格式',
    moduleCol: '模块',
    taskCol: '任务',
    empty: '（无）',
  },
  en: {
    code: 'en',
    specDir: join(DOCS, 'en', 'specifications'),
    tierNames: { core: 'Core', standard: 'Standard', extension: 'Extension' },
    quick: 'Tiers',
    summary:
      '> **Tier summary**: %TOTAL% task entries (including control frames and reference-only entries): Core %CORE% / Standard %STD% / Extension %EXT%. Each module page starts with a "Tiers" quick list; see [core.md](../core.md) for the full Core checklist.',
    eventsSummary:
      '> **Tiers**: Core — %CORE%; Standard — %STD%; Extension — %EXT%. Per-event fields are in the table below; see [core.md](../core.md) for the full Core checklist.',
    listSep: ', ',
    block(heading, parts) {
      return `${START}\n> **${heading}**: ${parts.join('; ')}\n${END}`;
    },
    coreHeading: 'Core Specification Checklist (Core)',
    coreNote:
      '> This page is generated from `spec-tiers.json` by `yeow-doc-website/scripts/spec-tiers.mjs`; **do not edit by hand**. To change a tier, edit the metadata and regenerate.\n> See [Three-Tier Specification](tiers.md) for the tier definitions.',
    tasksHeading: 'Core tasks',
    eventsHeading: 'Core events',
    valuesHeading: 'Core value domains',
    textHeading: 'Core text features',
    formatsHeading: 'Core formats',
    moduleCol: 'Module',
    taskCol: 'Tasks',
    empty: '(none)',
  },
};

const byTier = (items, getTier) => {
  const out = { core: [], standard: [], extension: [] };
  for (const item of items) out[getTier(item)].push(item);
  return out;
};

function tick(ids, sep) {
  return ids.map((id) => `\`${id}\``).join(sep);
}

function quickBlock(lang, tiered, sep, heading) {
  const parts = [];
  for (const t of TIERS) {
    if (!tiered[t].length) continue;
    parts.push(`${lang.tierNames[t]} — ${tick(tiered[t], sep)}`);
  }
  return lang.block(heading, parts);
}

function upsertBlock(text, block) {
  const s = text.indexOf(START);
  if (s >= 0) {
    const e = text.indexOf(END, s);
    if (e >= 0) return text.slice(0, s) + block + text.slice(e + END.length);
  }
  const nl = text.indexOf('\n');
  if (nl < 0) return text + '\n\n' + block + '\n';
  return text.slice(0, nl + 1) + '\n' + block + '\n' + text.slice(nl + 1);
}

function containedIds(text, ids) {
  return ids.filter((id) => text.includes('`' + id + '`'));
}

/** Ids *defined* in a page: `### \`id\`` heading or a table row whose first cell is \`id\`. */
function ownedIds(text, ids) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const out = [];
  for (const id of ids) {
    const e = esc(id);
    if (
      new RegExp('(?:^|\\n)#{2,4}\\s*`' + e + '`\\s*(?:\\n|$)').test(text) ||
      new RegExp('(?:^|\\n)\\|\\s*`' + e + '`\\s*\\|').test(text)
    ) {
      out.push(id);
    }
  }
  return out;
}

function taskModuleCounts() {
  const sorted = Object.keys(TASKS);
  const mods = MODULE_ORDER.filter((m) => sorted.some((t) => t.startsWith(m + '.')));
  return mods.map((m) => {
    const ids = sorted.filter((t) => t.startsWith(m + '.'));
    const t = byTier(ids, (id) => TASKS[id]);
    return { module: m, text: `${m} ${t.core.length}/${t.standard.length}/${t.extension.length}` };
  });
}

function corePage(lang) {
  const lines = [];
  lines.push(`# ${lang.coreHeading}`, '', lang.coreNote, '');
  const coreTasks = Object.keys(TASKS).filter((id) => TASKS[id] === 'core');
  lines.push(`## ${lang.tasksHeading} (${coreTasks.length})`);
  lines.push('');
  lines.push(`| ${lang.moduleCol} | ${lang.taskCol} |`);
  lines.push('| --- | --- |');
  for (const m of MODULE_ORDER) {
    const ids = coreTasks.filter((id) => id.startsWith(m + '.'));
    if (!ids.length) continue;
    lines.push(`| ${m} | ${tick(ids, lang.listSep)} |`);
  }
  lines.push('');
  const coreEvents = Object.keys(EVENTS).filter((k) => EVENTS[k] === 'core');
  lines.push(`## ${lang.eventsHeading} (${coreEvents.length})`);
  lines.push('');
  lines.push(tick(coreEvents, lang.listSep));
  lines.push('');
  for (const [key, heading] of [['values', lang.valuesHeading], ['text', lang.textHeading], ['formats', lang.formatsHeading]]) {
    const ids = Object.keys(meta[key]).filter((k) => meta[key][k] === 'core');
    lines.push(`## ${heading} (${ids.length})`);
    lines.push('');
    lines.push(tick(ids, lang.listSep));
    lines.push('');
  }
  return lines.join('\n');
}

function countTiers() {
  const c = { core: 0, standard: 0, extension: 0 };
  for (const t of Object.values(TASKS)) c[t]++;
  return c;
}

const targets = new Map(); // path -> expected content

// 英文文档站已进入**只读冻结**状态（不再常规更新）：默认只生成/校验中文文档。
// 仅在明确决定解冻并同步英文时传 `--en`（配合 `--check` 使用 `--en --check`）。
const WITH_EN = process.argv.includes('--en');

/** 核心运行时之外的兼容性说明页里的「三档速查」表（按模块计数 + 事件计数）。 */
function overviewBlock(lang) {
  const head = lang.code === 'cn'
    ? ['模块', '核心', '标准', '扩展']
    : ['Module', 'Core', 'Standard', 'Extension'];
  const rows = [];
  for (const m of MODULE_ORDER) {
    const ids = Object.keys(TASKS).filter((id) => id.startsWith(m + '.'));
    if (!ids.length) continue;
    const c = { core: 0, standard: 0, extension: 0 };
    for (const id of ids) c[TASKS[id]]++;
    rows.push(`| \`${m}\` | ${c.core} | ${c.standard} | ${c.extension} |`);
  }
  const ec = { core: 0, standard: 0, extension: 0 };
  for (const v of Object.values(EVENTS)) ec[v]++;
  rows.push(`| ${lang.code === 'cn' ? '事件（事件名）' : 'Events (event names)'} | ${ec.core} | ${ec.standard} | ${ec.extension} |`);
  const lines = [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows,
  ];
  const note = lang.code === 'cn'
    ? '（各单元格为条目数；逐项清单见 [核心规范清单](../specifications/core.md) 与 [能力矩阵](../specifications/capability-matrix.md)。）'
    : '(Cells are item counts; per-item lists are in the [Core Specification Checklist](../specifications/core.md) and the [capability matrix](../specifications/capability-matrix.md).)';
  return lines.join('\n') + '\n\n' + note;
}

const OVERVIEW_START = '<!-- spec-tier-overview:start -->';
const OVERVIEW_END = '<!-- spec-tier-overview:end -->';

for (const lang of Object.values(L)) {
  if (lang.code === 'en' && !WITH_EN) continue;
  const taskDir = join(lang.specDir, 'task');
  const eventDir = join(lang.specDir, 'event');
  const counts = countTiers();

  for (const f of readdirSync(taskDir).filter((n) => n.endsWith('.md'))) {
    const p = join(taskDir, f);
    const text = readFileSync(p, 'utf8');
    let block;
    if (f === 'index.md') {
      const mods = taskModuleCounts().map((m) => m.text).join(' · ');
      block =
        `${START}\n${lang.summary
          .replace('%TOTAL%', Object.keys(TASKS).length)
          .replace('%CORE%', counts.core)
          .replace('%STD%', counts.standard)
          .replace('%EXT%', counts.extension)}\n> ${mods}\n${END}`;
    } else {
      const ids = ownedIds(text, Object.keys(TASKS));
      if (!ids.length) continue;
      const tiered = byTier(ids, (id) => TASKS[id]);
      block = quickBlock(lang, tiered, lang.listSep, lang.quick);
    }
    targets.set(p, upsertBlock(text, block));
  }

  for (const f of readdirSync(eventDir).filter((n) => n.endsWith('.md'))) {
    const p = join(eventDir, f);
    const text = readFileSync(p, 'utf8');
    let block;
    if (f === 'index.md') {
      const tiered = byTier(Object.keys(EVENTS), (k) => EVENTS[k]);
      block =
        `${START}\n${lang.eventsSummary
          .replace('%CORE%', tiered.core.map((k) => '`' + k + '`').join(lang.listSep))
          .replace('%STD%', tiered.standard.map((k) => '`' + k + '`').join(lang.listSep))
          .replace('%EXT%', tiered.extension.map((k) => '`' + k + '`').join(lang.listSep))}\n${END}`;
    } else {
      const ids = ownedIds(text, Object.keys(EVENTS));
      if (!ids.length) continue;
      const tiered = byTier(ids, (k) => EVENTS[k]);
      block = quickBlock(lang, tiered, lang.listSep, lang.quick);
    }
    targets.set(p, upsertBlock(text, block));
  }

  targets.set(join(lang.specDir, 'core.md'), corePage(lang));

  // 插件开发者兼容性页里的生成式速查表（仅替换标记之间的内容；两侧语言各自维护）
  const compatPath = join(DOCS, lang.code, 'api', 'compatibility.md');
  if (existsSync(compatPath)) {
    const ctext = readFileSync(compatPath, 'utf8');
    const s = ctext.indexOf(OVERVIEW_START);
    const e = ctext.indexOf(OVERVIEW_END, s);
    if (s >= 0 && e >= 0) {
      const block = `${OVERVIEW_START}\n${overviewBlock(lang)}\n${OVERVIEW_END}`;
      targets.set(compatPath, ctext.slice(0, s) + block + ctext.slice(e + OVERVIEW_END.length));
    }
  }
}

let failed = false;
if (process.argv.includes('--check')) {
  const drifted = [];
  for (const [p, expected] of targets) {
    if (!existsSync(p)) { drifted.push(`${p} (missing)`); continue; }
    const actual = readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
    if (actual !== expected.replace(/\r\n/g, '\n')) drifted.push(p);
  }
  if (drifted.length) {
    failed = true;
    console.error('spec-tiers: generated docs are out of date:');
    for (const p of drifted) console.error('  ' + p.replace(SITE + '/', '').replace(SITE + '\\', ''));
    console.error('run: node yeow-doc-website/scripts/spec-tiers.mjs');
  } else {
    console.log(`spec-tiers: up to date (${targets.size} generated files/blocks)`);
  }
} else {
  for (const [p, content] of targets) {
    const dir = dirname(p);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    // normalize to LF like the rest of the repo docs
    writeFileSync(p, content.replace(/\r\n/g, '\n'));
  }
  console.log(`spec-tiers: wrote ${targets.size} files/blocks from spec-tiers.json`);
}
process.exit(failed ? 1 : 0);
