import { World, getTps, postBatch } from 'yeow-api';
import type { World as WorldType, TpsInfo, BatchTask } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

// 区域两角 x1,y1,z1 .. x2,y2,z2（逐轴取 min/max）。x 从 -150 到 149 跨越 x=0，
// 使区域横跨多个 Folia Region/区块边界。先批量读回原方块，设为空气作基准/预热，
// 再按 sync / async / batch 三种模式分别计时 stone 与 air 两趟，最后按原方块还原世界。
const BLOCK_A: [number, number, number] = [-150, -5, 10];
const BLOCK_B: [number, number, number] = [149, 4, 9];
const BLOCK_BATCH = 200;

interface BlockRow { mode: string; pass: string; blocks: number; totalMs: number; perOpMs: number; perSec: number }
interface BlockTps { available: boolean; before: TpsInfo | null; after: TpsInfo | null; min1m: number | null; elapsedMs: number }

const rows: BlockRow[] = [];

/** 读取 TPS；平台不支持（任务缺失，或返回 null 如 Folia）时返回 null，基准降级不失败。 */
async function readTps(): Promise<TpsInfo | null> {
  try {
    const t = await getTps();
    if (t && typeof t.tps1m === 'number' && Number.isFinite(t.tps1m)) return t;
  } catch { /* platform without TPS */ }
  return null;
}

function regionCoords(): Array<[number, number, number]> {
  const xs = [Math.min(BLOCK_A[0], BLOCK_B[0]), Math.max(BLOCK_A[0], BLOCK_B[0])];
  const ys = [Math.min(BLOCK_A[1], BLOCK_B[1]), Math.max(BLOCK_A[1], BLOCK_B[1])];
  const zs = [Math.min(BLOCK_A[2], BLOCK_B[2]), Math.max(BLOCK_A[2], BLOCK_B[2])];
  const out: Array<[number, number, number]> = [];
  for (let x = xs[0]; x <= xs[1]; x++)
    for (let y = ys[0]; y <= ys[1]; y++)
      for (let z = zs[0]; z <= zs[1]; z++) out.push([x, y, z]);
  return out;
}

async function readRegion(world: WorldType, coords: Array<[number, number, number]>): Promise<string[]> {
  const types = new Array<string>(coords.length);
  for (let i = 0; i < coords.length; i += BLOCK_BATCH) {
    const end = Math.min(i + BLOCK_BATCH, coords.length);
    const tasks: BatchTask[] = [];
    for (let k = i; k < end; k++) {
      const [x, y, z] = coords[k];
      tasks.push({ type: 'world.getBlock', params: { world: world.name, x, y, z } });
    }
    const res = await postBatch<{ type?: string }>(tasks);
    for (let k = i; k < end; k++) types[k] = (res[k - i] && res[k - i].type) || 'minecraft:air';
  }
  return types;
}

async function batchSet(world: WorldType, coords: Array<[number, number, number]>, blockType: (i: number) => string): Promise<void> {
  for (let i = 0; i < coords.length; i += BLOCK_BATCH) {
    const end = Math.min(i + BLOCK_BATCH, coords.length);
    const tasks: BatchTask[] = [];
    for (let k = i; k < end; k++) {
      const [x, y, z] = coords[k];
      tasks.push({ type: 'world.setBlock', params: { world: world.name, x, y, z, blockType: blockType(k) } });
    }
    await postBatch(tasks);
  }
}

function record(mode: string, pass: string, n: number, totalMs: number): void {
  rows.push({
    mode, pass, blocks: n,
    totalMs: Math.round(totalMs),
    perOpMs: Math.round((totalMs / n) * 1000) / 1000,
    perSec: totalMs > 0 ? Math.round((n * 1000) / totalMs) : 0,
  });
}

/**
 * 同步循环（**机制基线**）：每方块一次同步调用；每 2048 块 setTimeout(0) 让出消息循环，
 * 避免长时间占用 JS 线程导致心跳饥饿（plugin.hung）。
 *
 * 这里是**唯一**保留的同步调用点：`*Sync` 已从 API 移除，基线改为手写 `$send`
 * （同步请求/响应机制仍在运行时内部——这行同时验证该规范入口没有被删掉）。
 */
async function syncSetLoop(world: WorldType, coords: Array<[number, number, number]>, blockType: string): Promise<number> {
  const t0 = performance.now();
  for (let i = 0; i < coords.length; i++) {
    const [x, y, z] = coords[i];
    $send('task', 'world.setBlock', { params: { world: world.name, x, y, z, blockType } });
    if ((i & 2047) === 2047) await new Promise((r) => setTimeout(r, 0));
  }
  return performance.now() - t0;
}

async function asyncSetLoop(world: WorldType, coords: Array<[number, number, number]>, blockType: string): Promise<number> {
  const t0 = performance.now();
  for (const [x, y, z] of coords) await world.setBlock(x, y, z, blockType);
  return performance.now() - t0;
}

/**
 * 快速探针：y=100 处 6×6=36 方块，stone/air 两趟。总耗时 > 500ms（或超时）则判定平台过慢，
 * 跳过完整基准并失败——避免在不适宜平台上耗时过长（如某些 Folia 场景）。
 */
async function probeBlockSpeed(world: WorldType): Promise<boolean> {
  const coords: Array<[number, number, number]> = [];
  for (let x = 0; x <= 5; x++) for (let z = 0; z <= 5; z++) coords.push([x, 100, z]);
  const work = (async (): Promise<number> => {
    await batchSet(world, coords, () => 'minecraft:air');
    const t = performance.now();
    await batchSet(world, coords, () => 'minecraft:stone');
    await batchSet(world, coords, () => 'minecraft:air');
    return performance.now() - t;
  })();
  const timeout = new Promise<number>((r) => setTimeout(() => r(Number.POSITIVE_INFINITY), 500));
  return (await Promise.race([work, timeout])) <= 500;
}

/**
 * 方块基准（由套件配置启用：GET /config 的 blockBench；`--no-block-bench` 时为 false）。
 */
export const blockBenchSuite: Suite = {
  name: 'block-bench',
  heavy: true,
  async run({ rec, cfg }) {
    if (!cfg.blockBench) return;

    const t0 = performance.now();
    let tps: BlockTps | null = null;
    try {
      const world = await World.get('world');
      if (!world) throw new Error('world not found');
      if (!(await probeBlockSpeed(world))) {
        throw new Error('block speed probe failed: 36 blocks stone+air exceeded 500ms — skipping full block bench');
      }
      const coords = regionCoords();
      const n = coords.length;

      const tpsBefore = await readTps();
      let minTps1m: number | null = tpsBefore ? tpsBefore.tps1m : null;
      const sampleTps = async (): Promise<void> => {
        const t = await readTps();
        if (t && (minTps1m == null || t.tps1m < minTps1m)) minTps1m = t.tps1m;
      };

      const original = await readRegion(world, coords);
      await batchSet(world, coords, () => 'minecraft:air'); // 基准 + 预热（不计时）

      record('sync', 'stone', n, await syncSetLoop(world, coords, 'minecraft:stone')); await sampleTps();
      record('sync', 'air', n, await syncSetLoop(world, coords, 'minecraft:air')); await sampleTps();
      record('async', 'stone', n, await asyncSetLoop(world, coords, 'minecraft:stone')); await sampleTps();
      record('async', 'air', n, await asyncSetLoop(world, coords, 'minecraft:air')); await sampleTps();
      record('batch', 'stone', n, await batchSetTimed(world, coords, 'minecraft:stone')); await sampleTps();
      record('batch', 'air', n, await batchSetTimed(world, coords, 'minecraft:air')); await sampleTps();

      await batchSet(world, coords, (i) => original[i]); // 还原世界
      const tpsAfter = await readTps();
      tps = { available: !!(tpsBefore || tpsAfter), before: tpsBefore, after: tpsAfter, min1m: minTps1m, elapsedMs: performance.now() - t0 };

      rec.meta.blocks = rows;
      rec.meta.tps = tps;
      rec.pass('block-bench', `${rows.length} rows, ${Math.round(performance.now() - t0)}ms wall`);
    } catch (e) {
      rec.fail('block-bench', e);
      if (rows.length) rec.meta.blocks = rows;
    }
  },
};

async function batchSetTimed(world: WorldType, coords: Array<[number, number, number]>, blockType: string): Promise<number> {
  const t0 = performance.now();
  await batchSet(world, coords, () => blockType);
  return performance.now() - t0;
}
