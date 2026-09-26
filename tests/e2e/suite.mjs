// 平台无关的 Yeow e2e 套件核心。**不假设服务器如何运行**（JVM / 原生 / 容器均可）。
//
// 适配器只需实现一个方法：
//   name                                   平台名（仅日志）
//   async start({ pluginPackages, onLine, onReady, onExit, options }) -> { stop(), [kill()] }
//     - pluginPackages: [{ name, path }]  套件构建好的 Yeow 插件包（适配器负责加载）
//     - onLine(line)                      逐行回传服务器日志
//     - onReady()                         服务器就绪通知（此后套件连接默认假玩家）
//     - onExit(code)                      服务器退出通知
//     - options                            CLI 选项（适配器自取所需；options.e2ePort = 上报端口）
//     - 返回 handle.stop() 优雅停止；handle.kill() 强制终止（可选，缺省回退 stop）
//   [connectClients(ctx) -> Client[]]      可选；覆盖默认假玩家（平台完全不兼容时）
//
// 上报通道（**不走日志**）：套件在本进程监听一个本地 HTTP 端口并把它交给适配器写进各插件的
// 数据目录（`plugins/<name>/e2e.json`）。插件据此：
//   GET  /config  → 取测试配置（是否跑 block bench、期望几个假玩家…）
//   POST /ready   → 声明"已就绪"（可带 httpServerPort），套件据此驱动假客户端协同脚本
//   POST /report  → 回传断言结果（JSON），套件聚合后输出退出码
// 服务器日志仅用于**观测**（错误诊断、log 通道标记校验），不再承载测试结果。
import { existsSync, readFileSync, readdirSync, appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { connectFake } from '../lib/mc.mjs';
import * as ui from '../lib/theme.mjs';
import { createReport } from '../lib/report.mjs';
import { buildPlugin } from './build-plugin.mjs';
import { runClientScript } from './client-script.mjs';

const MAX_TAIL = 100;
/** 插件经 log 通道输出的标记行（套件据插件上报的 logMarkers 校验其可见性）。 */
const LOG_MARKER = /\[e2e-log\]\s+(INFO|WARN|ERROR)\s+(\S+)/;

/**
 * 运行一次 e2e：构建插件包 → 启动上报端口 → 交给适配器启动 → 假玩家协同 → 收集报告 → 聚合。
 * @param {object} adapter 平台适配器
 * @param {object} opts    CLI 选项
 * @returns {Promise<number>} 退出码（0 通过；1 失败）
 */
export async function runSuite(adapter, opts) {
  const { log } = opts;
  const report = opts.report ?? createReport({});
  const notes = opts.notes ?? []; // 平台已知差异（核心不判断平台，只展示）
  const op = (msg) => log(`${ui.color.dim('[e2e]')} ${msg}`);   // 运维行：着色但保留 [e2e] 前缀便于检索
  const { packages, expected } = buildPackages(opts.pluginsSrc, log, opts.only);

  if (opts.buildOnly) {
    report.check(true, 'packaging', 'build-only: plugins built, server not started');
    return 0;
  }
  opts.platformName = adapter.name;
  opts.startedAt = Date.now();
  const clientCount = opts.clientsArg != null ? parseInt(opts.clientsArg, 10) : 1;
  const reports = new Map();       // plugin -> report
  const clientResults = new Map(); // plugin -> [{name, ok, ...}]（套件侧断言：假客户端协同 / 日志标记 / httpServer 可达性）
  const clients = [];
  const tail = [];
  const logMarkers = new Set();    // "<LEVEL>:<payload>"
  let ready = false;               // 服务器就绪 → 连接假玩家
  let interactiveStarted = false;  // 协同脚本只跑一次
  let settleTimer = null;
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  const finish = () => { if (settleTimer) clearTimeout(settleTimer); resolveDone(); };

  /** 追加套件侧断言结果（与插件上报的结果合并展示与计数）。 */
  const addClientResults = (plugin, results) => {
    const arr = clientResults.get(plugin) || [];
    arr.push(...results);
    clientResults.set(plugin, arr);
  };

  const maybeSettle = () => {
    if (expected.every((n) => reports.has(n))) {
      if (settleTimer) clearTimeout(settleTimer);
      // 留出时间让客户端侧/日志标记结果落定
      settleTimer = setTimeout(finish, 1500);
    }
  };

  // ── 上报端口 ────────────────────────────────────────────────────
  const readBody = (req) => new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => resolve(b));
  });
  const json = (res, code, obj) => {
    const body = JSON.stringify(obj);
    res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
    res.end(body);
  };

  const reportServer = createServer(async (req, res) => {
    const url = req.url || '/';
    try {
      if (req.method === 'GET' && url.startsWith('/config')) {
        return json(res, 200, {
          blockBench: !!opts.blockBench,
          clients: clientCount,
          mcVersion: opts.mcVersion,
          suites: opts.suites ?? null,
        });
      }
      if (req.method === 'POST' && url.startsWith('/ready')) {
        const body = JSON.parse((await readBody(req)) || '{}');
        json(res, 200, { ok: true });
        onPluginReady(body).catch((e) => log(`[e2e] ready handling failed: ${e.message}`));
        return undefined;
      }
      if (req.method === 'POST' && url.startsWith('/report')) {
        const body = JSON.parse((await readBody(req)) || '{}');
        json(res, 200, { ok: true });
        if (body && body.plugin && !reports.has(body.plugin)) {
          reports.set(body.plugin, body);
          const bad = Number(body.fail || 0);
          op(`report  ${ui.color.bold(body.plugin)} ${ui.color.dim(`(${reports.size}/${expected.length})`)} ${bad ? ui.color.red(`${bad} failed`) : ui.color.green('all passed')}`);
          maybeSettle();
        }
        return undefined;
      }
      return json(res, 404, { err: 'not found' });
    } catch (e) {
      return json(res, 400, { err: String(e && e.message ? e.message : e) });
    }
  });
  await new Promise((r) => reportServer.listen(0, '127.0.0.1', r));
  const e2ePort = reportServer.address().port;
  opts.e2ePort = e2ePort;
  report.rule();
  report.kv('platform', ui.color.bold(adapter.name));
  report.kv('plugins', expected.join(', ') + (opts.suites ? ui.color.dim(`  (suites: ${opts.suites.join(',')})`) : ''));
  report.kv('clients', clientCount > 0 ? `${clientCount} fake client(s)` : ui.color.dim('none'));
  report.kv('endpoint', `http://127.0.0.1:${e2ePort}`);
  if (notes.length > 0) {
    report.section('平台已知差异', notes.length + ' 项 · ' + (opts.platformName ?? 'adapter'));
    report.list(notes);
  }

  /** 插件就绪：校验自建 http server 的外部可达性 + 驱动假客户端协同脚本。 */
  const onPluginReady = async (body) => {
    const plugin = String(body.plugin || 'unknown');
    op(`ready   ${ui.color.bold(plugin)}${body.httpServerPort ? ui.color.dim(`  httpServer:${body.httpServerPort}`) : ''}`);

    // httpServer 可达性校验不依赖假玩家，任何就绪插件都做
    if (body.httpServerPort) {
      addClientResults(plugin, [await checkHttpReachable(body.httpServerPort)]);
    }

    if (interactiveStarted || clientCount <= 0 || clients.length === 0) return;
    interactiveStarted = true;
    const { results } = await runClientScript({ client: clients[0], cfg: { clients: clientCount, suites: opts.suites ?? null }, log });
    addClientResults(plugin, results);
    // 协同完成后断开 → 插件收到 playerQuit 再上报最终结果
    for (const c of clients) { try { c.disconnect(); } catch { /* ignore */ } }
  };

  const onLine = (line) => {
    // 落盘剥离 ANSI（服务器控制台自带 RGB 转义；日志文件保持纯文本可检索）
    if (opts.outfile) appendFileSync(opts.outfile, ui.stripAnsi(line) + '\n');
    if (opts.serverLog) process.stdout.write(line + '\n');
    else { tail.push(line); if (tail.length > MAX_TAIL) tail.shift(); }

    const m = line.match(LOG_MARKER);
    if (m) logMarkers.add(`${m[1]}:${m[2]}`);

    // 默认假玩家就绪判据：Minecraft 的 "Done (...)! For help"（适配器也可主动 onReady）。
    if (!ready && /Done \(.*\)! For help/.test(line)) connectClients();
  };

  const defaultConnectClients = ({ port, count, prefix, version, log: lg }) => {
    const out = [];
    for (let i = 0; i < count; i++) {
      const username = count > 1 ? `${prefix}${i + 1}` : prefix;
      try {
        const c = connectFake({ host: '127.0.0.1', port, username, version });
        out.push(c);
        lg(`${ui.color.dim('[e2e]')} connecting fake client ${ui.color.bold(username)}`);
        c.joined.then(() => lg(`${ui.color.dim('[e2e]')} fake client joined: ${ui.color.green(username)}`));
      } catch (e) { lg(`${ui.color.dim('[e2e]')} fake client ${username} failed: ${ui.color.red(e.message)}`); }
    }
    return out;
  };

  const connectClients = () => {
    if (ready || clientCount <= 0) return;
    ready = true;
    // 假客户端用 clientVersion（服务端补丁号可能不在 minecraft-protocol 的 supportedVersions 里，如 26.1.2 → 26.1）
    const cctx = { port: opts.port, count: clientCount, prefix: opts.clientPrefix, version: opts.clientVersion ?? opts.mcVersion, log };
    clients.push(...(adapter.connectClients ? adapter.connectClients(cctx) : defaultConnectClients(cctx)));
  };

  let handle = null;
  let timer = null;
  try {
    handle = await adapter.start({ pluginPackages: packages, onLine, onReady: connectClients, onExit: (code) => { op(ui.color.dim(`server exit ${code}`)); finish(); }, options: opts });
    timer = setTimeout(() => { op(ui.color.yellow(`timeout after ${opts.timeout}s`)); finish(); }, opts.timeout * 1000);
    await done;
    clearTimeout(timer);
    if (!opts.keep) { try { handle.stop(); } catch (e) { op(ui.color.yellow(`stop failed: ${e.message}`)); } }
  } catch (e) {
    report.hint(`start failed: ${e.message}`);
    if (handle) { try { handle.kill?.() ?? handle.stop(); } catch { /* ignore */ } }
    reportServer.close();
    return 1;
  }
  for (const c of clients) { try { c.disconnect(); } catch { /* ignore */ } }
  reportServer.close();

  return aggregate({ reports: [...reports.values()], expected, opts, log, tail, clients, clientCount, clientResults, logMarkers });
}

/** 校验插件自建 HTTP server 的外部可达性（协同：插件侧断言 handler 收到请求，套件侧断言可被外部访问）。 */
async function checkHttpReachable(port) {
  const url = `http://127.0.0.1:${port}/e2e?from=harness`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const text = await res.text();
    if (res.status !== 200) return { name: 'client:httpServer', ok: false, detail: `status ${res.status}` };
    if (!text.includes('from=harness')) return { name: 'client:httpServer', ok: false, detail: `unexpected body: ${text.slice(0, 120)}` };
    return { name: 'client:httpServer', ok: true, info: text.trim().slice(0, 80) };
  } catch (e) {
    return { name: 'client:httpServer', ok: false, detail: `unreachable on ${port}: ${e?.message ?? e}` };
  }
}

function listPluginDirs(pluginsSrc) {
  if (!existsSync(pluginsSrc)) return [];
  return readdirSync(pluginsSrc, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(pluginsSrc, e.name, 'yeow.config.json')))
    .map((e) => join(pluginsSrc, e.name))
    .sort();
}

/** 构建全部测试插件项目为 `.yeow.zip`，返回 [{name, path}] 与期望插件名列表。 */
function buildPackages(pluginsSrc, log, only) {
  let dirs = listPluginDirs(pluginsSrc);
  if (only && only.length) {
    dirs = dirs.filter((dir) => only.includes(JSON.parse(readFileSync(join(dir, 'yeow.config.json'), 'utf8')).name));
  }
  if (dirs.length === 0) throw new Error(`no test plugin projects under ${pluginsSrc}${only ? ` matching --only=${only.join(',')}` : ''} (need yeow.config.json)`);
  const packages = [];
  const expected = [];
  for (const dir of dirs) {
    const cfg = JSON.parse(readFileSync(join(dir, 'yeow.config.json'), 'utf8'));
    expected.push(cfg.name);
    packages.push({ name: cfg.name, path: buildPlugin(dir, log) });
  }
  return { packages, expected };
}

function aggregate({ reports, expected, opts, log, tail, clients, clientCount, clientResults, logMarkers }) {
  const report = opts.report ?? createReport({});
  const notes = opts.notes ?? []; // 平台已知差异（核心不判断平台，只展示）
  const dumpTail = () => {
    if (!opts.details || opts.serverLog || tail.length === 0) return;
    report.details(`服务器输出（尾部 ${tail.length} 行）`, tail);
  };

  if (reports.length === 0) {
    dumpTail();
    report.hint('no test report received — the plugin never POSTed /report');
    report.summary(`e2e · ${opts.platformName ?? 'unknown'}`, 0, 1, `plugins 0/${expected.length}`);
    return 1;
  }

  /** 打印一组断言；返回失败条数。 */
  const printResults = (title, results) => {
    if (!results.length) return 0;
    const nameWidth = Math.min(30, Math.max(12, ...results.map((r) => String(r.name).length)) + 2);
    const failed = results.filter((r) => !r.ok).length;
    report.section(title, failed ? `${results.length} checks, ${failed} failed` : `${results.length} checks`);
    report.checks(results, { nameWidth, details: !!opts.details });
    return failed;
  };

  let totalOk = 0;
  let totalFail = 0;

  for (const rep of reports) {
    // 计数一律以逐条结果为准（`rep.ok`/`rep.fail` 是插件自计，重复累加会双计）
    const pluginSide = rep.results || [];
    const pluginFails = printResults(rep.plugin, pluginSide) + (pluginSide.length ? 0 : (rep.fail || 0));
    totalOk += pluginSide.filter((r) => r.ok).length;
    totalFail += pluginFails;
    if (Array.isArray(rep.joined) && rep.joined.length) report.kv('joined', rep.joined.join(', '));
    printBench(rep, report);

    // 套件侧断言：假客户端协同 + httpServer 可达性 + log 通道标记可见性
    const suiteSide = [...(clientResults.get(rep.plugin) || [])];
    if (rep.logMarkers && typeof rep.logMarkers === 'object') {
      for (const [level, payload] of Object.entries(rep.logMarkers)) {
        const hit = logMarkers.has(`${level}:${payload}`);
        suiteSide.push(hit
          ? { name: `log:${level}`, ok: true, info: `[e2e-log] ${level} ${payload} observed` }
          : { name: `log:${level}`, ok: false, detail: `marker not found in server output: [e2e-log] ${level} ${payload}` });
      }
    }
    if (suiteSide.length) {
      totalOk += suiteSide.filter((r) => r.ok).length;
      totalFail += printResults(`${rep.plugin} · suite-side`, suiteSide);
    }
  }

  // 假玩家交叉校验：报告的 joined 必须包含套件连接的每个用户名。
  const playersRep = reports.find((r) => Array.isArray(r.joined));
  if (playersRep && playersRep.joined.length && clients.length) {
    for (const c of clients) {
      if (!playersRep.joined.includes(c.username)) {
        report.hint(`player.join report missing ${c.username}; got [${playersRep.joined.join(', ')}]`);
        totalFail++;
      }
    }
  }
  if (clientCount > 0 && clients.length === 0) {
    report.hint('no fake client connected');
    totalFail++;
  }

  const missing = expected.filter((n) => !reports.some((r) => r.plugin === n));
  if (missing.length) {
    report.hint(`missing reports: ${missing.join(', ')} (plugin never POSTed /report)`);
    totalFail += missing.length;
  }
  const elapsed = opts.startedAt ? `${((Date.now() - opts.startedAt) / 1000).toFixed(1)}s` : '';
  const okPlugins = expected.length - missing.length;
  report.summary(`e2e · ${opts.platformName ?? 'unknown'}`, totalOk, totalFail,
    `plugins ${okPlugins}/${expected.length}${elapsed ? ` · ${elapsed}` : ''}`);
  if (totalFail > 0) { dumpTail(); return 1; }
  return 0;
}

function printBench(rep, report) {
  if (Array.isArray(rep.bench) && rep.bench.length) {
    report.section('bench', `${rep.bench.length} payloads · debug.payload round-trip (ms/op)`);
    report.table(
      ['payload', 'n', 'mean', 'min', 'p50', 'p99', 'max'],
      rep.bench.map((b) => [b.name, b.n, b.mean, b.min, b.p50, b.p99, b.max]),
    );
  }
  if (Array.isArray(rep.blocks) && rep.blocks.length > 0) {
    report.section('block bench', 'world.setBlock (in-memory region)');
    report.table(
      ['mode', 'pass', 'blocks', 'total ms', 'ms/op', 'blocks/s'],
      rep.blocks.map((b) => [b.mode, b.pass, b.blocks, b.totalMs, b.perOpMs, b.perSec ?? 0]),
    );
  }
  if (rep.tps) {
    const elapsed = rep.tps.elapsedMs != null ? `${(Number(rep.tps.elapsedMs) / 1000).toFixed(1)}s` : 'n/a';
    if (rep.tps.available) {
      const f = (t) => (t ? `${Number(t.tps1m).toFixed(2)}/${Number(t.tps5m).toFixed(2)}/${Number(t.tps15m).toFixed(2)}` : 'n/a');
      report.kv('tps', `${ui.color.dim('1m/5m/15m')}  before ${f(rep.tps.before)}  ${ui.color.dim('·')}  after ${f(rep.tps.after)}  ${ui.color.dim('·')}  min 1m ${rep.tps.min1m == null ? 'n/a' : Number(rep.tps.min1m).toFixed(2)}  ${ui.color.dim('·')}  net ${elapsed}`);
    } else {
      report.kv('tps', ui.color.dim(`n/a — Folia has no global TPS (regionised ticking) · net ${elapsed}`));
    }
  }
}
