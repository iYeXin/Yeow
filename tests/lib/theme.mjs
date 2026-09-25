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
 * degraded（平台能力缺失）用黄色圆点标注，仍计入通过。
 */
export function check(ok, name, info = '', { nameWidth = 20, indent = 4 } = {}) {
  const pad = ' '.repeat(indent);
  const label = String(name).padEnd(nameWidth);
  if (!ok) return `${pad}${pc.red('✘')} ${pc.red(label)} ${pc.red(String(info))}`;
  const degraded = /^degraded:/.test(String(info));
  const mark = degraded ? pc.yellow('•') : pc.green('✔');
  const body = degraded ? pc.yellow(label) : label;
  return `${pad}${mark} ${body}${info ? ' ' + pc.dim(String(info)) : ''}`;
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
