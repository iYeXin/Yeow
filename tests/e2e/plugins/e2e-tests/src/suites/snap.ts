import { Entity, World } from 'yeow-api';
import type { Suite } from '../lib/suite.js';
import { state } from '../lib/state.js';

/**
 * 只读快照（`player.snap` / `entity.snap` / `world.snap`）。
 *
 * 快照是"删掉同步属性访问器"之后读取**多个字段**的推荐姿势：一次往返、之后全是本地读取。
 * 本套件覆盖三件事：字段完整性与内部一致性、JSON 可序列化、**快照是副本**（后续状态变化不回溯）。
 */
export const snapSuite: Suite = {
  name: 'snap',
  needsPlayer: true,

  async run({ rec }) {
    await rec.checkAsync('world-snap', async () => {
      const w = await World.get('world');
      if (!w) throw new Error('world not found');
      const s = await w.snap();

      if (s.name !== 'world') throw new Error(`name=${s.name}`);
      if (typeof s.time !== 'number' || typeof s.fullTime !== 'number') throw new Error('time/fullTime not numbers');
      if (s.fullTime < s.time) throw new Error(`fullTime ${s.fullTime} < time ${s.time}`);
      if (typeof s.seed !== 'number') throw new Error('seed not a number');
      if (!s.environment) throw new Error('environment empty');
      if (!s.border || typeof s.border.size !== 'number' || s.border.size <= 0) throw new Error('border.size invalid');
      if (!s.spawnLocation || s.spawnLocation.world !== 'world') throw new Error('spawnLocation.world invalid');

      const rules = Object.keys(s.gameRules ?? {});
      if (rules.length === 0) throw new Error('gameRules empty');
      const keep = s.gameRule('keepInventory') ?? s.gameRule('KEEP_INVENTORY');
      if (typeof keep !== 'string') throw new Error('gameRule(keepInventory) not found');

      if (!Object.isFrozen(s)) throw new Error('snapshot not frozen');
      const j = JSON.parse(JSON.stringify(s)) as { name: string; spawnLocation?: { x?: number } };
      if (j.name !== 'world' || typeof j.spawnLocation?.x !== 'number') throw new Error('JSON round-trip failed');

      return `t=${s.time}/${s.fullTime} env=${s.environment} rules=${rules.length} border=${s.border.size}`;
    });
  },

  async onJoin({ rec }) {
    await rec.checkAsync('player-snap', async () => {
      const p = state.player!;
      const s = await p.snap();

      if (s.uuid !== state.playerUuid) throw new Error(`uuid=${s.uuid}`);
      if (s.name !== state.playerName) throw new Error(`name=${s.name} (expected ${state.playerName})`);
      if (s.type !== 'minecraft:player') throw new Error(`type=${s.type}`);
      if (typeof s.health !== 'number') throw new Error('health not a number');
      const maxHealth = s.maxHealth ?? 0;
      if (maxHealth <= 0) throw new Error(`maxHealth=${s.maxHealth}`);
      if (s.health > maxHealth) throw new Error('health > maxHealth');
      if (!s.isAlive()) throw new Error('isAlive() false');
      if (!s.gamemode) throw new Error('gamemode empty');
      if (s.location.world !== 'world') throw new Error(`location.world=${s.location.world}`);
      if (s.distanceTo(s.location) > 1e-9) throw new Error('distanceTo(self) != 0');
      if (!Object.isFrozen(s) || !Object.isFrozen(s.location)) throw new Error('snapshot/location not frozen');

      const j = JSON.parse(JSON.stringify(s)) as { location?: { x?: number }; name?: string };
      if (typeof j.location?.x !== 'number' || j.name !== state.playerName) throw new Error('JSON round-trip failed');

      return `${s.name} ${s.gamemode} hp=${s.health}/${s.maxHealth} @${s.location.x},${s.location.y},${s.location.z}`;
    });

    await rec.checkAsync('entity-snap', async () => {
      const e = await Entity.get(state.playerUuid);
      if (!e) throw new Error('Entity.get(player) returned null');
      const s = await e.snap();

      if (s.uuid !== state.playerUuid) throw new Error(`uuid=${s.uuid}`);
      if (s.type !== 'minecraft:player') throw new Error(`type=${s.type}`);
      if (!s.isLiving()) throw new Error('player snapshot is not living');
      if (typeof s.health !== 'number') throw new Error('health missing');
      if (!s.boundingBox || s.boundingBox.maxY <= s.boundingBox.minY) throw new Error('boundingBox invalid');
      if (!Array.isArray(s.passengers)) throw new Error('passengers not an array');
      if (s.velocity.x === undefined) throw new Error('velocity.x missing');

      // 与玩家快照同源：同一实体的位置应几乎一致
      const p = await state.player!.snap();
      if (s.distanceTo(p.location) > 2) {
        throw new Error(`entity/player snapshot disagree by ${s.distanceTo(p.location).toFixed(2)} blocks`);
      }
      return `type=${s.type} hp=${s.health} bbH=${(s.boundingBox.maxY - s.boundingBox.minY).toFixed(2)}`;
    });

    await rec.checkAsync('snap-is-copy', async () => {
      const p = state.player!;
      const before = await p.snap();
      const orig = before.health ?? 20;
      const max = before.maxHealth ?? 20;
      const target = Math.max(1, Math.min(orig === 10 ? 5 : 10, max));
      await p.setHealth(target);
      try {
        const after = await p.snap();
        if (after.health !== target) throw new Error(`setHealth not applied: ${after.health} != ${target}`);
        if (before.health !== orig) throw new Error(`old snapshot mutated: ${before.health} != ${orig}`);
      } finally {
        await p.setHealth(orig); // 测试不改变持久状态
      }
      return `old snapshot stayed ${orig}, live moved to ${target}, restored`;
    });
  },
};
