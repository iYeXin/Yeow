import type { Suite } from '../lib/suite.js';

const BENCH_ITERS = 5000;
const BENCH_WARMUP = 200;

interface BenchRow { name: string; n: number; mean: number; min: number; p50: number; p99: number; max: number }

function round(n: number, d = 3): number {
  const k = 10 ** d;
  return Math.round(n * k) / k;
}

function summarize(samples: number[]): Omit<BenchRow, 'name'> {
  const s = samples.slice().sort((a, b) => a - b);
  const n = s.length;
  const sum = s.reduce((a, b) => a + b, 0);
  const pick = (q: number): number => s[Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1))];
  return { n, mean: round(sum / n), min: round(s[0]), p50: round(pick(0.5)), p99: round(pick(0.99)), max: round(s[n - 1]) };
}

/** debug.payload 回显：载荷可为任意 JSON（含标量），故此处放宽 `$send` 的参数类型。 */
const sendPayload = (payload: unknown): unknown =>
  ($send as unknown as (channel: string, t: string | null, p: unknown) => unknown)('debug', 'payload', payload);

/** 同步往返基准（JS→Java→JS，debug.payload 回显）。 */
function benchOne(name: string, payload: unknown): BenchRow {
  for (let i = 0; i < BENCH_WARMUP; i++) sendPayload(payload);
  const samples = new Array<number>(BENCH_ITERS);
  for (let i = 0; i < BENCH_ITERS; i++) {
    const t0 = performance.now();
    sendPayload(payload);
    samples[i] = performance.now() - t0;
  }
  return { name, ...summarize(samples) };
}

/**
 * 异步往返基准：object 载荷内嵌 `cb`，测 Java→JS 的 `(t, p, r)` 下行回调路径
 * （与同步基准共用 debug.payload 回显，但结果经回调而非返回）。标量载荷无法内嵌 cb，故仅限 object。
 */
function benchOneAsync(name: string, payload: Record<string, unknown>, done: (b: BenchRow) => void): void {
  const samples = new Array<number>(BENCH_ITERS);
  const step = (i: number): void => {
    if (i >= BENCH_ITERS) { done({ name: `${name} async`, ...summarize(samples) }); return; }
    const t0 = performance.now();
    const cbId = _registerCallback(() => { samples[i] = performance.now() - t0; step(i + 1); });
    $send('debug', 'payload', { ...payload, cb: cbId });
  };
  const warm = (n: number): void => {
    if (n === 0) { step(0); return; }
    const cbId = _registerCallback(() => warm(n - 1));
    $send('debug', 'payload', { ...payload, cb: cbId });
  };
  warm(BENCH_WARMUP);
}

const NESTED = {
  id: 'a1b2c3d4-e5f6', n: 12345, f: 3.5, flag: true, nil: null,
  arr: [1, 2, 3, 4, 5, 6, 7, 8], obj: { a: 'x', b: 'y', c: { d: 'z' } },
};
const FLAT8 = { a: 1, b: 2, c: 3, d: 'x', e: 'y', f: true, g: false, h: null };

/** 通信层基准：同步（6 种载荷）+ 异步下行（3 种载荷），结果随报告回传。 */
export const benchSuite: Suite = {
  name: 'bench',
  heavy: true,
  async run({ rec }) {
    const rows: BenchRow[] = [
      benchOne('empty', {}),
      benchOne('nested', NESTED),
      benchOne('flat8', FLAT8),
      benchOne('array x100', Array.from({ length: 100 }, (_, i) => i)),
      benchOne('string 1KB', 'a'.repeat(1024)),
      benchOne('world.setBlock', { type: 'world.setBlock', params: { world: 'world', x: 100, y: 60, z: 100, blockType: 'minecraft:air' } }),
    ];
    for (const [n, pl] of [['empty', {}], ['nested', NESTED], ['flat8', FLAT8]] as [string, Record<string, unknown>][]) {
      rows.push(await new Promise<BenchRow>((res) => benchOneAsync(n, pl, res)));
    }
    rec.meta.bench = rows;
    rec.check('bench', () => {
      const bad = rows.filter((r) => !Number.isFinite(r.mean) || r.n !== BENCH_ITERS);
      if (bad.length) throw new Error(`invalid bench rows: ${bad.map((r) => r.name).join(',')}`);
      return `${rows.length} payloads × ${BENCH_ITERS} iters`;
    });
  },
};
