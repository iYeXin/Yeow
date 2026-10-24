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
import { resolveProtocol } from '../lib/protocol.mjs';
import * as ui from '../lib/theme.mjs';
import { createReport } from '../lib/report.mjs';
import { buildPlugin } from './build-plugin.mjs';
import { runClientCase } from './client-script.mjs';
import { CLIENT_CASE_ORDER } from './interactions.mjs';

const MAX_TAIL = 100;
/** 插件经 log 通道输出的标记行（套件据插件上报的 logMarkers 校验其可见性）。 */
const LOG_MARKER = /\[e2e-log\]\s+(INFO|WARN|ERROR)\s+(\S+)/;

/** 轮询等待条件成立（重载探针用；插件侧另有一份等价的 lib/wait.ts）。 */
async function waitFor(pred, timeoutMs, stepMs = 200) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try { if (pred()) return true; } catch { /* 视为未满足 */ }
    if (Date.now() >= deadline) return false;
    await new Promise((r) => setTimeout(r, stepMs));
  }
}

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
  const { packages, expected } = buildPackages(opts.pluginsSrc, log, opts.only, opts.noBuild);

  if (opts.buildOnly) {
    report.check(true, 'packaging', 'build-only: plugins built, server not started');
    return 0;
  }
  opts.platformName = adapter.name;
  opts.startedAt = Date.now();
  const clientCount = opts.clientsArg != null ? parseInt(opts.clientsArg, 10) : 1;

  // 协议能力（单一事实来源，见 lib/protocol.mjs）：解析一次，随 /config 下发给插件，
  // 客户端脚本的 skip 判断与插件侧的"不可测"判定共用同一份结果，杜绝版本知识重复。
  const proto = resolveProtocol({ serverVersion: opts.mcVersion, clientVersion: opts.clientVersion ?? opts.mcVersion });
  opts.caps = proto.caps;
  opts.protocol = proto.protocol;

  // 协同栅栏（闭合回路）：插件在事件到达时经 POST /event 上报；客户端脚本**发送动作前**登记
  // 等待器（无竞态窗口），发送后等待其到达——把"固定 sleep 的开环时间线"换成"事件驱动的闭环"。
  const ackWaiters = new Set();
  const recordEvent = (name, plugin, data) => {
    for (const w of [...ackWaiters]) {
      if (w.name !== name) continue;
      if (w.pred && !w.pred(data)) continue;
      clearTimeout(w.timer);
      ackWaiters.delete(w);
      w.resolve({ ok: true, data });
    }
  };
  /** @param {'strict'|'advisory'} mode strict 超时即失败；advisory 仅作时序栅栏（超时不失败）。 */
  const makeAck = () => (name, pred, timeoutMs = 6000, mode = 'advisory') => {
    let resolveFn, rejectFn;
    const p = new Promise((res, rej) => { resolveFn = res; rejectFn = rej; });
    const w = { name, pred, resolve: resolveFn, timer: null };
    w.timer = setTimeout(() => {
      ackWaiters.delete(w);
      const error = `server did not observe '${name}' within ${timeoutMs}ms (client action not applied on this version?)`;
      if (mode === 'strict') rejectFn(new Error(error)); else resolveFn({ ok: false, error });
    }, timeoutMs);
    ackWaiters.add(w);
    p.catch(() => {}); // strict 且在 await 前超时时，避免未处理 rejection
    return p;
  };

  const reports = new Map();       // plugin -> report
  const clientResults = new Map(); // plugin -> [{name, ok, ...}]（套件侧断言：假客户端协同 / 日志标记 / httpServer 可达性）
  const clients = [];
  const tail = [];
  const logMarkers = new Set();    // "<LEVEL>:<payload>"
  const jsReports = new Set();     // 运行时打印的 JS 侧上报行（含 code），供插件声明核验
  /**
   * 控制台输出的**带序号**副本（profiler 探针用）：`tail` 只有 100 行上限，启服日志就吃掉了大半，
   * 用序号在"命令之后的新行"里匹配才不会被截断误判。
   */
  const consoleSeq = { next: 0 };
  const consoleRecent = [];
  const MAX_CONSOLE_RECENT = 800;
  /** 在 `fromSeq` 之后的新行里找第一条匹配行（无则 null）。 */
  const findRecentLine = (fromSeq, re) => consoleRecent.find((e) => e.seq >= fromSeq && re.test(e.line)) ?? null;
  /** 等待 `fromSeq` 之后出现匹配行（超时返回 null）。 */
  const waitForRecentLine = async (fromSeq, re, timeoutMs) => {
    await waitFor(() => !!findRecentLine(fromSeq, re), timeoutMs, 100);
    return findRecentLine(fromSeq, re);
  };
  let ready = false;               // 服务器就绪 → 连接假玩家
  // 客户端用例队列：**顺序由测试主进程持有**，插件逐用例"请求下一个"（/client-next）——
  // 用例彼此独立、单例失败不影响后续；`quit`（断开）永远排在最后且不受 --suite 过滤。
  const clientCaseQueue = clientCount > 0
    ? CLIENT_CASE_ORDER.filter((c) => !opts.suites || opts.suites.includes(c) || c === 'quit')
    : [];
  let clientCaseIndex = 0;
  /** 插件名 → 收到 `/ready` 的次数（重载探针据此判定"重载后再次执行入口"）。 */
  const readyCount = new Map();
  /** 插件名 → 收到 `/report` 的次数（含被忽略的重复上报；同上）。 */
  const reportCount = new Map();
  /** 插件声明的"重新进入入口"日志标记 → 注册后出现次数（重载探针用，单调递增）。 */
  const markerHits = new Map();
  /** 插件名 → 其声明的重载标记（null = 未声明，回退到 /ready 与 /report 判据）。 */
  const reloadMarkers = new Map();
  /** 插件名 → 最近一次上报的自建 http server 端口（清扫探针用；重载后端口会变）。 */
  const pluginHttpPorts = new Map();
  /** 插件名 → 端口上报次数（清扫探针据此等到**重载之后**的新端口再发挂起请求）。 */
  const pluginHttpPortUpdates = new Map();
  /**
   * 已被"命令归属探针"卸载的插件：后续探针（重载探针）必须跳过它们——
   * 对已卸载的插件发 `/yeow reload` 只会白等 30s 超时，产生假失败。
   */
  const unloadedByProbe = new Set();

  /**
   * HTTP 挂起清扫探针：请求一个**永不应答**的路径，断言运行时在
   * `http.pending-timeout-ms` 之后回 503 并关闭连接。
   *
   * <p>运行在重载之后，覆盖"重载之后清扫仍然有效"；适配器把运行时配置的
   * `http.pending-timeout-ms` / `http.sweep-interval-ms` 压到 2s / 500ms，因此只需几秒。
   *
   * <p><b>覆盖边界（据实说明）</b>：这里走的是 `/yeow reload`，它会**新建** PluginThread 实体；
   * 而"清扫只注册一次且守卫不随 run() 重置"这个历史缺陷只在
   * `PluginThread.reloadInternal`（dev WebSocket 热重载，**复用同一对象**）上暴露——
   * 本探针**抓不到**它（已用负向测试确认）。那条路径由 core 的
   * `PluginThreadReloadTest#httpSweepSurvivesReloadInternal` 守护。
   */
  const httpSweepProbe = async (portUpdatesBefore) => {
    for (const name of expected) {
      if (!pluginHttpPorts.has(name)) continue; // 该插件没有自建 http server
      // 等到**重载之后**的端口上报：重载会重建监听，旧端口在卸载时已被停止（连不上，
      // 会得到 fetch failed 而不是我们想验证的 503）。
      const target = (portUpdatesBefore.get(name) || 0) + 1;
      const fresh = await waitFor(() => (pluginHttpPortUpdates.get(name) || 0) >= target, 20_000);
      if (!fresh) {
        addClientResults(name, [{ name: 'http:sweep-after-reload', ok: false, detail: 'plugin did not report a fresh http port within 20s after the reload' }]);
        continue;
      }
      const port = pluginHttpPorts.get(name);
      const url = `http://127.0.0.1:${port}/hang`;
      const t0 = Date.now();
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        // 正常路径：清扫回 503 并关闭
        if (res.status !== 503) throw new Error(`expected 503 from the sweep, got ${res.status}`);
        addClientResults(name, [{ name: 'http:sweep-after-reload', ok: true, info: `503 after ${Date.now() - t0}ms` }]);
      } catch (e) {
        addClientResults(name, [{
          name: 'http:sweep-after-reload', ok: false,
          detail: `never-answered request was not swept within 15s (${e?.message ?? e}) — `
            + '请求应在 http.pending-timeout-ms 后被 503 关闭；热重载后失效是该路径的历史缺陷',
        }]);
      }
    }
  };

  /**
   * 跨插件**同名命令的注销归属**探针（集成守护 Batch A #3）。
   *
   * 两个测试插件都注册名为 `e2eshared` 的命令——Bukkit 的 `SimpleCommandMap` 让同名命令并存
   * （第二个注册者落到 `fallbackPrefix:name` 键下）。此前注销按 `cmd.getName()` 匹配注册表的**值**，
   * 于是 `/yeow unload minimal` 会把 e2e-tests 的 `e2e-tests:e2eshared` 一并摘掉。
   *
   * 判据用**完全限定名** `e2e-tests:e2eshared` 派发，从而与两个插件的加载先后无关：
   * 修复后卸载 minimal 只移除它自己的条目，该名字仍可解析（after 标记出现）；
   * 缺陷存在时解析不到 → 命令不会执行 → after 标记永不出现 → 断言失败。
   *
   * 必须放在 `reloadProbe` **之前**：`/yeow reload` 自身就会摘除并重注册命令条目，缺陷会提前显形，
   * 导致本探针的"卸载前基线"失效（实测过：报错会落在前置检查上而不是判定点上）。
   * 本探针会真正卸载 minimal，随后的重载探针据 `unloadedByProbe` 跳过它。
   *
   * 实测补充（2026-10-17，Paper 1.21.4）：两个插件注册同名命令时，**裸名**从控制台派发**不到任何一个**
   * （`e2eshared` 不触发任何执行体），只有 `<plugin>:<name>` 完全限定名可观测到——这也是本探针
   * 选用完全限定名的另一个原因（同样名冲突时的裸名可达性属 Bukkit 命令表行为，不在本仓库范围内）。
   */
  const commandOwnershipProbe = async () => {
    if (typeof handle?.command !== 'function') {
      op(ui.color.yellow('command-ownership probe skipped: adapter has no console channel'));
      return;
    }
    // 两个插件都在、且 command 套件确实跑过（`e2eshared` 由它注册）才有意义
    if (!(expected.includes('e2e-tests') && expected.includes('minimal'))) return;
    if (opts.suites && !opts.suites.includes('command')) return;

    const label = 'e2e-tests:e2eshared';
    const results = [];
    const dispatch = (phase) => {
      handle.command(`${label} ${phase}`);
      op(`console ${ui.color.dim(`${label} ${phase}`)}`);
    };

    // ① 基线：卸载前完全限定名可解析
    dispatch('before');
    const sawBefore = await waitFor(() => logMarkers.has('INFO:e2eshared-before'), 5_000);
    if (!sawBefore) {
      // 基线就不通 → 探针结论无意义，如实报告而不是伪造通过
      addClientResults('e2e-tests', [{
        name: 'cmd:shared-survives-unload', ok: false,
        detail: `${label} did not run even before unloading minimal — probe precondition failed`,
      }]);
      return;
    }
    results.push({ name: 'cmd:shared-before-unload', ok: true, info: `${label} resolved` });

    // ② 卸载注册了同名命令的 minimal（它自己的卸载信号作为栅栏）
    handle.command('yeow unload minimal');
    op(`console ${ui.color.dim('yeow unload minimal')}`);
    const gone = await waitFor(() => logMarkers.has('INFO:minimal-unloaded'), 30_000);
    if (!gone) {
      addClientResults('e2e-tests', [{
        name: 'cmd:shared-survives-unload', ok: false,
        detail: 'minimal did not report its unload within 30s — cannot judge command ownership',
      }]);
      return;
    }
    unloadedByProbe.add('minimal'); // 后续探针不得再对它发 /yeow reload

    // ③ 卸载后：e2e-tests 注册的同名命令必须仍然可解析
    dispatch('after');
    const sawAfter = await waitFor(() => logMarkers.has('INFO:e2eshared-after'), 5_000);
    results.push(sawAfter
      ? { name: 'cmd:shared-survives-unload', ok: true, info: `${label} still resolved after unloading minimal` }
      : {
        name: 'cmd:shared-survives-unload', ok: false,
        detail: `${label} stopped resolving after /yeow unload minimal — `
          + 'the unload removed another plugin\'s same-named command (name-based removal)',
      });
    addClientResults('e2e-tests', results);
  };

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

  const clientCfg = () => ({ clients: clientCount, suites: opts.suites ?? null, mcVersion: opts.mcVersion, caps: opts.caps, protocol: opts.protocol });

  /**
   * 运行**下一个**客户端用例（**测试主进程为驱动核心**）：插件经 `/client-next` 逐用例请求。
   * 单例失败只记录结果、不抛给插件（用例隔离）；`quit` 断开后队列耗尽返回 `{ done: true }`。
   */
  const nextClientCase = async (plugin) => {
    if (clientCaseIndex >= clientCaseQueue.length) return { done: true };
    const caseId = clientCaseQueue[clientCaseIndex++];
    op(`client  ${ui.color.bold(caseId)} ${ui.color.dim(`(${clientCaseIndex}/${clientCaseQueue.length})`)}`);
    const { results, skipped } = await runClientCase(caseId, { client: clients[0], cfg: clientCfg(), log, ack: makeAck() });
    addClientResults(plugin, results);
    if (caseId === 'quit') { for (const c of clients) { try { c.disconnect(); } catch { /* ignore */ } } }
    return { case: caseId, ok: !results.some((r) => !r.ok), skipped, done: false };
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
        // `?plugin=<name>`：套件**已经收到过**该插件的报告 ⇒ 本次入口是重载探针触发的重进入。
        // 插件据此跳过交互等待与客户端循环（重进入时没有假玩家），从而快速重新就绪。
        const who = new URL(url, 'http://127.0.0.1').searchParams.get('plugin');
        return json(res, 200, {
          platform: opts.platformName ?? null,
          blockBench: !!opts.blockBench,
          clients: clientCount,
          mcVersion: opts.mcVersion,
          suites: opts.suites ?? null,
          protocol: opts.protocol ?? null,
          caps: opts.caps ?? null,
          reentry: !!(who && reports.has(who)),
        });
      }
      if (req.method === 'POST' && url.startsWith('/event')) {
        const body = JSON.parse((await readBody(req)) || '{}');
        json(res, 200, { ok: true });
        if (body && body.name) recordEvent(String(body.name), String(body.plugin || ''), body.data);
        return undefined;
      }
      if (req.method === 'POST' && url.startsWith('/client-next')) {
        // 插件逐用例"请求下一个"；主进程驱动客户端并返回该用例结果（间隔可能数秒，插件需长超时）。
        const body = JSON.parse((await readBody(req)) || '{}');
        try {
          return json(res, 200, await nextClientCase(String(body.plugin || '')));
        } catch (e) {
          return json(res, 200, { done: false, error: String(e?.message ?? e) });
        }
      }
      if (req.method === 'POST' && url.startsWith('/console')) {
        // 插件 → 主进程：把一条**服务器控制台指令**写进服务器 stdin。
        // 这是覆盖 `/yeow` 管理命令（reload / unload / install…）的唯一途径，
        // 此前套件无法向服务器发指令（文档里 `serverCommand` 也因此列为未覆盖）。
        const body = JSON.parse((await readBody(req)) || '{}');
        const line = String(body.cmd || '').trim();
        if (!line) return json(res, 400, { ok: false, err: 'cmd is required' });
        if (typeof handle?.command !== 'function') return json(res, 200, { ok: false, err: 'adapter has no console channel' });
        try {
          handle.command(line);
          op(`console ${ui.color.dim(line)}`);
          return json(res, 200, { ok: true });
        } catch (e) {
          return json(res, 200, { ok: false, err: String(e?.message ?? e) });
        }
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
        if (body && body.plugin) reportCount.set(body.plugin, (reportCount.get(body.plugin) || 0) + 1);
        // 插件声明的"重新进入入口"标记（可选）：重载探针据此**快速**判定插件已回来。
        // 没有它就只能等下一次 /ready 或 /report——对入口中间有等待的插件可能要几十秒。
        if (body && typeof body.reloadMarker === 'string' && body.reloadMarker && !markerHits.has(body.reloadMarker)) {
          markerHits.set(body.reloadMarker, 0);
        }
        reloadMarkers.set(body.plugin, typeof body.reloadMarker === 'string' ? body.reloadMarker : null);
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
    const first = !readyCount.has(plugin);
    readyCount.set(plugin, (readyCount.get(plugin) || 0) + 1);
    op(`ready   ${ui.color.bold(plugin)}${body.httpServerPort ? ui.color.dim(`  httpServer:${body.httpServerPort}`) : ''}`
      + (first ? '' : ui.color.dim(`  (#${readyCount.get(plugin)})`)));

    // httpServer 可达性校验不依赖假玩家，任何就绪插件都做（**仅首次**：重载后端口相同，重复校验无意义）
    if (body.httpServerPort) {
      pluginHttpPorts.set(plugin, body.httpServerPort); // 重载后端口可能变化 → 清扫探针用最新值
      pluginHttpPortUpdates.set(plugin, (pluginHttpPortUpdates.get(plugin) || 0) + 1);
      if (first) addClientResults(plugin, [await checkHttpReachable(body.httpServerPort)]);
    }
    // 客户端用例不再在这里一次性跑完：插件就绪后经 /client-next **逐用例请求**，
    // 由 nextClientCase()（测试主进程）驱动——用例独立、单例失败不影响后续。
  };

  /**
   * **预警/自恢复时间源探针**：`/yeow profile` 只有在**窗口真的产出**时才会打印窗口摘要。
   *
   * <p>`WindowCollector` 每到 20 个 tick 才收口一个 1s 窗口，而窗口回调负责发心跳 ping、
   * 跑告警检测器与挂起自恢复、给 `/yeow profile` 提供环形缓冲。窗口只能由每 tick 的
   * `onTick` 驱动——Folia 在 0.9.0 之前**从不调用** `onTick`，于是整条链路静默失效
   * （不告警、不重载、profile 永远 "Not enough data yet (0/5 windows)"）。
   *
   * <p>因此本探针就是「tick 插桩已接线」的端到端证据：启动后已有 >5s 活动，
   * 命令输出必须出现 `-- Yeow Profile (N x 1s windows) --`（N ≥ 5）。适配器负责把
   * `profile.enabled` 打开（否则命令只会提示 disabled——那是配置问题，不是插桩问题）。
   */
  const profilerProbe = async () => {
    if (typeof handle?.command !== 'function') {
      op(ui.color.yellow('profiler probe skipped: adapter has no console channel'));
      return;
    }
    const target = reports.has('e2e-tests') ? 'e2e-tests' : [...reports.keys()][0];
    if (!target) return; // 没有插件上报：没有可挂靠的结果集
    const from = consoleSeq.next;
    try {
      handle.command('/yeow profile');
      op(`console /yeow profile`);
    } catch (e) {
      addClientResults(target, [{ name: 'profile:window-data', ok: false, detail: e.message }]);
      return;
    }
    const hit = await waitForRecentLine(from, /-- Yeow Profile \((\d+) x 1s windows\) --/, 15_000);
    if (hit) {
      const n = Number(/\((\d+) x 1s windows\)/.exec(hit.line)[1]);
      addClientResults(target, [{
        name: 'profile:window-data', ok: true,
        info: `${n} x 1s windows aggregated — tick instrumentation is producing windows`,
      }]);
      return;
    }
    const notEnough = findRecentLine(from, /Not enough data yet \((\d+)\/5 windows\)/);
    const disabled = findRecentLine(from, /Full profiling is disabled/);
    addClientResults(target, [{
      name: 'profile:window-data', ok: false,
      detail: disabled
        ? 'profiling is disabled — the adapter did not write profile.enabled: true'
        : notEnough
          ? `only ${/\((\d+)\/5 windows\)/.exec(notEnough.line)[1]} window(s) after >5s of activity — `
            + 'tick instrumentation is not producing windows (on Folia: onTick never called)'
          : 'no /yeow profile output within 15s — console command channel or AdminCommand is broken',
    }]);
  };

  /**
   * 重载探针：`/yeow reload <plugin>` → 插件必须重新执行入口（再次 `/ready` 或再次 `/report`）。
   *
   * <p>覆盖此前完全没有 e2e 的整条链路：控制台指令通道（适配器 stdin）→ 运行时卸载/重建插件实体
   * （含平台资源清理）→ 插件重新注册事件/命令并重新执行入口。放在所有报告到齐之后执行：
   * 此刻插件空闲，重载它不会打断任何断言。
   *
   * <p>判据（取先满足者）：① 插件在 `/report` 里声明的 `reloadMarker` 日志行**再次出现**
   * （最快，推荐——对入口中间有等待的插件可能在毫秒级即可确认）；② 再次 `/ready`；③ 再次 `/report`。
   * 三者都等价于"插件重新执行了入口"，不同测试插件按自身形态选择。
   */
  const reloadProbe = async () => {
    if (typeof handle?.command !== 'function') {
      op(ui.color.yellow('reload probe skipped: adapter has no console channel'));
      return;
    }
    for (const name of expected) {
      if (!reports.has(name)) continue; // 没上报（未加载）的插件不重载
      if (unloadedByProbe.has(name)) {
        op(ui.color.dim(`reload probe skipped for ${name}: already unloaded by an earlier probe`));
        continue;
      }
      const r0 = readyCount.get(name) || 0;
      const p0 = reportCount.get(name) || 0;
      const marker = reloadMarkers.get(name) || null;
      const m0 = marker ? (markerHits.get(marker) || 0) : 0;
      const now = Date.now();
      const back = () => (marker != null && (markerHits.get(marker) || 0) > m0)
        || (readyCount.get(name) || 0) > r0
        || (reportCount.get(name) || 0) > p0;
      try {
        handle.command(`/yeow reload ${name}`);
        op(`console /yeow reload ${ui.color.bold(name)}`);
      } catch (e) {
        addClientResults(name, [{ name: 'reload:console-command', ok: false, detail: e.message }]);
        continue;
      }
      const ok = await waitFor(back, 30_000);
      addClientResults(name, [ok
        ? { name: 'reload:re-ready', ok: true, info: `reloaded + re-entered in ${Date.now() - now}ms${marker ? ' (log marker)' : ''}` }
        : { name: 'reload:re-ready', ok: false, detail: `plugin did not re-enter within 30s after /yeow reload ${name}` }]);
    }
  };

  const onLine = (line) => {
    // 落盘剥离 ANSI（服务器控制台自带 RGB 转义；日志文件保持纯文本可检索）
    if (opts.outfile) appendFileSync(opts.outfile, ui.stripAnsi(line) + '\n');
    if (opts.serverLog) process.stdout.write(line + '\n');
    else { tail.push(line); if (tail.length > MAX_TAIL) tail.shift(); }

    // 探针用的带序号副本（见 consoleSeq；profilerProbe 只在命令之后的新行里匹配）
    consoleRecent.push({ seq: consoleSeq.next++, line });
    if (consoleRecent.length > MAX_CONSOLE_RECENT) consoleRecent.shift();

    // 重载探针的"重新进入入口"信号（插件在 /report 里声明的 reloadMarker）：
    // 只累加**注册之后**出现的行，因此天然是单调计数、不会与旧行混淆。
    for (const [marker, n] of markerHits) if (line.includes(marker)) markerHits.set(marker, n + 1);
    const m = line.match(LOG_MARKER);
    if (m) logMarkers.add(`${m[1]}:${m[2]}`);
    // JS 侧上报（debug.report）：运行时打印的 `[插件] JS Error|Warning: …` 行——插件可在 /report 里
    // 用 expectJsReport(code) 声明要核验的 code（如 yeow-api 自动检测出的 event.write-after-release）。
    if (line.includes('JS Warning') || line.includes('JS Error')) {
      if (jsReports.size < 200) jsReports.add(line);
    }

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
  // 超时**必须在 adapter.start 之前武装**：服务端 jar 的定位/下载与 JVM 启动都在 start 内
  // 完成（可能访问网络），此前 timer 在 start 返回之后才设置，最容易挂住的阶段反而没有任何
  // 时限——配合下载无超时会永久卡死。
  const timer = setTimeout(() => { op(ui.color.yellow(`timeout after ${opts.timeout}s`)); finish(); }, opts.timeout * 1000);
  try {
    handle = await adapter.start({ pluginPackages: packages, onLine, onReady: connectClients, onExit: (code) => { op(ui.color.dim(`server exit ${code}`)); finish(); }, options: opts });
    await done;
  } catch (e) {
    clearTimeout(timer);
    report.hint(`start failed: ${e.message}`);
    if (handle) { try { handle.kill?.() ?? handle.stop(); } catch { /* ignore */ } }
    reportServer.close();
    return 1;
  }
  clearTimeout(timer);
  // 预警/自恢复时间源探针（见 profilerProbe）：所有报告到齐后、任何重载之前执行——
  // 此刻窗口已累积 >5s，正好覆盖"窗口真的在产出"（Folia tick 插桩的唯一端到端证据）。
  await profilerProbe();
  // 重载探针（见 reloadProbe）：所有报告到齐后、停服之前执行；
  // 紧随其后的清扫探针覆盖"热重载后 HTTP 挂起清扫仍然生效"（曾经失效的那条路径）。
  if (opts.reloadProbe) {
    const portUpdatesBefore = new Map(expected.map((n) => [n, pluginHttpPortUpdates.get(n) || 0]));
    // 顺序：命令归属探针依赖"插件**首次入口**注册的命令"，因此必须排在重载探针之前
    //（`/yeow reload` 会摘除命令与补全回调，缺陷会提前显形、落不到本探针的判定点上）。
    // 它会真正卸载 minimal，故重载探针据 unloadedByProbe 跳过它。
    await commandOwnershipProbe();
    await reloadProbe();
    await httpSweepProbe(portUpdatesBefore);
  }
  if (!opts.keep) await stopServer(handle, op);
  for (const c of clients) { try { c.disconnect(); } catch { /* ignore */ } }
  reportServer.close();

  return aggregate({ reports: [...reports.values()], expected, opts, log, tail, clients, clientCount, clientResults, logMarkers, jsReports });
}

/**
 * 优雅停止服务器，并在宽限期内没退出时**强制结束**。
 *
 * <p>`stop()` 只是往 stdin 写 `stop\n`：服务器卡住（例如插件把主线程堵死）时它不会退出，
 * 而子 JVM 会在测试进程 `process.exit()` 后继续存活——占着端口、锁着
 * `plugins/Yeow/*.yeow.zip`，下次运行就会以难解释的 `EPERM` / 端口占用失败。
 * 适配器提供 `exited()` 时按它判定；未提供则直接强杀（保守起见不无限等）。
 */
async function stopServer(handle, log, graceMs = 20_000) {
  try { handle.stop(); } catch (e) { log(ui.color.yellow(`stop failed: ${e.message}`)); }
  if (typeof handle.exited !== 'function') {
    try { handle.kill?.(); } catch { /* ignore */ }
    return;
  }
  const deadline = Date.now() + graceMs;
  while (Date.now() < deadline && !handle.exited()) await new Promise((r) => setTimeout(r, 200));
  if (handle.exited()) return;
  log(ui.color.yellow(`server did not stop within ${graceMs}ms — killing it`));
  try { handle.kill?.(); } catch { /* ignore */ }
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

/** 构建全部测试插件项目为 `.yeow.zip`，返回 [{name, path}] 与期望插件名列表。
 *  `noBuild=true` 时**复用**已有产物（矩阵并行：多个子进程同时构建同一 dist 目录会互相覆盖）。 */
function buildPackages(pluginsSrc, log, only, noBuild = false) {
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
    if (noBuild) {
      const zip = join(dir, 'dist', `${cfg.name}-${cfg.version}.yeow.zip`);
      if (!existsSync(zip)) throw new Error(`--no-build 但缺少已构建产物：${zip}（应先运行一次构建，例如 --build-only）`);
      packages.push({ name: cfg.name, path: zip });
    } else {
      packages.push({ name: cfg.name, path: buildPlugin(dir, log) });
    }
  }
  return { packages, expected };
}

function aggregate({ reports, expected, opts, log, tail, clients, clientCount, clientResults, logMarkers, jsReports = new Set() }) {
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
    const skipped = results.filter((r) => r.skipped).length;
    const badge = `${results.length} checks${skipped ? `, ${skipped} skipped` : ''}${failed ? `, ${failed} failed` : ''}`;
    report.section(title, badge);
    report.checks(results, { nameWidth, details: !!opts.details });
    return failed;
  };

  let totalOk = 0;
  let totalFail = 0;

  for (const rep of reports) {
    // 计数一律以逐条结果为准（`rep.ok`/`rep.fail` 是插件自计，重复累加会双计）
    const pluginSide = rep.results || [];
    const pluginFails = printResults(rep.plugin, pluginSide) + (pluginSide.length ? 0 : (rep.fail || 0));
    // 跳过项（本平台不可测）既不算通过也不算失败
    totalOk += pluginSide.filter((r) => r.ok && !r.skipped).length;
    totalFail += pluginFails;
    if (Array.isArray(rep.joined) && rep.joined.length) report.kv('joined', rep.joined.join(', '));
    printBench(rep, report);

    // 套件侧断言：假客户端协同 + httpServer 可达性 + log 通道标记可见性
    const suiteSide = [...(clientResults.get(rep.plugin) || [])];
    if (rep.logMarkers && typeof rep.logMarkers === 'object') {
      for (const [level, declared] of Object.entries(rep.logMarkers)) {
        // 同一级别可声明多条（如 log.* API 与 console.* 各一条），逐条独立核验
        for (const payload of Array.isArray(declared) ? declared : [declared]) {
          const hit = logMarkers.has(`${level}:${payload}`);
          suiteSide.push(hit
            ? { name: `log:${level}`, ok: true, info: `[e2e-log] ${level} ${payload} observed` }
            : { name: `log:${level}`, ok: false, detail: `marker not found in server output: [e2e-log] ${level} ${payload}` });
        }
      }
    }
    // JS 侧上报（debug.report）：插件声明要核验的 code 必须出现在运行时的 JS Error/Warning 行里
    if (Array.isArray(rep.jsReports)) {
      for (const code of rep.jsReports) {
        const hit = [...jsReports].find((l) => String(l).includes(code));
        suiteSide.push(hit
          ? { name: 'js-report', ok: true, info: `${code} observed: ${String(hit).trim().slice(0, 160)}` }
          : { name: 'js-report', ok: false, detail: `JS report '${code}' not found in server output (saw ${jsReports.size} JS Error/Warning lines)` });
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
