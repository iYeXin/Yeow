// 报告输出抽象：**同一份结构化数据**可同时渲染到多个目标（终端 + Markdown）。
//
// 用法：
//   const report = createReport({ markdownPath });   // markdownPath 为 null 时只写终端
//   report.banner('test suite', 'tier full');
//   report.kv('root', ROOT);
//   report.section('e2e-tests', '46 checks');
//   report.check(true, 'env', 'mc=1.21.4');
//   report.raw('原始行（服务器输出/子进程输出）');
//   report.summary('e2e · paper', 122, 0, 'plugins 2/2 · 36.8s');
//
// 约定：调用方**只传结构化数据**，不再自己拼字符串——这样新增输出格式（markdown / json / …）无需改动调用点。
import { appendFileSync } from 'node:fs';
import { createTheme, stripAnsi } from './theme.mjs';

/**
 * @param {{ markdownPath?: string|null, stdout?: {write(s:string):void}, color?: 'auto'|'always'|'never' }} opts
 */
export function createReport({ markdownPath = null, stdout = process.stdout } = {}) {
  const term = createTheme('terminal');
  const md = markdownPath ? createTheme('markdown') : null;
  let headerWritten = false;

  const toTerm = (s) => { if (s !== undefined && s !== null && s !== '') stdout.write(s + '\n'); };
  // 统一去 ANSI：调用点可能传入带色值（终端需要着色），markdown 文件必须纯净无控制字符
  const toMd = (s) => { if (md && s !== undefined && s !== null && s !== '') appendFileSync(markdownPath, stripAnsi(s) + '\n'); };

  /** 同时写两个渲染目标：终端用终端渲染器，markdown 用 markdown 渲染器。 */
  const both = (name) => (...args) => {
    if (!headerWritten) headerWritten = true;
    toTerm(term[name](...args));
    if (md) toMd(md[name](...args));
  };

  return {
    markdownPath,
    rule: both('rule'),
    banner: both('banner'),
    section: both('section'),
    kv: both('kv'),
    stepStart: both('stepStart'),
    stepOk: both('stepOk'),
    stepFail: both('stepFail'),
    check: both('check'),
    detail: both('detail'),
    table: both('table'),
    summary: both('summary'),
    stepsSummary: both('stepsSummary'),
    hint: both('hint'),
    list: both('list'),
    legend: both('legend'),
    kvTable: both('kvTable'),
    checks: both('checks'),
    details: both('details'),
    counts: both('counts'),
    /** 原始行：终端原样（保留服务器自带色彩），markdown 作为缩进代码块。 */
    raw(line) {
      headerWritten = true;
      toTerm(line);
      if (md) toMd(md.raw(stripAnsi(line)));
    },
  };
}
