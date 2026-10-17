// 假客户端「协同」执行器：按 `interactions.mjs` 的步骤清单，**逐个用例**驱动客户端，
// 并在进程内断言协议侧可观测的结果（与插件侧断言互补：同一行为两侧各验一次）。
//
// 与旧实现的区别：
//   1. 不再是"一次跑完整条固定时间线"——改由**测试主进程**持有用例顺序，逐用例运行（见 suite.mjs）；
//   2. 每步是**事件驱动闭环**——`send` 前登记服务端事件等待器，发送后等待（插件经 POST /event 上报）；
//   3. 用例之间**互不影响**：单步失败被就地记录，不中断后续步骤，也不影响其它用例。
import { color } from '../lib/theme.mjs';
import { stepsForCase } from './interactions.mjs';

/**
 * 运行**一个**客户端用例的全部步骤，返回该用例的结果（不抛错——失败逐条记录）。
 * @param {string} caseId 用例名（= 插件的套件名 / interactions 的 suite）
 * @param {{client:object, cfg:object, log:Function, ack:Function}} deps
 * @returns {Promise<{results:Array, skipped:string[]}>}
 */
export async function runClientCase(caseId, { client, cfg, log, ack }) {
  const results = [];
  const skipped = [];
  const lg = (m) => log(`${color.dim('[e2e]')} ${color.dim('client')} ${m}`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const steps = stepsForCase(caseId);
  if (!client) {
    for (const s of steps) results.push({ name: `client:${s.id}`, ok: false, detail: 'no fake client connected' });
    return { results, skipped };
  }

  const caps = cfg?.caps ?? client?.caps ?? {};
  const waitAck = ack ?? (() => Promise.resolve({ ok: false, error: 'no ack channel' }));
  const observe = async (packet, pred, timeoutMs, errMsg) => {
    const p = await client.waitFor(packet, pred, timeoutMs);
    if (p === undefined) throw new Error(errMsg || `no ${packet} within ${timeoutMs}ms`);
    return p;
  };
  const ctx = { client, caps, log, sleep, observe, ack: waitAck };

  const record = async (name, fn) => {
    try {
      const info = await fn();
      results.push({ name: `client:${name}`, ok: true, info: info ?? undefined });
    } catch (e) {
      results.push({ name: `client:${name}`, ok: false, detail: String(e?.message ?? e) });
    }
  };

  for (const step of steps) {
    const why = step.skip?.(caps);
    if (why) { skipped.push(`client:${step.id} (${why})`); continue; }
    await record(step.id, () => step.run(ctx));
  }

  await sleep(400); // 用例内收尾静置：让最后一批事件抵达插件
  if (skipped.length) lg(`${caseId}: skipped ${skipped.join(', ')}`);
  return { results, skipped };
}
