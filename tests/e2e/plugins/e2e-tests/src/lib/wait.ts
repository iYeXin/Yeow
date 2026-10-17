import { getTps } from 'yeow-api';

/** 等待辅助：事件驱动的断言都在有界时间内完成，避免套件超时而非失败。 */
export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 轮询等待条件成立；超时返回 false（由调用方决定记失败还是降级）。 */
export async function waitFor(cond: () => boolean, timeoutMs: number, stepMs = 50): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (cond()) return true;
    await sleep(stepMs);
  }
  return cond();
}

/** 异步条件版 `waitFor`（条件本身需要一次往返，如 `await Player.get(...)`）。 */
export async function waitForAsync(cond: () => Promise<boolean>, timeoutMs: number, stepMs = 50): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await cond()) return true;
    await sleep(stepMs);
  }
  return cond();
}

/**
 * TPS 缓存：TPS 查询本身是异步任务，而 `tickScaledMs` / `tpsText` 是**同步诊断函数**
 * （用于计算超时与拼失败信息）。这里在进入等待前刷新一次缓存，两个函数只读缓存——
 * 既保留了负载自适应，也不再需要同步入口。
 */
let _tps1m: number | null = null;

/** 刷新 TPS 缓存（不可用/失败 → null；Folia 无全局 TPS）。 */
export async function refreshTps(): Promise<void> {
  try {
    const t = await getTps();
    _tps1m = t && Number.isFinite(t.tps1m) ? t.tps1m : null;
  } catch {
    _tps1m = null;
  }
}

/**
 * 负载自适应超时（**只放大等待，不放宽断言**）：TPS 越低，同样 tick 数需要的真实时间越长。
 * 拿不到 TPS（Folia 无全局 TPS）或 TPS 正常时返回基准值；放大有上界，避免把真正的失败拖成超时。
 */
export function tickScaledMs(baseMs: number, { capMs = 60000, minTps = 2, maxFactor = 6 } = {}): number {
    const tps = _tps1m;
    if (!tps || tps <= 0) return baseMs;
    const factor = Math.min(maxFactor, Math.max(1, 20 / Math.max(tps, minTps)));
    return Math.min(capMs, Math.round(baseMs * factor));
}

/** 同步条件 + 自适应超时（语义仍是"必须发生"，只是允许低 TPS 下更久）。 */
export async function waitAdaptive(cond: () => boolean, baseMs: number, stepMs = 100): Promise<boolean> {
    await refreshTps();
    return waitFor(cond, tickScaledMs(baseMs), stepMs);
}

/**
 * 异步探测 + 自适应超时：返回首个"真值"结果，超时返回 null。
 * 用于**就绪等待**（例如 spawnEntity 之后等实体真正可取到）；不做"重试到通过"——
 * 超时由调用方按失败处理并输出诊断。
 */
export async function waitAdaptiveAsync<T>(
    probe: () => Promise<T | null | undefined | false>,
    baseMs: number,
    stepMs = 250,
): Promise<T | null> {
    await refreshTps();
    const deadline = Date.now() + tickScaledMs(baseMs);
    for (;;) {
        try {
            const r = await probe();
            if (r) return r as T;
        } catch {
            /* 探测本身失败（世界/区块尚未就绪）→ 继续等 */
        }
        if (Date.now() >= deadline) return null;
        await sleep(stepMs);
    }
}

/** 诊断用 TPS 文本（失败信息里带上，便于区分"负载导致晚到"与"真的没发生"）。读缓存。 */
export function tpsText(): string {
    return _tps1m != null ? 'tps1m=' + _tps1m.toFixed(2) : 'tps=n/a';
}
