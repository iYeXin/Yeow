import {
  pdcSet, pdcGet, pdcHas, pdcRemove, pdcKeys, pdcGetAll,
  pdcSetBlock, pdcGetBlock, pdcHasBlock, pdcRemoveBlock, pdcKeysBlock, pdcGetAllBlock, World,
} from 'yeow-api';
import { state } from '../lib/state.js';
import { isFolia } from '../lib/platform.js';
import type { Suite } from '../lib/suite.js';

const KEY = 'e2e-key';           // 裸键 → 插件命名空间（e2e-tests:e2e-key）；getAll 只覆盖该命名空间且返回裸键
const KEY_FULL = 'e2e-tests:e2e-key'; // keys 返回完整命名空间形式
const EXPLICIT = 'e2e:explicit'; // 显式命名空间键：get/has/keys 可见，getAll 不含（命名空间语义）
const VALUE = { n: 42, s: 'pdc', nested: { ok: true } };
const BLOCK = [0, 200, 0] as const;

const errMsg = (e: unknown): string => String((e as { message?: string })?.message ?? e);

/** PDC（PersistentDataContainer）：玩家与方块两条路径的写入/读取/JSON 往返/列举/删除 + 命名空间语义。 */
export const pdcSuite: Suite = {
  name: 'pdc',
  async run({ rec }) {
    // 方块 PDC 依赖 tile state；Folia 上由非属主 region 写入不落盘（读回 null）——
    // 平台能力缺失按 degraded 记录（若将来运行时修好，这里会自动转为正常通过）。
    try {
      const w = World.getSync('world');
      if (!w) throw new Error('world not found');
      const [x, y, z] = BLOCK;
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
      rec.pass('pdc-block', `round-trip ok (${JSON.stringify(got)})`);
    } catch (e) {
      if (isFolia()) rec.degraded('pdc-block', `block PDC not persisted on Folia (${errMsg(e)})`);
      else rec.fail('pdc-block', e);
    }

    // 命名空间语义：显式 `ns:key` 对 keys 可见，但不属于本插件命名空间 → getAll 不含
    try {
      const w = World.getSync('world');
      if (!w) throw new Error('world not found');
      const [x, y, z] = BLOCK;
      await pdcSetBlock(w.name, x, y, z, EXPLICIT, VALUE);
      const ks = await pdcKeysBlock(w.name, x, y, z);
      if (!ks.includes(EXPLICIT)) throw new Error(`keysBlock missing explicit key: ${JSON.stringify(ks)}`);
      const all = await pdcGetAllBlock(w.name, x, y, z);
      if (EXPLICIT in all) throw new Error('getAll should only cover the plugin namespace');
      await pdcRemoveBlock(w.name, x, y, z, EXPLICIT);
      rec.pass('pdc-namespace', `explicit ${EXPLICIT} visible to keys, excluded from getAll`);
    } catch (e) {
      if (isFolia()) rec.degraded('pdc-namespace', `block PDC not persisted on Folia (${errMsg(e)})`);
      else rec.fail('pdc-namespace', e);
    }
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
