#!/usr/bin/env node
// 生成 NeoForge 的规范覆盖清单（COVERAGE.md）。
//
// 事实来源（不手抄）：
//   · 规范任务：yeow-doc-website/docs/cn/specifications/task/*.md 里反引号包裹的任务 id
//   · 规范事件：yeow-api/src/event.ts 的 `EventMap` 键（插件 API 的权威事件表）
//   · 参考实现：yeow-runtime/jvm/paper/.../task/Tasks.java 的 case、EventBridge.EVENTS 的键
//   · NeoForge：common/TaskTable.java 的 case、versions/_family26/V26Events.java 的 case
//
// 用法：node yeow-runtime/jvm/neoforge/coverage.mjs [--check]
//   --check  只校验 COVERAGE.md 是否与源码同步（提交前用），不写文件
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..', '..');
const SPEC_TASK_DIR = join(ROOT, 'yeow-doc-website', 'docs', 'cn', 'specifications', 'task');
const API_EVENT = join(ROOT, 'yeow-api', 'src', 'event.ts');
const PAPER_TASKS = join(ROOT, 'yeow-runtime', 'jvm', 'paper', 'src', 'main', 'java', 'yeow', 'task', 'Tasks.java');
const PAPER_EVENTS = join(ROOT, 'yeow-runtime', 'jvm', 'paper', 'src', 'main', 'java', 'yeow', 'paper', 'EventBridge.java');
const NF_TASKS = join(HERE, 'common', 'src', 'main', 'java', 'yeow', 'neoforge', 'common', 'TaskTable.java');
const NF_EVENTS = join(HERE, 'versions', '_family26', 'src', 'main', 'java', 'yeow', 'neoforge', 'v26', 'V26Events.java');
const OUT = join(HERE, 'COVERAGE.md');

/** 收集源码里的 `// LIMITATION(26.1): ...` 标记（"暂时不能完美实现"的统一清单）。 */
function limitations() {
  const out = [];
  const walk = (dir) => {
    for (const n of readdirSync(dir)) {
      if (n === 'build' || n === '.gradle' || n === 'run') continue;
      const p = join(dir, n);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (!n.endsWith('.java')) continue;
      const linesArr = read(p).split(/\r?\n/);
      linesArr.forEach((line, i) => {
        const m = line.match(/LIMITATION\(([^)]+)\):\s*(.+)$/);
        if (m) out.push({ file: relative(HERE, p).replace(/\\/g, '/'), line: i + 1, tag: m[1], text: m[2].trim() });
      });
    }
  };
  walk(HERE);
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

const read = (p) => readFileSync(p, 'utf8');
const matches = (text, re) => [...text.matchAll(re)].map((m) => m[1]);

/** 规范任务 id：反引号里的 `<namespace>.<name>`。 */
function specTasks() {
  const out = new Set();
  for (const f of readdirSync(SPEC_TASK_DIR).filter((n) => n.endsWith('.md'))) {
    const text = read(join(SPEC_TASK_DIR, f));
    for (const m of text.matchAll(/`((?:server|player|world|entity|inventory|pdc|scoreboard|bossbar|recipe|advancement|command|event|permission|chunk|block|sound|particle|potion|service)\.[a-zA-Z][a-zA-Z0-9]*)`/g)) {
      out.add(m[1]);
    }
  }
  return out;
}

/** 插件 API 的事件表：`type EventMap = { ... }` 里的 camelCase 键。 */
function apiEvents() {
  const text = read(API_EVENT);
  const start = text.indexOf('type EventMap = {');
  if (start < 0) throw new Error('EventMap not found in yeow-api/src/event.ts');
  const end = text.indexOf('\n};', start);
  const seg = text.slice(start, end);
  return new Set(matches(seg, /^\s{2}([a-z][a-zA-Z0-9]+)\??:/gm));
}

const paperTasks = new Set(matches(read(PAPER_TASKS), /case\s+"([a-zA-Z][a-zA-Z0-9.]*)"\s*(?:->|:)/g));
const paperEvents = new Set(matches(read(PAPER_EVENTS), /EVENTS\.put\("([a-zA-Z0-9]+)"/g));
const nfTasks = new Set(matches(read(NF_TASKS), /case\s+"([a-zA-Z][a-zA-Z0-9.]*)"\s*->/g));
const nfEventText = read(NF_EVENTS);
const nfEvents = new Set(matches(nfEventText, /case\s+"([a-zA-Z][a-zA-Z0-9]+)"\s*->/g));
// tick 对比产生的键（TICK_DIFF_EVENTS = Set.of(...)）
for (const m of nfEventText.matchAll(/TICK_DIFF_EVENTS\s*=\s*Set\.of\(([^)]*)\)/g)) {
  for (const k of matches(m[1], /"([a-zA-Z][a-zA-Z0-9]+)"/g)) nfEvents.add(k);
}

const specT = specTasks();
const apiE = apiEvents();

/** 控制帧（不是"游戏任务"）：事件/命令/权限的协议帧。 */
const CONTROL = new Set([
  'event.subscribe', 'event.unsubscribe', 'event.complete',
  'command.register', 'command.unregisterAll', 'command.dispatch', 'command.tabComplete',
  'permission.register', 'permission.subscribeCheck', 'permission.unsubscribeCheck', 'permission.complete',
]);

/** 规范页里提到但不是"任务"的名字（例：`event.timeout` 是 profiler 的告警 code）。 */
const NON_TASK = new Set(['event.timeout']);

const allTasks = [...new Set([...specT, ...paperTasks, ...nfTasks])].sort();
const gameTasks = allTasks.filter((t) => !CONTROL.has(t) && !NON_TASK.has(t));
const specGameTasks = gameTasks.filter((t) => specT.has(t));
const paperOnlyTasks = gameTasks.filter((t) => !specT.has(t));
const events = [...new Set([...apiE, ...paperEvents, ...nfEvents])].sort();

const mark = (done) => (done ? '✅' : '⬜');
const count = (list, pred) => [list.length, list.filter(pred).length];
const ctl = count([...CONTROL], (t) => nfTasks.has(t));
const specGame = count(specGameTasks, (t) => nfTasks.has(t));
const allGame = count(gameTasks, (t) => nfTasks.has(t));
const evc = count(events, (e) => nfEvents.has(e));
const pct = ([a, b]) => (a === 0 ? '—' : `${Math.round((b / a) * 100)}%`);

const lines = [];
lines.push('# NeoForge 规范覆盖清单');
lines.push('');
lines.push('> 本文件由 `node yeow-runtime/jvm/neoforge/coverage.mjs` 生成，**不要手改**（改完源码重跑即可）。');
lines.push('> 事实来源：规范 `specifications/task`（任务期望面）、`yeow-api/src/event.ts` 的 `EventMap`（事件期望面）、');
lines.push('> Paper `Tasks.java` / `EventBridge.EVENTS`（参考实现）、NeoForge `TaskTable.java` / `V26Events.java`（当前实现）。');
lines.push('');
lines.push('**图例**：✅ 已实现（NeoForge 有对应 case）；⬜ 未实现；`H` = 只在 Paper 参考实现里出现（规范页未列，');
lines.push('可能是平台扩展或待补文档）。');
lines.push('');
lines.push('## 汇总');
lines.push('');
lines.push('| 类别 | 已实现 / 总数 | 覆盖率 |');
lines.push('| --- | ---: | ---: |');
lines.push(`| 规范游戏任务 | ${specGame[1]} / ${specGame[0]} | ${pct(specGame)} |`);
lines.push(`| 游戏任务（含 Paper 扩展） | ${allGame[1]} / ${allGame[0]} | ${pct(allGame)} |`);
lines.push(`| 控制帧（event/command/permission） | ${ctl[1]} / ${ctl[0]} | ${pct(ctl)} |`);
lines.push(`| 事件（EventMap） | ${evc[1]} / ${evc[0]} | ${pct(evc)} |`);
lines.push('');

lines.push('## 核心机制');
lines.push('');
lines.push('| 机制 | 状态 | 实现位置 / 说明 |');
lines.push('| --- | --- | --- |');
lines.push('| 任务派发 + 未实现错误 | ✅ | `common/TaskTable`（唯一 switch；未实现抛 `Not implemented on neoforge: <type>`） |');
lines.push('| 事件拦截（可回写 / 可取消） | ✅ | `common/EventDispatcher` + 版本层 `modsApplier`；`event.complete` 的 `mods` 回写 |');
lines.push('| 事件只读订阅 | ✅ | `event.subscribe`（`mode: watch`）不等完成帧、不回写 |');
lines.push('| 事件超时 / 慢事件告警 | ✅ | `AdaptiveWait`（100µs 自旋 ↔ 100µs park）；超时记 `EventMetric` → core 的 `event.timeout` 告警 |');
lines.push('| 多插件订阅合并 | ✅ | 串行投递；`cancelled` 任一为 true 即取消（与 Paper 一致） |');
lines.push('| 命令注册 / 别名 / 注销 / 派发 | ✅ | `common/CommandBridge` + `V26Commands`（Brigadier literal + greedy 参数） |');
lines.push('| Tab 补全（异步请求-响应） | ✅ | `command.tabComplete` + `SyncCallbackHelper`；Brigadier `suggests` 内混合等待 |');
lines.push('| 权限节点注册 / 检查器 / 默认值 | ✅ | `common/PermissionModel`：`onPermissionCheck` 优先 → `all/op/none` → 未注册按 `op`；控制台恒允许 |');
lines.push('| 权限与命令执行共用一条链路 | ✅ | `CommandBridge.execute` 先 `permissions.check`，再按节点默认值 |');
lines.push('| `/yeow` 管理命令 | ✅ | core `AdminCommand`（`/yeow` 用 OP 判定，引导性，不依赖插件） |');
lines.push('| 调度（HIGH/NORMAL/LOW + tick 预算） | ✅ | `common/SchedulerCore`（`ServerTickEvent.Post` 驱动） |');
lines.push('| 定时器 / Worker / fs / http / assets / util | ✅ | core 通道（平台无关） |');
lines.push('| 二进制传输 | ⬜ | `BinaryCodec.ENABLED=false`（core 级开关，与平台无关） |');
lines.push('');

const namespaces = new Map();
for (const t of gameTasks) {
  const ns = t.split('.')[0];
  if (!namespaces.has(ns)) namespaces.set(ns, []);
  namespaces.get(ns).push(t);
}
for (const [ns, list] of [...namespaces.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const done = list.filter((t) => nfTasks.has(t)).length;
  lines.push(`## ${ns}.*（${done}/${list.length}）`);
  lines.push('');
  lines.push('| 任务 | 状态 | 规范 | Paper |');
  lines.push('| --- | --- | --- | --- |');
  for (const t of list) {
    lines.push(`| \`${t}\` | ${mark(nfTasks.has(t))} | ${specT.has(t) ? '✓' : 'H'} | ${paperTasks.has(t) ? '✓' : '—'} |`);
  }
  lines.push('');
}

lines.push(`## 控制帧（${ctl[1]}/${ctl[0]}）`);
lines.push('');
lines.push('| 帧 | 状态 |');
lines.push('| --- | --- |');
for (const t of [...CONTROL].sort()) lines.push(`| \`${t}\` | ${mark(nfTasks.has(t))} |`);
lines.push('');

lines.push(`## 事件（${evc[1]}/${evc[0]}）`);
lines.push('');
lines.push('| 事件键 | 状态 | Paper |');
lines.push('| --- | --- | --- |');
for (const e of events) {
  lines.push(`| \`${e}\` | ${mark(nfEvents.has(e))} | ${paperEvents.has(e) ? '✓' : '—'} |`);
}
lines.push('');

const lims = limitations();
lines.push(`## 已知限制（${lims.length} 项 · 待统一处理）`);
lines.push('');
lines.push('> 来自源码里的 `// LIMITATION(26.1): …` 标记——**暂时不能完美实现**的映射现实。改实现时同步删标记。');
lines.push('');
lines.push('| 位置 | 限制 |');
lines.push('| --- | --- |');
for (const l of lims) lines.push(`| \`${l.file}:${l.line}\` | ${l.text} |`);
lines.push('');

lines.push('## 未实现项的映射路径（原则：可以暂不做，但不能做不到）');
lines.push('');
lines.push('- **entity.***：`ServerLevel#getEntity(uuid)` / `getEntities()`、`EntityType#spawn`、`Entity#damage/remove/setDeltaMovement/teleportTo`、`Mob#setTarget`、`MobEffectInstance`。');
lines.push('- **inventory.***：`Inventory`/`AbstractContainerMenu`（`player.openMenu`、`containerMenu.getSlot`），ItemStack 序列化复用 `player.*Hand` 的实现。');
lines.push('- **pdc.***：26.1 的 `CustomData`（物品）/ `DataComponents.CUSTOM_DATA`、方块实体 `getPersistentData`、实体 `getPersistentData`。');
lines.push('- **scoreboard.***：`Scoreboard` / `Objective` / `PlayerTeam`（`level.getScoreboard()`）。');
lines.push('- **bossbar.***：`ServerBossEvent`（`player.getServer().getCustomBossEvents()` 或自建 `BossEvent` 广播）。');
lines.push('- **recipe.*** / **advancement.***：`RecipeManager` / `PlayerAdvancements`。');
lines.push('- **world.*** 余下：`spawnEntity`（`EntityType#spawn`）、`spawnItem`（`ItemEntity`）、`dropItem`、`createExplosion`、`getEntities/getNearbyEntities`、区块 API（`ChunkMap`/`ServerChunkCache`）、`getBiome`、光照、`playSound`/`spawnParticle`、`strikeLightning`、边界 setter。');
lines.push('- **player.*** 余下：`playSound`/`stopSound`/`stopAllSounds`（`ClientboundStopSoundPacket`）、`sendTitle`/`sendActionBar`/`sendTabHeader`（对应 `ClientboundSetTitleTextPacket` 等）、`sendBlockChange`、`sendResourcePack`、`setPlayerListName`（26.1 需 `ServerPlayer#setTabListName` 或队列包）、`isOp`（`permissions().hasPermission(...)`）、`setBorder`。');
lines.push('- **事件**：每个事件 = 版本层 `NeoForge.EVENT_BUS` 监听 + 载荷字段 + `modsApplier`；按 `player-events` / `entity-events` / `block-events` / `inventory-events` / `server-events` 逐页对齐。');
lines.push('- **无上游事件的 7 项**（`blockFade`/`blockSpread`/`blockExplode`/`inventoryClick`/`serverPing`/`projectileLaunch`/`playerResourcePackStatus`）：NeoForge 26.1 没有对应事件，需要 mixin（`LevelChunk#setBlockState` 对比、`AbstractContainerMenu#clicked`、`ServerStatusPing`）或在版本层近似；**不做静默降级**——订阅时明确告警（`event type not supported on neoforge yet`）。');
lines.push('');

const text = lines.join('\n');
if (process.argv.includes('--check')) {
  if (!existsSync(OUT) || read(OUT) !== text) {
    console.error('COVERAGE.md 与源码不同步：请运行 node yeow-runtime/jvm/neoforge/coverage.mjs 重新生成');
    process.exit(1);
  }
  console.log('COVERAGE.md up to date');
  process.exit(0);
}
writeFileSync(OUT, text);
console.log(`wrote ${OUT}`);
console.log(`spec game ${specGame[1]}/${specGame[0]} · all game ${allGame[1]}/${allGame[0]} · control ${ctl[1]}/${ctl[0]} · events ${evc[1]}/${evc[0]}`);




