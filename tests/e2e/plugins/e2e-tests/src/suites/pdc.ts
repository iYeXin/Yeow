import {
  pdcSet, pdcGet, pdcHas, pdcRemove, pdcKeys, pdcGetAll,
  pdcSetBlock, pdcGetBlock, pdcHasBlock, pdcRemoveBlock, pdcKeysBlock, pdcGetAllBlock, World,
} from 'yeow-api';
import { state } from '../lib/state.js';
import type { Suite } from '../lib/suite.js';

const KEY = 'e2e-key';           // 裸键 → 插件命名空间（e2e-tests:e2e-key）；getAll 只覆盖该命名空间且返回裸键
const KEY_FULL = 'e2e-tests:e2e-key'; // keys 返回完整命名空间形式
const EXPLICIT = 'e2e:explicit'; // 显式命名空间键：get/has/keys 可见，getAll 不含（命名空间语义）
const VALUE = { n: 42, s: 'pdc', nested: { ok: true } };
const TILE = [0, 200, 3] as const;   // 箱子（tile entity）——方块 PDC 的合法目标
const PLAIN = [0, 200, 2] as const;  // 石头（非 tile entity）——必须显式报错

const errMsg = (e: unknown): string => String((e as { message?: string })?.message ?? e);

/** 在世界坐标放置方块（无论断言是否失败都要还原，保持世界整洁）。 */
async function withBlock<T>(x: number, y: number, z: number, type: string, body: () => Promise<T>): Promise<T> {
  const w = await World.get('world');
  if (!w) throw new Error('world not found');
  await w.setBlock(x, y, z, type);
  try {
    return await body();
  } finally {
    await w.setBlock(x, y, z, 'minecraft:air');
  }
}

/**
 * PDC（PersistentDataContainer）：玩家与方块两条路径的写入/读取/JSON 往返/列举/删除 + 命名空间语义。
 *
 * 方块 PDC 的语义（两个平台一致，不容降级）：
 * - **tile entity**（箱子/熔炉/告示牌/木桶…）→ 正常读写；
 * - **非 tile entity**（石头/空气…）→ 显式报错：Bukkit 的 `BlockState` 不是 `PersistentDataHolder`，
 *   只有 `TileState` 能承载 PDC。注意 `World` **是** `PersistentDataHolder`——早期实现在方块分支
 *   落空后会落到 world 分支，把方块 PDC 静默写进世界 PDC（跨坐标共享、读回假值）；Folia 则返回
 *   null（静默失败）。两者都是缺陷，已修复并由此用例守护。
 */
export const pdcSuite: Suite = {
  name: 'pdc',
  async run({ rec }) {
    // 非 tile entity：必须显式失败（而不是静默写入世界 PDC / 静默返回 null）
    await rec.checkAsync('pdc-block-requires-tile-entity', async () => {
      const [x, y, z] = PLAIN;
      return withBlock(x, y, z, 'minecraft:stone', async () => {
        const w = (await World.get('world'))!;
        try {
          await pdcSetBlock(w.name, x, y, z, KEY, VALUE);
          throw new Error('block PDC on a non-tile block must fail');
        } catch (e) {
          const msg = errMsg(e);
          if (!/tile entity/.test(msg)) throw e;
          return msg.slice(0, 92);
        }
      });
    });

    // tile entity（箱子）：写入 → 读取 → has/keys/getAll → 删除 全程往返
    await rec.checkAsync('pdc-block', async () => {
      const [x, y, z] = TILE;
      return withBlock(x, y, z, 'minecraft:chest', async () => {
        const w = (await World.get('world'))!;
        await pdcSetBlock(w.name, x, y, z, KEY, VALUE);
        const got = await pdcGetBlock<typeof VALUE>(w.name, x, y, z, KEY);
        if (!got || got.n !== VALUE.n || got.nested.ok !== true) throw new Error(`block pdc mismatch: ${JSON.stringify(got)}`);
        if (!(await pdcHasBlock(w.name, x, y, z, KEY))) throw new Error('hasBlock false after set');
        const all = await pdcGetAllBlock(w.name, x, y, z);
        if (!(KEY in all)) throw new Error(`getAllBlock missing key: ${JSON.stringify(Object.keys(all))}`);
        const ks = await pdcKeysBlock(w.name, x, y, z);
        if (!ks.includes(KEY_FULL)) throw new Error(`keysBlock missing ${KEY_FULL}: ${JSON.stringify(ks)}`);
        await pdcRemoveBlock(w.name, x, y, z, KEY);
        if (await pdcHasBlock(w.name, x, y, z, KEY)) throw new Error('removeBlock left the key behind');
        return `chest (${x},${y},${z}) round-trip ok (${JSON.stringify(got)})`;
      });
    });

    // 命名空间语义：显式 `ns:key` 对 keys 可见，但不属于本插件命名空间 → getAll 不含
    await rec.checkAsync('pdc-namespace', async () => {
      const [x, y, z] = TILE;
      return withBlock(x, y, z, 'minecraft:barrel', async () => {
        const w = (await World.get('world'))!;
        await pdcSetBlock(w.name, x, y, z, EXPLICIT, VALUE);
        const ks = await pdcKeysBlock(w.name, x, y, z);
        if (!ks.includes(EXPLICIT)) throw new Error(`keysBlock missing explicit key: ${JSON.stringify(ks)}`);
        const all = await pdcGetAllBlock(w.name, x, y, z);
        if (EXPLICIT in all) throw new Error('getAll should only cover the plugin namespace');
        await pdcRemoveBlock(w.name, x, y, z, EXPLICIT);
        return `explicit ${EXPLICIT} visible to keys, excluded from getAll`;
      });
    });
  },

  async onJoin({ rec }) {
    const uuid = state.player?.uuid;
    if (!uuid) return;

    await rec.checkAsync('pdc-player', async () => {
      await pdcSet(uuid, KEY, VALUE);
      const got = await pdcGet<typeof VALUE>(uuid, KEY);
      if (!got || got.n !== VALUE.n || got.nested.ok !== true) throw new Error(`player pdc mismatch: ${JSON.stringify(got)}`);
      if (!(await pdcHas(uuid, KEY))) throw new Error('has false after set');
      const all = await pdcGetAll(uuid);
      if (!(KEY in all)) throw new Error(`getAll missing key: ${JSON.stringify(Object.keys(all))}`);
      const ks = await pdcKeys(uuid);
      if (!ks.includes(KEY_FULL)) throw new Error(`keys missing ${KEY_FULL}: ${JSON.stringify(ks)}`);
      await pdcRemove(uuid, KEY);
      if (await pdcHas(uuid, KEY)) throw new Error('remove left the key behind');
      return `uuid=${uuid} round-trip ok`;
    });
  },
};
