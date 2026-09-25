import { World, getBlocks } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

/** 世界与方块：world 信息、方块读写往返（含还原）、material 列表。 */
export const worldSuite: Suite = {
  name: 'world',
  async run({ rec }) {
    rec.check('world-info', () => {
      const w = World.getSync('world');
      if (!w) throw new Error('world not found');
      const time = w.time;
      const env = w.environment;
      if (typeof time !== 'number') throw new Error('world.time');
      if (typeof env !== 'string' || !env) throw new Error('world.environment');
      return `name=${w.name} time=${time} env=${env}`;
    });

    rec.check('world-block', () => {
      const w = World.getSync('world');
      if (!w) throw new Error('world not found');
      const x = 0, y = 200, z = 0;
      const before = w.getBlockSync(x, y, z)?.type ?? 'minecraft:air';
      w.setBlockSync(x, y, z, 'minecraft:stone');
      const got = w.getBlockSync(x, y, z);
      if (!got || got.type !== 'minecraft:stone') throw new Error(`setBlock/getBlock mismatch: ${JSON.stringify(got?.type)}`);
      w.setBlockSync(x, y, z, before); // 还原
      return `stone round-trip at (0,200,0), restored to ${before}`;
    });

    await rec.checkAsync('material', async () => {
      const blocks = await getBlocks();
      if (!Array.isArray(blocks) || blocks.length === 0) throw new Error('getBlocks() empty');
      return `${blocks.length} blocks`;
    });
  },
};
