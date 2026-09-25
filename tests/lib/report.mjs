// 报告输出抽象：同一份结构化数据 → 终端（实时）+ 文件（**跑完统一写入**）。
//
// 为什么缓冲：报告由两个进程各写一段（tier 段与 e2e 段），实时追加会与运行日志交错、顺序也不可控。
// 约定：每个进程在退出时一次性落盘——
//   · 父进程（tier）用 mode='prepend'：自己的段落置于文件前部；
//   · 子进程（e2e） 用默认 mode='append'：自己的段落追加到后部。
// 于是最终顺序稳定为 [tier 段][e2e 段]，且不会出现半截内容与运行日志交错。
//
// 用法：
//   const report = createReport({ reportPath });      // reportPath 为 null 时只写终端
//   report.banner('test suite', 'tier full');
//   report.section('e2e-tests', '46 checks');
//   report.check(true, 'env', 'mc=1.21.4');
//   report.raw('原始行（服务器输出/子进程输出）');
//   report.flush();                                   // 可选：显式落盘（退出时也会自动落盘）
//
// 约定：调用方**只传结构化数据**，不自己拼字符串——新增输出格式（json/sarif/…）无需改动调用点。
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createTheme, stripAnsi } from './theme.mjs';

/**
 * @param {{ reportPath?: string|null, mode?: 'append'|'prepend',
 *           stdout?: { write(s: string): void } }} opts
 */
export function createReport({ reportPath = null, mode = 'append', finalize = null, stdout = process.stdout } = {}) {
  const term = createTheme('terminal');
  const md = reportPath ? createTheme('markdown') : null;
  const buf = [];

  const toTerm = (s) => { if (s !== undefined && s !== null && s !== '') stdout.write(s + '\n'); };
  // 统一去 ANSI：调用点可能传入带色值（终端需要着色），报告文件必须纯净无控制字符
  const toBuf = (s) => { if (md && s !== undefined && s !== null && s !== '') buf.push(stripAnsi(s)); };

  /** 同时写两个渲染目标：终端实时输出，文件进缓冲（退出时统一落盘）。 */
  const both = (name) => (...args) => {
    toTerm(term[name](...args));
    if (md) toBuf(md[name](...args));
  };

  /** 落盘（幂等）：prepend 把本次内容置于既有文件之前，append 追加到后部。 */
  const flush = () => {
    if (!md || buf.length === 0) return;
    const body = buf.join('\n') + '\n';
    buf.length = 0;
    if (finalize) { finalize(body); return; }          // 父进程：合成最终文件
    if (mode === 'overwrite') { writeFileSync(reportPath, body); return; } // 子进程：重试即覆盖，不叠加
    if (mode === 'prepend' && existsSync(reportPath)) {
      writeFileSync(reportPath, body + readFileSync(reportPath, 'utf8'));
    } else {
      appendFileSync(reportPath, body);
    }
  };
  process.once('exit', flush); // 统一落盘点

  return {
    reportPath,
    mode,
    flush,
    rule: both('rule'),
    banner: both('banner'),
    section: both('section'),
    kv: both('kv'),
    kvTable: both('kvTable'),
    list: both('list'),
    stepStart: both('stepStart'),
    stepOk: both('stepOk'),
    stepFail: both('stepFail'),
    check: both('check'),
    checks: both('checks'),
    detail: both('detail'),
    details: both('details'),
    table: both('table'),
    summary: both('summary'),
    stepsSummary: both('stepsSummary'),
    hint: both('hint'),
    legend: both('legend'),
    counts: both('counts'),
    /** 原始行：终端原样（保留服务器自带色彩），文件里作为缩进代码块并剥离 ANSI。 */
    raw(line) {
      toTerm(line);
      if (md) toBuf(md.raw(stripAnsi(line)));
    },
  };
}
