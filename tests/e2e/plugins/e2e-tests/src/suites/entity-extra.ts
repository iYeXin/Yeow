import { LivingEntity, World } from 'yeow-api';
import { sleep, tpsText, waitAdaptiveAsync } from '../lib/wait.js';
import { groundY, safeStand, spawnBlockText } from '../lib/terrain.js';
import type { Suite } from '../lib/suite.js';

/**
 * 实体操作面（常用任务类型）：自定义名/可见性/发光/静默/重力/无敌/包围盒/乘客/载具/类型/所在世界，
 * 以及药水效果的增删查。客户端观测 entity_metadata / set_passengers / entity_effect。
 */
export const entityExtraSuite: Suite = {
  name: 'entity-extra',
  async run({ rec }) {
    const w = await World.get('world');
    if (!w) throw new Error('world not found');
      const spot = await safeStand(w, 9.5, 9.5);
      const uuid = await w.spawnEntity('minecraft:pig', spot.x, spot.y, spot.z);
    if (!uuid) throw new Error('spawnEntity returned null');
      const pig = await waitAdaptiveAsync(async () => await LivingEntity.get(uuid), 10000);
      if (!pig) throw new Error(`LivingEntity.get(${uuid}) returned null after wait (${tpsText()}, ${await spawnBlockText(w, spot.x, spot.y, spot.z)}, ${spot.note})`);

    try {
      await rec.checkAsync('entity-name-flags', async () => {
        await pig.setCustomName('E2E-PIG');
        await pig.setCustomNameVisible(true);
        await pig.setGlowing(true);
        await pig.setSilent(true);
        await pig.setGravity(false);
        await pig.setInvulnerable(true);
        const name = await pig.getCustomName();
        if (name !== 'E2E-PIG') throw new Error(`getCustomName = ${JSON.stringify(name)}`);
        if (!(await pig.isGlowing())) throw new Error('isGlowing = false after setGlowing(true)');
        if (!(await pig.isSilent())) throw new Error('isSilent = false after setSilent(true)');
        if (await pig.hasGravity()) throw new Error('hasGravity = true after setGravity(false)');
        if (!(await pig.isInvulnerable())) throw new Error('isInvulnerable = false after setInvulnerable(true)');
        return `name=${name} glowing/silent/invulnerable=true gravity=false`;
      });

      await rec.checkAsync('entity-info', async () => {
        const type = await pig.getType();
        const world = await pig.getWorld();
        const box = await pig.getBoundingBox();
        const passengers = await pig.getPassengers();
        const vehicle = await pig.getVehicle();
        if (!String(type).includes('pig')) throw new Error(`getType = ${JSON.stringify(type)}`);
        if (world !== 'world') throw new Error(`getWorld = ${JSON.stringify(world)}`);
        if (!box || typeof box.maxX !== 'number') throw new Error(`getBoundingBox = ${JSON.stringify(box)}`);
        if (!Array.isArray(passengers) || passengers.length !== 0) throw new Error(`getPassengers = ${JSON.stringify(passengers)}`);
        if (vehicle !== null) throw new Error(`getVehicle = ${JSON.stringify(vehicle)}`);
        return `type=${type} world=${world} box=${(box.maxX - box.minX).toFixed(2)}x${(box.maxY - box.minY).toFixed(2)} passengers=0 vehicle=null`;
      });

      await rec.checkAsync('entity-potion-effects', async () => {
        await pig.addPotionEffect({ type: 'minecraft:speed', duration: 400, amplifier: 1 });
        const active = await pig.getActivePotionEffects();
        const speed = active.find((e) => String(e.type).includes('speed'));
        if (!speed) throw new Error(`getActivePotionEffects missing speed: ${JSON.stringify(active)}`);
        await pig.removePotionEffect('minecraft:speed');
        const after = await pig.getActivePotionEffects();
        if (after.some((e) => String(e.type).includes('speed'))) throw new Error(`removePotionEffect left speed: ${JSON.stringify(after)}`);
        return `speed applied (amp=${speed.amplifier}) → removed`;
      });

      await sleep(600); // 留给客户端观测 entity_metadata
    } finally {
      await pig.remove().catch(() => {});
    }
  },
};
