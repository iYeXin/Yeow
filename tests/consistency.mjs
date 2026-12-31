#!/usr/bin/env node
// 跨语言「单一事实来源」一致性校验（纯 Node、零依赖；纳入 quickjs 层，见 tests/run.mjs）。
//
// 本仓库有多处**必须手工保持一致**的声明，此前没有任何自动校验——AGENTS.md 把它们写成硬性
// 约定（"改一处必须顾及另一处"），却只能靠人记。本脚本把这些约定固化为断言：
//
//   1. 事件键：Paper `EventBridge.EVENTS` ↔ Folia 注册 switch ↔ `yeow-api` 的 `EventMap`
//   2. 任务类型：Paper `Tasks.execute` ↔ Folia 任务 switch ↔ `yeow-api` 调用的任务类型
//   3. 可回写字段（mods）：Paper `applyMods` ↔ Folia `applyMods` ↔ 文档中的"支持回写的字段"表
//   4. 版本同构：pom / 两个 package.json / 模板依赖范围 / 桥 CHANGELOG / 三个资产 jar 名 / 构建脚本引用
//
// 退出码：0 全绿；1 存在不一致（打印缺失与多出的键，便于直接定位）。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const uniq = (a) => [...new Set(a)];
const matchAll = (text, re, group = 1) => uniq([...text.matchAll(re)].map((m) => m[group]));
const sorted = (a) => [...a].sort();
const diff = (a, b) => sorted(a).filter((x) => !sorted(b).includes(x));
const eq = (a, b) => diff(a, b).length === 0 && diff(b, a).length === 0;
const list = (a) => (a.length ? a.join(', ') : '(none)');

let failures = 0;

function ok(name, detail = '') {
  console.log(`  \u2714 ${name}${detail ? '  ' + detail : ''}`);
}
function bad(name, detail) {
  failures++;
  console.log(`  \u2718 ${name}`);
  for (const line of String(detail).split('\n')) console.log(`      ${line}`);
}

/** 两个键集合必须完全相同（可声明允许的单侧例外，例外自身也要精确匹配）。 */
function sameSet(name, labelA, a, labelB, b, { allowOnlyInA = [], allowOnlyInB = [] } = {}) {
  const onlyA = diff(a, b);
  const onlyB = diff(b, a);
  const unexpectedA = diff(onlyA, allowOnlyInA);
  const unexpectedB = diff(onlyB, allowOnlyInB);
  const missingAllowed = diff(allowOnlyInA, onlyA);
  const extraAllowed = diff(allowOnlyInB, onlyB);

  const problems = [];
  if (unexpectedA.length) problems.push(`只在 ${labelA}（缺于 ${labelB}）: ${list(unexpectedA)}`);
  if (unexpectedB.length) problems.push(`只在 ${labelB}（缺于 ${labelA}）: ${list(unexpectedB)}`);
  // 白名单必须精确：条目不再需要时也要删掉，否则会掩盖后续的真实漂移
  if (missingAllowed.length) problems.push(`白名单已失效（${labelA} 侧现已存在）: ${list(missingAllowed)}——请从白名单移除`);
  if (extraAllowed.length) problems.push(`白名单已失效（${labelB} 侧现已存在）: ${list(extraAllowed)}——请从白名单移除`);

  if (problems.length) bad(name, problems.join('\n'));
  else ok(name, `${a.length} keys${allowOnlyInA.length || allowOnlyInB.length ? ` (+${allowOnlyInA.length + allowOnlyInB.length} declared exception)` : ''}`);
}

// ─────────────────────────────────────────────────────────────────────
console.log('\n\u25b8 consistency · event keys');
// ─────────────────────────────────────────────────────────────────────
const paperEB = read('yeow-runtime/jvm/paper/src/main/java/yeow/paper/EventBridge.java');
const foliaEB = read('yeow-runtime/jvm/folia/src/main/java/yeow/folia/FoliaEventBridge.java');
const apiEventTs = read('yeow-api/src/event.ts');

const paperEvents = matchAll(paperEB, /EVENTS\.put\("([^"]+)"/g);
// Folia 用 switch 注册（可能一条 case 声明多个键，如死亡事件合并注册）
const foliaEvents = uniq(
  [...foliaEB.matchAll(/case\s+([^:]*?)\s*->\s*pm\.registerEvent/g)]
    .flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])),
);
// EventMap 是 `type EventMap = { key: XxxEvent; ... }`
const eventMapBlock = apiEventTs.slice(apiEventTs.indexOf('type EventMap = {'));
const apiEvents = matchAll(eventMapBlock.slice(0, eventMapBlock.indexOf('\n};') + 3), /^\s{2}([A-Za-z][A-Za-z0-9]*)\??:/gm);

// 权限检查（permissionCheck）已从事件体系抽离为独立的请求/响应 API（onPermissionCheck），
// 不再是 "API 有、Java 没有" 的事件键——白名单因此为空。
const API_ONLY_EVENTS = [];
sameSet('事件键 Paper ↔ Folia', 'Paper', paperEvents, 'Folia', foliaEvents);
sameSet('事件键 Paper ↔ yeow-api EventMap', 'Paper', paperEvents, 'EventMap', apiEvents, { allowOnlyInB: API_ONLY_EVENTS });

// ─────────────────────────────────────────────────────────────────────
console.log('\n\u25b8 consistency · task types');
// ─────────────────────────────────────────────────────────────────────
const paperTasks = matchAll(read('yeow-runtime/jvm/paper/src/main/java/yeow/task/Tasks.java'), /case\s+"([^"]+)"\s*->/g);
const foliaTaskSrc = read('yeow-runtime/jvm/folia/src/main/java/yeow/folia/FoliaTasks.java');
const foliaTasks = matchAll(foliaTaskSrc, /case\s+"([^"]+)"\s*(?:,|->)/g);

// Folia 把"配方形状"写成了嵌套 switch，简单正则会连它们一起取出。白名单必须精确匹配：
// 新增任何真实漂移仍会失败，而这些条目一旦消失也会提示移除白名单（见 sameSet）。
const FOLIA_NESTED_SWITCH_CASES = ['blast', 'campfire', 'furnace', 'shaped', 'shapeless', 'smoker'];
sameSet('任务类型 Paper ↔ Folia', 'Paper', paperTasks, 'Folia', foliaTasks, { allowOnlyInB: FOLIA_NESTED_SWITCH_CASES });

// yeow-api 里经 call()/post() 调用的任务类型必须都被运行时实现（防 API 指向不存在的任务）
const apiDir = join(ROOT, 'yeow-api', 'src');
const apiSrc = readdirSync(apiDir).filter((n) => n.endsWith('.ts')).map((n) => read(join('yeow-api', 'src', n))).join('\n');
const apiTasks = uniq(
  [...apiSrc.matchAll(/\b(?:call|post)(?:<[^>]*>)?\(\s*'([a-z][A-Za-z0-9]*\.[A-Za-z0-9._]+)'/g)].map((m) => m[1]),
);
const apiTasksMissing = diff(apiTasks, paperTasks);
if (apiTasksMissing.length) bad('yeow-api 引用的任务类型均已实现', `运行时未实现: ${list(apiTasksMissing)}`);
else ok('yeow-api 引用的任务类型均已实现', `${apiTasks.length} referenced`);

// ─────────────────────────────────────────────────────────────────────
console.log('\n\u25b8 consistency · writable event fields (mods)');
// ─────────────────────────────────────────────────────────────────────
// `\bm\.containsKey` 精确匹配 applyMods 顶层的 m；嵌套 Location/ItemStack 读取用的是 mm
const modsKeys = (src) => matchAll(src, /\bm\.containsKey\("([^"]+)"\)/g);
const paperMods = modsKeys(paperEB);
const foliaMods = modsKeys(foliaEB);
sameSet('可回写字段 Paper ↔ Folia', 'Paper', paperMods, 'Folia', foliaMods);

/** 从 api/event.md 的"支持回写的字段"表里取出第二列的反引号标识符；找不到表头返回 null。 */
function docModFields(rel, marker) {
  const text = read(rel);
  const start = text.indexOf(marker);
  // 表头找不到时**必须显式失败**：否则取到空集合会让"文档 ↔ 代码"比较假绿
  if (start < 0) return null;
  const end = text.indexOf('\n###', start);
  const block = text.slice(start, end < 0 ? undefined : end);
  const fields = [];
  for (const raw of block.split('\n')) {
    // 该表写在 VitePress 引用块里（每行以 `> ` 开头），先剥掉引用前缀
    const line = raw.replace(/^\s*>\s?/, '').trim();
    if (!line.startsWith('|')) continue;
    const cells = line.split('|');
    if (cells.length < 4) continue;
    for (const m of cells[2].matchAll(/`([^`]+)`/g)) fields.push(m[1]);
  }
  return uniq(fields);
}
const MODS_TABLE_MARKER = {
  cn: '**支持回写的字段**',
  en: '**Fields supporting writeback**',
};
for (const [label, rel] of [['cn', 'yeow-doc-website/docs/cn/api/event.md']]) {
  const docFields = docModFields(rel, MODS_TABLE_MARKER[label]);
  if (docFields == null) {
    bad(`可回写字段 Paper ↔ 文档(${label})`, `文档中找不到可回写字段表（表头应为 ${MODS_TABLE_MARKER[label]}）：${rel}`);
    continue;
  }
  sameSet(`可回写字段 Paper ↔ 文档(${label})`, 'Paper', paperMods, `docs(${label})`, docFields);
}

// ─────────────────────────────────────────────────────────────────────
console.log('\n\u25b8 consistency · sync surface (migration guard)');
// ─────────────────────────────────────────────────────────────────────
// 重构目标（0.8.0，见 docs/.../advanced/sync-api-removal.md）：yeow-api **不再暴露任何
// 同步入口**——`*Sync` 方法、同步属性读写、`callBatch` 全部移除；同步机制只留内部。
//
// 迁移期内用**精确白名单**承载现存条目：白名单只能缩小，不能新增；条目消失却未从白名单
// 移除同样会失败（避免白名单长期掩盖漂移）。重构完成后应缩到
//   方法 0 / 访问器 2（`Player.inventory`、`BossBar.handle`）/ e2e 0。
// 目标状态（0.8.0 重构已落地）：API 层**零同步入口**；仅保留两个纯本地 getter。
// 白名单机制保留：将来若有人重新引入同步入口，这里会立刻报错（且必须显式加进白名单）。
const SYNC_METHODS_ALLOW = [];
const SYNC_ACCESSORS_ALLOW = [
  'BossBar.handle',
  'Player.inventory',
];
const E2E_SYNC_ALLOW = [];

/**
 * 去掉注释与字符串/模板字面量，只留可执行代码。
 * 目的：JSDoc 里的示例（`teleportSync()`）不能算作"公开面里存在同步入口"。
 */
function stripNonCode(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      i++;
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === q) { i++; break; }
        i++;
      }
      out += '""';
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * 行级声明解析（这类代码风格稳定：一个成员一行）：
 * 返回 `{ methods: string[], accessors: 'Class.member'[] }`。
 * 访问器必须先于方法匹配——否则 `get isGlowing(): boolean {` 会被当成方法 `isGlowing(`。
 */
function parseApiDecls(code) {
  const methods = [];
  const accessors = [];
  let cls = null;
  for (const line of code.split('\n')) {
    const cm = line.match(/^\s*export\s+(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/);
    if (cm) cls = cm[1];
    let m;
    if ((m = line.match(/^\s*(?:static\s+)?get\s+([A-Za-z_$][\w$]*)\s*\(/))) accessors.push(`${cls}.${m[1]}`);
    else if ((m = line.match(/^\s*(?:static\s+)?set\s+([A-Za-z_$][\w$]*)\s*\(/))) accessors.push(`${cls}.${m[1]}`);
    else if ((m = line.match(/^\s*(?:export\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/))) methods.push(m[1]);
    else if ((m = line.match(/^\s*(?:(?:public|private|protected|static|async|readonly|override)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(/))) {
      const name = m[1];
      if (!['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'constructor', 'new', 'typeof'].includes(name)) {
        methods.push(name);
      }
    }
  }
  return { methods, accessors };
}

const apiSrcDir = join(ROOT, 'yeow-api', 'src');
const apiTsFiles = readdirSync(apiSrcDir).filter((n) => n.endsWith('.ts'));
const syncMethodNames = [];
const syncAccessorNames = [];
for (const f of apiTsFiles) {
  const decls = parseApiDecls(stripNonCode(read(join('yeow-api', 'src', f))));
  for (const name of decls.methods) if (name.endsWith('Sync')) syncMethodNames.push(name);
  syncAccessorNames.push(...decls.accessors);
}
sameSet('同步方法（*Sync）只能减少', 'yeow-api', uniq(syncMethodNames), '白名单', SYNC_METHODS_ALLOW);
sameSet('同步属性访问器只能减少', 'yeow-api', uniq(syncAccessorNames), '白名单', SYNC_ACCESSORS_ALLOW);

// JS 侧不再有同步 `call()` 的调用者（机制只留在运行时；插件侧可手写规范保证的 `$send`）。
// 这条与上面两条互补：上面查"声明"，这里查"内部仍在使用同步原语"。
const callSites = [];
for (const f of apiTsFiles) {
  const code = stripNonCode(read(join('yeow-api', 'src', f)));
  code.split('\n').forEach((line, i) => {
    if (/\bcall\s*[<(]/.test(line)) callSites.push(`${f}:${i + 1}`);
  });
}
if (callSites.length) bad('yeow-api 内部不再使用同步 call()', callSites.join(', '));
else ok('yeow-api 内部不再使用同步 call()');

// 验收不变量：**`$send` 只能作为语句出现，绝不能被当作表达式取值**。
// 这保证插件 API 只依赖"发送 + 收回调"两种语义——因此 `$send` 可以无损迁移到网络链路
//（发送即完成、结果只经回调回来），不需要任何同步请求/响应能力。
const sendExpr = [];
for (const f of apiTsFiles) {
  stripNonCode(read(join('yeow-api', 'src', f))).split('\n').forEach((line, i) => {
    const at = line.indexOf('$send(');
    if (at < 0) return;
    const before = line.slice(0, at).trim();
    if (before === '' || before === '(globalThis as any).' || before === 'void') return;
    sendExpr.push(`${f}:${i + 1}: ${line.trim().slice(0, 80)}`);
  });
}
if (sendExpr.length) bad('$send 只能作为语句调用（不得取值）', sendExpr.join('\n'));
else ok('$send 只作为语句调用（可无损迁移到网络链路）');

// e2e 测试插件：插件跑在 QuickJS 里，不可能引入 node:fs——所以这里的 `*Sync` 全是 Yeow API。
const e2ePluginFiles = [];
(function walkPlugins(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.yeow'].includes(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walkPlugins(p);
    else if (/\.(ts|js|mjs)$/.test(p)) e2ePluginFiles.push(p);
  }
})(join(ROOT, 'tests', 'e2e', 'plugins'));
const e2eSyncNames = [];
for (const f of e2ePluginFiles) {
  const code = stripNonCode(readFileSync(f, 'utf8'));
  for (const m of code.matchAll(/(?<![\w$])(?:[A-Za-z_$][\w$]*\.)?([A-Za-z_$][\w$]*Sync)\s*\(/g)) e2eSyncNames.push(m[1]);
}
sameSet('e2e 插件的同步调用只能减少', 'plugins', uniq(e2eSyncNames), '白名单', E2E_SYNC_ALLOW);

// API 文档不得再教同步用法（`xxxSync(`）；`sync-api-removal.md` 记录历史、changelog 记录变更，二者豁免。
// 英文文档站已冻结（只读归档），不再纳入常规一致性校验；只校验中文（维护中的）文档。
const docOffenders = [];
for (const lang of ['cn']) {
  const dir = join(ROOT, 'yeow-doc-website', 'docs', lang, 'api');
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.md')) continue;
    const text = readFileSync(join(dir, f), 'utf8');
    text.split('\n').forEach((line, i) => {
      if (/\b[A-Za-z_$][\w$.]*Sync\s*\(/.test(line)) docOffenders.push(`${lang}/api/${f}:${i + 1}`);
    });
  }
}
if (docOffenders.length) bad('API 文档不再出现同步调用', docOffenders.join(', '));
else ok('API 文档不再出现同步调用（cn）');

// ─────────────────────────────────────────────────────────────────────
console.log('\n\u25b8 consistency · spec tiers');
// ─────────────────────────────────────────────────────────────────────
// 三档规范的元数据（spec-tiers.json）是分档的唯一事实源；任务/事件集合必须与实现/规范一致，
// 且文档里由生成器维护的档位块与 core.md 必须同步。改任务/事件/分档后跑
// `node yeow-doc-website/scripts/spec-tiers.mjs` 重新生成。
const TIER_SET = new Set(['core', 'standard', 'extension']);
const tierMeta = JSON.parse(read('yeow-doc-website/spec-tiers.json'));
const tierValue = (v) => (typeof v === 'string' ? v : v && v.tier);
const tierProblems = [];
for (const [section, get] of [['tasks', tierValue], ['events', tierValue], ['values', tierValue], ['text', tierValue], ['formats', tierValue]]) {
  const obj = tierMeta[section] || {};
  if (!Object.keys(obj).length) { tierProblems.push(`${section} 为空`); continue; }
  for (const [k, v] of Object.entries(obj)) {
    if (!TIER_SET.has(get(v))) tierProblems.push(`${section}.${k}: 非法档位 ${JSON.stringify(get(v))}`);
  }
}
if (tierProblems.length) bad('分档元数据合法', tierProblems.join('\n'));
else ok('分档元数据合法', `tasks ${Object.keys(tierMeta.tasks).length} / events ${Object.keys(tierMeta.events).length} / values ${Object.keys(tierMeta.values).length} / text ${Object.keys(tierMeta.text).length} / formats ${Object.keys(tierMeta.formats).length}`);

// 任务全集：规范任务页 ∪ Paper Tasks ∪ NeoForge TaskTable（event.timeout 是 profiler 告警码，不是任务）
const specTaskDir = join(ROOT, 'yeow-doc-website', 'docs', 'cn', 'specifications', 'task');
const specTaskIds = [];
for (const f of readdirSync(specTaskDir).filter((n) => n.endsWith('.md'))) {
  const text = readFileSync(join(specTaskDir, f), 'utf8');
  for (const m of text.matchAll(/`((?:server|player|world|entity|inventory|pdc|scoreboard|bossbar|recipe|advancement|command|event|permission|chunk|block|material)\.[a-zA-Z][a-zA-Z0-9]*)`/g)) {
    specTaskIds.push(m[1]);
  }
}
const knownTaskSet = uniq([
  ...specTaskIds.filter((t) => t !== 'event.timeout'),
  ...matchAll(read('yeow-runtime/jvm/paper/src/main/java/yeow/task/Tasks.java'), /case\s+"([^"]+)"\s*->/g),
  ...matchAll(read('yeow-runtime/jvm/neoforge/common/src/main/java/yeow/neoforge/common/TaskTable.java'), /case\s+"([^"]+)"\s*->/g),
]);
const metaTaskIds = Object.keys(tierMeta.tasks);
const taskOnlyMeta = diff(metaTaskIds, knownTaskSet).filter((t) => t !== 'event.timeout');
const taskOnlyKnown = diff(knownTaskSet, metaTaskIds);
if (taskOnlyMeta.length || taskOnlyKnown.length) {
  bad('任务分档覆盖', `仅元数据: ${list(taskOnlyMeta)}\n仅实现/规范: ${list(taskOnlyKnown)}`);
} else ok('任务分档覆盖', `${metaTaskIds.length} tasks`);

// 事件：与 EventMap 完全一致（apiEvents 在 event keys 段已解析）
const metaEventIds = Object.keys(tierMeta.events);
sameSet('事件分档覆盖 ↔ EventMap', 'EventMap', apiEvents, 'spec-tiers.json', metaEventIds);

// 文档生成物：task/event 页档位块 + core.md 必须与元数据同步
const gen = spawnSync(process.execPath, [join(ROOT, 'yeow-doc-website', 'scripts', 'spec-tiers.mjs'), '--check'], { encoding: 'utf8' });
if (gen.status === 0) ok('分档文档生成物同步', (gen.stdout || '').trim());
else bad('分档文档生成物同步', ((gen.stdout || '') + (gen.stderr || '')).trim() || 'spec-tiers.mjs --check failed');

// 参考运行时能力矩阵（Paper / Folia / NeoForge × 档位）同样从实现生成
const matrixGen = spawnSync(process.execPath, [join(ROOT, 'yeow-doc-website', 'scripts', 'spec-matrix.mjs'), '--check'], { encoding: 'utf8' });
if (matrixGen.status === 0) ok('能力矩阵生成物同步', (matrixGen.stdout || '').trim());
else bad('能力矩阵生成物同步', ((matrixGen.stdout || '') + (matrixGen.stderr || '')).trim() || 'spec-matrix.mjs --check failed');

// 各平台「已声明近似/不可用」覆盖表（能力矩阵与运行时 env 能力快照共用）
const supportMeta = JSON.parse(read('yeow-doc-website/spec-support.json'));
const supportProblems = [];
const SECTION_OF = { tasks: 'tasks', events: 'events', text: 'text', formats: 'formats', values: 'values' };
for (const [platform, kinds] of Object.entries(supportMeta.overrides || {})) {
  for (const kind of Object.keys(SECTION_OF)) {
    const map = kinds[kind] || {};
    for (const [id, value] of Object.entries(map)) {
      const universe = tierMeta[SECTION_OF[kind]];
      if (!(id in universe)) supportProblems.push(`${platform}.${kind}.${id}: 不在 spec-tiers 中`);
      if (value !== 'approx' && value !== 'none') supportProblems.push(`${platform}.${kind}.${id}: 支持度只能是 approx/none`);
    }
  }
}
if (supportProblems.length) bad('平台近似覆盖表合法', supportProblems.join('\n'));
else ok('平台近似覆盖表合法', `${Object.keys(supportMeta.overrides || {}).length} platforms`);

// 运行时能力快照（各平台 resources/yeow/spec-capabilities.json + yeow-api Core 兜底列表）
const capGen = spawnSync(process.execPath, [join(ROOT, 'yeow-runtime', 'spec-capabilities.mjs'), '--check'], { encoding: 'utf8' });
if (capGen.status === 0) ok('运行时能力快照生成物同步', (capGen.stdout || '').trim());
else bad('运行时能力快照生成物同步', ((capGen.stdout || '') + (capGen.stderr || '')).trim() || 'spec-capabilities.mjs --check failed');

// ─────────────────────────────────────────────────────────────────────
console.log('\n\u25b8 consistency · version identity');
// ─────────────────────────────────────────────────────────────────────
const one = (re, text, label) => {
  const m = text.match(re);
  if (!m) { bad(`无法解析版本：${label}`, `正则未命中：${re}`); return null; }
  return m[1];
};

const runtimePom = read('yeow-runtime/jvm/pom.xml');
const corePom = read('yeow-runtime/jvm/core/pom.xml');
const templatePom = read('yeow-template/pom.xml');
const paperPom = read('yeow-runtime/jvm/paper/pom.xml');
const foliaPom = read('yeow-runtime/jvm/folia/pom.xml');
const templatePkg = JSON.parse(read('create-yeow/templates/default/package.json'));
const buildJs = read('create-yeow/templates/default/.yeow/build.js');
const devServerJs = read('create-yeow/templates/default/.yeow/dev-server.js');
const assetDir = join(ROOT, 'create-yeow', 'templates', 'default', '.yeow', 'assets');

const parentArtifact = /<artifactId>yeow-runtime-parent<\/artifactId>\s*<version>([^<]+)<\/version>/;
const found = {
  'runtime parent pom': one(parentArtifact, runtimePom, 'yeow-runtime/jvm/pom.xml'),
  'pom <quickjs.version>': one(/<quickjs\.version>([^<]+)<\/quickjs\.version>/, runtimePom, 'quickjs.version'),
  // core 的 parent 版本此前没有被覆盖：只改 core 会静默漂移（Maven 只有在父 POM 解析失败时才兜住）
  'core module parent': one(parentArtifact, corePom, 'core/pom.xml parent'),
  'paper module parent': one(parentArtifact, paperPom, 'paper/pom.xml parent'),
  'folia module parent': one(parentArtifact, foliaPom, 'folia/pom.xml parent'),
  'template pom': one(/<artifactId>yeow-template<\/artifactId>\s*<version>([^<]+)<\/version>/, templatePom, 'yeow-template/pom.xml'),
  'template → runtime dep': one(/<artifactId>yeow-runtime<\/artifactId>\s*<version>([^<]+)<\/version>/, templatePom, 'yeow-template/pom.xml dep'),
  'yeow-api package.json': JSON.parse(read('yeow-api/package.json')).version,
  'create-yeow package.json': JSON.parse(read('create-yeow/package.json')).version,
  'template yeow-api range': String(templatePkg.dependencies['yeow-api']).replace(/^[\^~]/, ''),
  'quickjs CHANGELOG (top)': one(/^## (\d+\.\d+\.\d+)\b/m, read('quickjs-wrapper/CHANGELOG.md'), 'quickjs-wrapper/CHANGELOG.md'),
  'build.js template jar': one(/yeow-template-([\d.]+)\.jar/, buildJs, 'build.js 引用的模板 jar'),
  'dev-server.js runtime jar': one(/yeow-runtime-([\d.]+)\.jar/, devServerJs, 'dev-server.js 引用的运行时 jar'),
};
const runtimeJar = readdirSync(assetDir).join(' ').match(/yeow-runtime-([\d.]+)\.jar/);
const foliaJar = readdirSync(assetDir).join(' ').match(/yeow-runtime-folia-([\d.]+)\.jar/);
const templateJar = readdirSync(assetDir).join(' ').match(/yeow-template-([\d.]+)\.jar/);
found['assets yeow-runtime-<v>.jar'] = runtimeJar ? runtimeJar[1] : null;
found['assets yeow-runtime-folia-<v>.jar'] = foliaJar ? foliaJar[1] : null;
found['assets yeow-template-<v>.jar'] = templateJar ? templateJar[1] : null;

const declared = Object.entries(found).filter(([, v]) => v != null);
const versions = uniq(declared.map(([, v]) => v));
if (versions.length === 1) {
  ok('版本同构', `${versions[0]} — ${declared.length} 处声明一致`);
} else {
  bad('版本同构', '版本不一致：\n' + declared.map(([k, v]) => `${v.padEnd(10)} ${k}`).join('\n'));
}

// 资产目录必须**恰好**是三个版本一致的 jar（防止陈旧 jar 被提交进来）
const assetJars = readdirSync(assetDir).filter((n) => n.endsWith('.jar')).sort();
const v = versions[0] ?? '0.0.0';
const wantJars = [`yeow-runtime-${v}.jar`, `yeow-runtime-folia-${v}.jar`, `yeow-template-${v}.jar`].sort();
if (eq(assetJars, wantJars)) ok('模板资产 jar 集合', assetJars.join(', '));
else bad('模板资产 jar 集合', `期望 ${wantJars.join(', ')}\n实际 ${assetJars.join(', ')}`);

// ─────────────────────────────────────────────────────────────────────
console.log('\n\u25b8 consistency · template mirrors');
// ─────────────────────────────────────────────────────────────────────
// `docs/cn/sitemap.md` 是**手工维护**的页面索引，由 yeow-doc-website 的 `npm run build`
// （scripts/build-docs-zip.mjs 的 copyFileSync）复制成模板里的 sitemap.md——它是**提交物**：
// 一旦滞后，用脚手架新建的项目就会拿到过期的站点地图。此前只能靠人记得重新构建。
const SITEMAP_SRC = 'yeow-doc-website/docs/cn/sitemap.md';
const SITEMAP_DST = 'create-yeow/templates/default/sitemap.md';
const normEol = (s) => s.replace(/\r\n/g, '\n'); // 跨平台检出（autocrlf）不应造成假失败
if (!existsSync(join(ROOT, SITEMAP_DST))) {
  bad('模板镜像 sitemap.md', `文件不存在：${SITEMAP_DST}`);
} else if (normEol(read(SITEMAP_SRC)) === normEol(read(SITEMAP_DST))) {
  ok('模板镜像 sitemap.md', `与 ${SITEMAP_SRC} 一致`);
} else {
  bad('模板镜像 sitemap.md',
    `${SITEMAP_DST} 与 ${SITEMAP_SRC} 不一致——请在 yeow-doc-website 下运行 npm run build` +
    `（scripts/build-docs-zip.mjs 会复制该文件），或直接把源文件复制过去后提交`);
}

// ─────────────────────────────────────────────────────────────────────
console.log(`\n${failures === 0 ? '\u2714 consistency: all checks passed' : `\u2718 consistency: ${failures} check(s) failed`}\n`);
process.exit(failures === 0 ? 0 : 1);
