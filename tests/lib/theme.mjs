// 测试输出主题：统一标题 / 步骤 / 断言 / 表格的格式与配色。
//
// 配色由 picocolors 决定：非 TTY（管道/重定向）或 NO_COLOR 时自动关闭，FORCE_COLOR=1 可强制开启。
// 落盘内容（--outfile）必须保持纯文本——用 `stripAnsi` 剥离转义序列。
import pc from 'picocolors';

export const color = pc;

export const stripAnsi = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');

/** 关闭着色（供落盘复用同一份格式化代码）。 */
export const plain = { ...pc };
for (const k of Object.keys(plain)) plain[k] = (s) => String(s);

const RULE_WIDTH = 72;
export const rule = (width = RULE_WIDTH) => pc.dim('─'.repeat(width));

/** 顶部横幅：`Yeow · <title>` + 右侧副标题，下方分隔线。 */
export function banner(title, subtitle = '') {
  const left = `${pc.bold(pc.cyan('Yeow'))} ${pc.dim('·')} ${pc.bold(title)}`;
  const right = subtitle ? pc.dim(subtitle) : '';
  return `\n  ${left}${right ? '   ' + right : ''}\n  ${rule()}`;
}

/** 小节标题（空行 + 加粗标题 + 可选计数徽标）。 */
export function section(title, badge = '') {
  const b = badge ? `  ${pc.dim('(' + badge + ')')}` : '';
  return `\n  ${pc.bold(title)}${b}`;
}

/** 键值行：标签左对齐着色，值原样。 */
export function kv(label, value, { indent = 2, width = 9 } = {}) {
  const pad = ' '.repeat(indent);
  return `${pad}${pc.dim(label.padEnd(width))}${value}`;
}

/** 步骤行（阶段开始 / 结束）。 */
export function stepStart(title) {
  return `\n  ${pc.cyan('▸')} ${pc.bold(title)}`;
}
export function stepOk(title, note = '') {
  return `    ${pc.green('✔')} ${pc.dim(title)}${note ? '  ' + pc.green(note) : ''}`;
}
export function stepFail(title, note = '') {
  return `    ${pc.red('✘')} ${title}${note ? '  ' + pc.red(note) : ''}`;
}

/**
 * 断言行：`✔ name   info` / `✘ name   detail`。
 */
export function check(ok, name, info = '', { nameWidth = 20, indent = 4 } = {}) {
  const pad = ' '.repeat(indent);
  const label = String(name).padEnd(nameWidth);
  if (!ok) return `${pad}${pc.red('✘')} ${pc.red(label)} ${pc.red(String(info))}`;
  return `${pad}${pc.green('✔')} ${label}${info ? ' ' + pc.dim(String(info)) : ''}`;
}

/** 跳过（本平台不可测 / 上游限制）——不计入通过也不计入失败。 */
export function checkSkipped(name, info = '', { nameWidth = 20, indent = 4 } = {}) {
  const pad = ' '.repeat(indent);
  const label = String(name).padEnd(nameWidth);
  return `${pad}${pc.dim('−')} ${pc.dim(label)}${info ? ' ' + pc.dim(String(info)) : ''}`;
}

/** 缩进的补充行（栈/细节）。 */
export function detail(line) {
  return `        ${pc.dim(line)}`;
}

/** 简单表格：列宽按内容/表头取最大（上限 max）；纯数字列右对齐，末列不留尾随空格。 */
export function table(headers, rows, { indent = 4, max = 24 } = {}) {
  const cells = (i) => rows.map((r) => String(r[i] ?? ''));
  const widths = headers.map((h, i) => Math.min(max, Math.max(String(h).length, ...cells(i).map((c) => c.length))));
  const right = headers.map((_, i) => cells(i).length > 0 && cells(i).every((c) => /^-?\d+(\.\d+)?$/.test(c)));
  const pad = (c, i) => (right[i] ? c.padStart(widths[i]) : c.padEnd(widths[i]));
  const line = (row, fmt) => {
    const out = row.map((c, i) => pad(String(c ?? ''), i)).join('  ');
    return ' '.repeat(indent) + (fmt ? fmt(out) : out.replace(/\s+$/, ''));
  };
  const head = line(headers, (s) => pc.dim(s.replace(/\s+$/, '')));
  return [head, ...rows.map((r) => line(r))].join('\n');
}

/** 阶段汇总（run.mjs 的层级汇总）。 */
export function stepsSummary(label, ok, fail, time = '') {
  const tail = time ? `  ${pc.dim('·')}  ${pc.dim(time)}` : '';
  if (fail > 0) return `\n  ${pc.red('✘')} ${pc.bold(label)} ${pc.red(`${fail} step(s) failed`)}${pc.dim(`, ${ok} ok`)}${tail}`;
  return `\n  ${pc.green('✔')} ${pc.bold(label)} ${pc.green(`${ok}/${ok} steps ok`)}${tail}`;
}

/** 结尾汇总行（断言计数）。 */
export function summary(label, ok, fail, extra = '') {
  const tail = extra ? `  ${pc.dim('·')}  ${pc.dim(extra)}` : '';
  if (fail > 0) return `\n  ${pc.red('✘')} ${pc.bold(label)} ${pc.red(`${fail} failed`)}${pc.dim(`, ${ok} passed`)}${tail}`;
  return `\n  ${pc.green('✔')} ${pc.bold(label)} ${pc.green(`${ok} passed`)}${pc.dim(', 0 failed')}${tail}`;
}

/** 失败时的醒目提示。 */
export function hint(text) {
  return `\n  ${pc.yellow('!')} ${pc.yellow(text)}`;
}

// ══════════════════════════════════════════════════════════════════
// Markdown 渲染器：与终端渲染器**同签名**，供 --markdown 报告使用
// ══════════════════════════════════════════════════════════════════

const mdEsc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const mdCode = (line) => `    ${String(line ?? '')}`;

const mdTheme = {
  rule: () => '\n---',
  banner: (title, subtitle = '') => `# Yeow · ${title}${subtitle ? `  \n\n**${subtitle}**` : ''}`,
  section: (title, badge = '') => `\n## ${title}${badge ? ` (${badge})` : ''}`,
  kv: (label, value, { indent = 0 } = {}) => `${' '.repeat(indent)}- **${label}**: ${mdEsc(value)}`,
  stepStart: (title) => `\n### ▸ ${title}`,
  stepOk: (title, note = '') => `- ✅ ${title}${note ? ` — ${note}` : ''}`,
  stepFail: (title, note = '') => `- ❌ ${title}${note ? ` — ${note}` : ''}`,
  check: (ok, name, info = '') => `- ${ok ? '✅' : '❌'} **${name}**${info ? ` — ${mdEsc(info)}` : ''}`,
  detail: mdCode,
  raw: mdCode,
  table: (headers, rows) => [
    `| ${headers.map(mdEsc).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map((c) => mdEsc(c)).join(' | ')} |`),
  ].join('\n'),
  summary: (label, ok, fail, extra = '') =>
    `\n**${fail > 0 ? '❌' : '✅'} ${label} — ${fail > 0 ? `${fail} failed, ${ok} passed` : `${ok} passed, 0 failed`}**${extra ? `  \n${extra}` : ''}`,
  stepsSummary: (label, ok, fail, time = '') =>
    `\n**${fail > 0 ? '❌' : '✅'} ${label} — ${fail > 0 ? `${fail} step(s) failed, ${ok} ok` : `${ok}/${ok} steps ok`}**${time ? ` · ${time}` : ''}`,
  list: (items) => '\n' + items.map((i) => '- ' + i).join('\n'),
  hint: (text) => `\n> ⚠️ ${text}`,

  legend: () => '> 图例：✅ 通过 · ❌ 失败 · ⚠️ 提示；基准数据为单次运行采样（ms/op）',
  kvTable: (rows) => ['| 项 | 值 |', '| --- | --- |', ...rows.map((r) => '| ' + r[0] + ' | ' + mdEsc(r[1]) + ' |')].join('\n'),
  checks: (results, { details = false } = {}) => {
    const out = ['| 状态 | 断言 | 详情 |', '| :--: | --- | --- |'];
    for (const r of results) {
      const info = r.ok ? (r.info ?? '') : String(r.detail ?? '').split('\n')[0];
      out.push('| ' + (r.skipped ? '⏭' : r.ok ? '✅' : '❌') + ' | ' + mdEsc(r.name) + ' | ' + mdEsc(info) + ' |');
    }
    for (const f of details ? results.filter((r) => !r.ok && String(r.detail ?? '').includes('\n')) : []) {
      out.push('', '<details><summary>❌ ' + mdEsc(f.name) + ' 详情</summary>', '', '    ' + String(f.detail).split('\n').join('\n    '), '', '</details>');
    }
    return out.join('\n');
  },
  details: (title, lines) => ['', '<details><summary>' + mdEsc(title) + '</summary>', '', '    ' + lines.join('\n    '), '', '</details>'].join('\n'),
  counts: (rows) => ['| 范围 | 通过 | 失败 |', '| --- | --: | --: |', ...rows.map((r) => '| ' + r[0] + ' | ' + r[1] + ' | ' + r[2] + ' |')].join('\n'),
};

/** 终端渲染器（模块顶层导出的默认实现）。 */
export const terminalTheme = {
  rule, banner, section, kv, stepStart, stepOk, stepFail, check, checkSkipped, detail, table, summary, stepsSummary, hint,
  raw: (line) => String(line ?? ''),
  list: (items) => items.map((i) => '  • ' + i).join('\n'),
  legend: () => '',
  kvTable: (rows) => rows.map((r) => kv(r[0], r[1])).join('\n'),
  checks: (results, { nameWidth = 20, details = false } = {}) => results.map((r) => {
    if (r.skipped) return checkSkipped(r.name, r.info ?? '', { nameWidth });
    const info = r.ok ? (r.info ?? '') : String(r.detail ?? '').split('\n')[0];
    const line = check(r.ok, r.name, info, { nameWidth });
    return (r.ok || !details) ? line : [line, ...String(r.detail ?? '').split('\n').slice(1).filter((l) => l.trim()).map(detail)].join('\n');
  }).join('\n'),
  details: (title, lines) => section(title) + '\n' + lines.map((l) => detail(l)).join('\n'),
  counts: (rows) => rows.map((r) => '  ' + String(r[0]).padEnd(24) + String(r[1]).padStart(5) + String(r[2]).padStart(7)).join('\n'),
};

/** 按格式取渲染器：`terminal`（带色，默认）| `markdown`。 */
export function createTheme(format = 'terminal') {
  return format === 'markdown' ? mdTheme : terminalTheme;
}
