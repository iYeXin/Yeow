// e2e 测试插件入口（TypeScript + yeow-api，经 create-yeow 的 build.js 构建）。
//
// 编排：配置 → 静态套件 → POST /ready → 假客户端协同 → finalize（事件观测断言）→ 重套件（基准）→ POST /report。
// 每个能力一个模块（src/suites/*.ts），注册表见 src/suites/index.ts；
// 结果**经 HTTP 回传套件**（不再走日志哨兵）；日志仅用于观测（log 通道标记由套件侧核验）。
import { onLoad, eventSubscribe, log, Player } from 'yeow-api';
import { Recorder } from './lib/recorder.js';
import { state } from './lib/state.js';
import { discoverEndpoint, fetchConfig, postReady, postReport, clientNext } from './lib/report.js';
import { registerSharedProbeCommand } from './lib/probe-command.js';
import type { SuiteCtx } from './lib/suite.js';
import { SUITES } from './suites/index.js';
import { refreshTps, tickScaledMs, tpsText, waitAdaptive, waitFor, waitForAsync } from './lib/wait.js';

const NAME = 'e2e-tests';
/** 等客户端协同结束（它最后会断开 → playerQuit）的上限。 */
const QUIT_WAIT_MS = 60000;

const rec = new Recorder();

function err(e: unknown): string {
  return String((e as { message?: string })?.message ?? e);
}

onLoad(async () => {
  const ep = await discoverEndpoint();
  if (!ep) {
    log.error('[e2e] suite endpoint (plugins/<name>/e2e.json) not found — cannot report results');
    return;
  }

  let cfg;
  try {
    cfg = await fetchConfig(ep, NAME);
  } catch (e) {
    log.error(`[e2e] config fetch failed: ${err(e)}`);
    return;
  }

  const ctx: SuiteCtx = { rec, cfg, ep };
  state.ep = ep;
  await refreshTps(); // 填充 TPS 缓存（tickScaledMs / tpsText 只读缓存，不再同步查询）
  log.info(`[e2e] start: clients=${cfg.clients} blockBench=${cfg.blockBench} endpoint=:${ep.port}`);

  // 能力子集（套件 --suite=a,b）：只跑指定套件，便于定位单个能力
  let selected = SUITES;
  if (cfg.suites) {
    const unknown = cfg.suites.filter((n) => !SUITES.some((s) => s.name === n));
    if (unknown.length) rec.fail('suite-filter', `unknown suite name(s): ${unknown.join(', ')} (known: ${SUITES.map((s) => s.name).join(',')})`);
    selected = SUITES.filter((s) => cfg.suites!.includes(s.name));
    log.info(`[e2e] suite filter: ${selected.map((s) => s.name).join(', ') || '(none)'}`);
  }
  const expectQuit = selected.some((s) => s.name === 'events');

  // 重进入（套件的重载探针触发）：**只**重建 net 监听并立刻声明就绪。
  // 静态套件已在首次入口验证过，重跑只会拖慢探针、产生一堆无人查看的重复断言，
  // 并让停服时要等的入口工作变长。这里不产生断言——探针本身才是断言。
  // 例外：套件在重载**之后**还要派发 `e2eshared`（跨插件同名命令注销探针），
  // 命令注册会随卸载被平台清理，因此这里必须把它补回来（否则探针会因"命令不存在"假失败）。
  if (cfg.reentry) {
    await registerSharedProbeCommand();
    const net = selected.find((s) => s.name === 'net');
    if (net?.run) { try { await net.run(ctx); } catch { /* 探针不记录断言 */ } }
    try { await postReady(ep, NAME, state.httpPort || undefined); } catch { /* 同上 */ }
    return;
  }

  // 假玩家加入 → 交互套件（注册事件处理器 / 发起协同交互）
  eventSubscribe('playerJoin', (e) => {
    state.player = e.player;
    state.playerUuid = e.player?.uuid ?? '';
    void (async () => {
      // 事件载荷只带 uuid（协议刻意不内联玩家名）：要名字就 await getName() 或 snap()
      state.playerName = e.player ? await e.player.getName() : '';
      for (const s of selected) {
        if (!s.onJoin) continue;
        try { await s.onJoin(ctx); } catch (e2) { rec.fail(`${s.name}:onJoin`, e2); }
      }
      state.onJoinDone = true;
    })();
  });

  // 1) 静态套件（不含重套件）
  for (const s of selected) {
    if (!s.run || s.heavy) continue;
    try { await s.run(ctx); } catch (e) { rec.fail(`${s.name}:run`, e); }
  }

  // 2) 协同阶段：等交互套件就绪（客户端脚本依赖已注册的命令/事件与已打开的窗口）
  //    → 声明就绪（带自建 http server 端口）→ **逐用例请求**客户端执行（测试主进程驱动）
  //    重进入（套件的重载探针触发）时不再有假玩家，跳过交互等待与客户端循环，只重新声明就绪——
  //    否则会白等 `waitAdaptive` 的上限，而清扫探针正等着这次就绪带来的新端口。
  if (cfg.clients > 0) {
    if (!(await waitAdaptive(() => state.onJoinDone, 60000))) {
      rec.fail('interactive-ready', `onJoin suites did not finish within ${tickScaledMs(60000)}ms (playerUuid=${state.playerUuid || 'none'}, ${tpsText()})`);
    }
    try {
      await postReady(ep, NAME, state.httpPort || undefined);
    } catch (e) {
      rec.fail('ready', e);
    }

    // 客户端用例：**顺序由测试主进程持有**，插件逐个请求；主进程运行客户端并回传该用例结果。
    // 用例彼此独立、单例失败不影响后续；插件侧断言在随后的 finalize 阶段（事件观测）。
    for (let guard = 0; guard < 64; guard++) {
      let next;
      try {
        next = await clientNext(ep, NAME);
      } catch (e) {
        rec.fail('client-next', e);
        break;
      }
      if (!next || next.done) break;
      const tag = next.ok ? 'ok' : 'FAILED';
      log.info(`[e2e] client case ${next.case}: ${tag}${next.skipped?.length ? ` (skipped: ${next.skipped.length})` : ''}`);
    }

    // 协同结束判据：playerQuit 事件（quit 用例已断开客户端）或玩家离线
    //（`Player.get` 只返回在线玩家——离线即 null，因此不需要再读 online）
    const gone = await waitForAsync(async () => {
      if (state.observed.playerQuit) return true;
      try {
        const p = state.playerName ? await Player.get(state.playerName) : null;
        return !p;
      } catch { return true; }
    }, QUIT_WAIT_MS);
    if (!gone && expectQuit) rec.fail('player.quit-event', `no playerQuit within ${QUIT_WAIT_MS}ms (client collaboration did not complete)`);
  }

  // 3) 事件观测断言（无玩家时跳过 needsPlayer 套件）
  for (const s of selected) {
    if (!s.finalize) continue;
    if (s.needsPlayer && !state.player) continue;
    try { await s.finalize(ctx); } catch (e) { rec.fail(`${s.name}:finalize`, e); }
  }

  // 4) 重套件（基准）：放在协同之后，避免阻塞客户端交互
  for (const s of selected) {
    if (!s.run || !s.heavy) continue;
    try { await s.run(ctx); } catch (e) { rec.fail(`${s.name}:run`, e); }
  }

  if (cfg.clients > 0 && !state.player) {
    rec.fail('player.join', 'no player joined (fake client did not connect)');
  }

  const ok = rec.results.filter((r) => r.ok).length;
  await postReport(ep, {
    plugin: NAME,
    ok,
    fail: rec.results.length - ok,
    results: rec.results,
    joined: state.playerName ? [state.playerName] : [],
    bench: rec.meta.bench as unknown[] | undefined,
    blocks: rec.meta.blocks as unknown[] | undefined,
    tps: rec.meta.tps,
    logMarkers: rec.meta.logMarkers as Record<string, string | string[]> | undefined,
    // JS 侧上报（debug.report）核验：套件在服务器日志里找这些 code
    jsReports: rec.meta.jsReports as string[] | undefined,
    // 重载探针信号：本行在 onLoad 早期输出（静态套件之前），因此重载后可毫秒级确认
    reloadMarker: '[e2e] start',
  });
  log.info(`[e2e] report sent: ${ok} ok / ${rec.results.length - ok} fail`);
});
