// 报告输出：**结构化模型 + 渲染器分离**（单一写者）。
//
// 调用方只产出可序列化节点；文件由模型在运行结束后**一次性渲染**，终端仍实时输出。
//   · 子进程（e2e）：把自己那段的模型写成 <report>.json（覆盖 → 重试不叠加）
//   · 父进程（tier）：读入子模型，按 mid() 位置合并为 [前言][e2e][尾声]，一次性渲染出 <report>
// 两条独立通道：
//   · nodes —— 结构化段落（标题/表/断言/汇总），构成报告的正文；
//   · logs  —— 运行期进度与服务器输出，**默认不进报告**（--details 时以折叠块附在末尾）。
// 这样正文不会被日志切碎，也不会与终端的实时输出相互干扰。
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createTheme, stripAnsi } from './theme.mjs';

const TERM = createTheme('terminal');
const MD = createTheme('markdown');

/** 深层剥离 ANSI：模型只保存纯数据（终端着色在打印时已完成，不进入模型/JSON）。 */
function deepStrip(v) {
  if (typeof v === 'string') return stripAnsi(v);
  if (Array.isArray(v)) return v.map(deepStrip);
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = deepStrip(x);
    return o;
  }
  return v;
}

/** 纯函数：模型 → Markdown（可扩展 json/junit 等）。 */
export function renderMarkdown(model) {
  const out = [];
  for (const n of model.nodes ?? []) {
    const fn = MD[n.kind];
    if (typeof fn !== 'function') continue;
    const s = fn(...(n.args ?? []));
    if (s !== undefined && s !== null && s !== '') out.push(stripAnsi(s));
  }
  const logs = model.logs ?? [];
  if (model.includeLogs && logs.length > 0) out.push(MD.details(`运行日志（${logs.length} 行：构建/客户端/服务器输出）`, logs));
  return out.join('\n') + '\n';
}

/** 合并父子模型：前言 + 子进程节点 + 尾声；日志统一归入 logs 通道。 */
export function mergeModels(parent, child) {
  const at = parent.midAt >= 0 ? parent.midAt : parent.nodes.length;
  return {
    schema: 1,
    generatedAt: new Date().toISOString(),
    includeLogs: parent.includeLogs || !!child?.includeLogs,
    nodes: [...parent.nodes.slice(0, at), ...(child?.nodes ?? []), ...parent.nodes.slice(at)],
    logs: [...(parent.logs ?? []), ...(child?.logs ?? [])],
  };
}

/**
 * @param {{ reportPath?: string|null, jsonPath?: string|null, role?: 'parent'|'child',
 *           includeLogs?: boolean, stdout?: { write(s: string): void } }} opts
 */
export function createReport({ reportPath = null, jsonPath = null, role = 'child', includeLogs = false, stdout = process.stdout } = {}) {
  const model = { schema: 1, role, midAt: -1, includeLogs, nodes: [], logs: [] };

  const both = (kind) => (...args) => {
    stdout.write(TERM[kind](...args) + '\n');
    model.nodes.push({ kind, args: deepStrip(args) });
  };
  const mid = () => { model.midAt = model.nodes.length; };

  /** 确保目标目录存在（--report 指向新建目录时不再 ENOENT）。 */
  const ensureDir = (p) => { if (p) mkdirSync(dirname(p), { recursive: true }); };

  const flush = () => {
    if (role === 'child') {
      if (jsonPath) { ensureDir(jsonPath); writeFileSync(jsonPath, JSON.stringify(model)); } // 覆盖：重试只留最后一次
      return;
    }
    if (!reportPath) return;
    ensureDir(reportPath);
    const child = jsonPath && existsSync(jsonPath) ? JSON.parse(readFileSync(jsonPath, 'utf8')) : null;
    writeFileSync(reportPath, renderMarkdown(mergeModels(model, child)));
    if (jsonPath && existsSync(jsonPath)) rmSync(jsonPath, { force: true });
  };
  process.once('exit', flush);

  return {
    reportPath, jsonPath, role, model, mid, flush,
    render: () => renderMarkdown(model),
    rule: both('rule'), banner: both('banner'), section: both('section'), kv: both('kv'),
    kvTable: both('kvTable'), list: both('list'), stepStart: both('stepStart'), stepOk: both('stepOk'),
    stepFail: both('stepFail'), check: both('check'), checks: both('checks'), detail: both('detail'),
    details: both('details'), table: both('table'), summary: both('summary'),
    stepsSummary: both('stepsSummary'), hint: both('hint'), legend: both('legend'), counts: both('counts'),
    /** 运行期进度/服务器输出：终端实时打印；模型里进 logs 通道（默认不渲染进报告）。 */
    raw(line) {
      stdout.write(String(line ?? '') + '\n');
      model.logs.push(stripAnsi(line));
    },
  };
}
