import { LivingEntity, Player, World, playSound, spawnParticle } from 'yeow-api';
import { state } from '../lib/state.js';
import { sleep, tpsText, waitAdaptiveAsync } from '../lib/wait.js';
import { groundY, safeStand, spawnBlockText, terrainText } from '../lib/terrain.js';
import type { Suite } from '../lib/suite.js';

/**
 * 世界操作面（常用任务类型）：实体/玩家查询、游戏规则读写、时间/天气/难度、边界读写、
 * 区块快照、生物群系/光照/最高方块、掉落物、音效、粒子。
 * 客户端观测：spawn_entity（掉落物）/ sound_effect / world_particles。
 */
export const worldExtraSuite: Suite = {
  name: 'world-extra',
  async run({ rec }) {
    const w = await World.get('world');
    if (!w) throw new Error('world not found');
      // 地面高度从世界推导（世界每次运行都用随机种子重新生成，硬编码 y 可能是虚空）
      const spot = await safeStand(w, 12.5, 12.5);
      const gy = spot.y;

    // 放置一只猪用于查询面（与 pdc 套件同区块不同坐标，避免相互干扰）
      const pigUuid = await w.spawnEntity('minecraft:pig', spot.x, spot.y, spot.z);
    if (!pigUuid) throw new Error('spawnEntity returned null');
      // 就绪等待：spawn 异步返回，负载下实体进入世界列表会晚于调用返回（只等就绪，不放宽断言）。
      // **必须使用等待结果**：超时就不许进入断言（否则会把"还没就绪"误判成"查询面坏了"）。
      const ready = await waitAdaptiveAsync(async () => (await w.getEntities()).includes(pigUuid), 8000);
      if (!ready) {
        throw new Error(
          `spawned pig never appeared in getEntities (readiness wait timed out; ${tpsText()}, `
          + `${await spawnBlockText(w, spot.x, spot.y, spot.z)}, ${spot.note})`,
        );
      }

    try {
      await rec.checkAsync('world-query', async () => {
        const entities = await w.getEntities();
        // 半径 16（不是 8）：safeStand 允许把生成点偏移到最远 ~8 格，若正好落在 8.0 边界上，
        // `getNearbyEntities(...,8)` 会把它排除（实测 "getNearbyEntities missing the pig (0 nearby)"）。
        // 这是**查询半径**的修正，不是放宽断言：仍然要求"该点附近能查到刚生成的实体"。
        const nearby = await w.getNearbyEntities(spot.x, spot.y, spot.z, 16);
        const players = await w.getPlayers();
          if (!entities.includes(pigUuid)) throw new Error(`getEntities missing the spawned pig (${entities.length} entities, ${tpsText()}, ${await terrainText(w, 12.5, 12.5)}, ${await spawnBlockText(w, spot.x, spot.y, spot.z)}, ${spot.note})`);
        if (!nearby.includes(pigUuid)) throw new Error(`getNearbyEntities missing the pig (${nearby.length} nearby)`);
        if (players.length < 1) {
          // 诊断（只加信息，不改判定）：26.1.2 / 1.21.8 上"插件似乎看不到在线玩家"可能是动作族失败的共同上游。
          // 同一轮对比四条路径：全局玩家表（等价 Bukkit.getOnlinePlayers）、世界范围查询、
          // 按 uuid 的玩家查询（Player.get）、按 uuid 的实体查询（LivingEntity.getSync）。
          const all = await Player.getAll();
          const byPlayerGet = state.playerUuid ? await Player.get(state.playerUuid) : null;
          const byUuid = state.playerUuid ? await LivingEntity.get(state.playerUuid) : null;
          const allNames = await Promise.all(all.map((p) => p.getName()));
          const byPlayerName = byPlayerGet ? await byPlayerGet.getName() : null;
          throw new Error(
            `getPlayers returned no player (region-scoped on Folia): ${JSON.stringify(players)}; `
            + `allPlayers=${all.length}${all.length > 0 ? `[${allNames.join(',')}]` : ''}; `
            + `playerGet=${byPlayerGet ? `found(${byPlayerName})` : 'null'}; `
            + `lookupByUuid=${byUuid ? `found(${await byUuid.getName()})` : 'null'}; `
            + `uuid=${state.playerUuid ?? '-'}`,
          );
        }
        // 平台契约：Folia 的 World#getPlayers 是**区域范围**的——本任务按世界标记路由到区块 (0,0) 的 region，
        // 玩家不在该 region 时返回空数组属预期（不是缺陷）；取具体玩家仍走 Player.getSync（interact 覆盖）。
        return `entities=${entities.length} nearby=${nearby.length} players=${players.length}${players.length === 0 ? ' (region-scoped)' : ''}`;
      });

      await rec.checkAsync('world-info-extra', async () => {
        const seed = await w.getSeed();
        const env = await w.getEnvironment();
        const type = await w.getWorldType();
        const biome = await w.getBiome(Math.floor(spot.x), spot.y, Math.floor(spot.z));
        const top = await w.getHighestBlockY(12, 12);
        const border = await w.getBorder();
        if (typeof seed !== 'number') throw new Error(`getSeed = ${JSON.stringify(seed)}`);
        if (!env || !biome) throw new Error(`env/biome: ${env} / ${biome}`);
        if (typeof top !== 'number') throw new Error(`getHighestBlockY = ${JSON.stringify(top)}`);
        if (!border || typeof border.size !== 'number') throw new Error(`getBorder = ${JSON.stringify(border)}`);
        return `seed=${seed} env=${env} type=${type} biome=${biome} top=${top} border=${border.size}`;
      });

      await rec.checkAsync('world-gamerule-roundtrip', async () => {
        const before = await w.getGameRule('doDaylightCycle');
        if (before == null) throw new Error('getGameRule(doDaylightCycle) = null');
        const flipped = String(before) === 'true' ? 'false' : 'true';
        await w.setGameRule('doDaylightCycle', flipped);
        const after = await w.getGameRule('doDaylightCycle');
        if (String(after) !== flipped) throw new Error(`gamerule round-trip: ${before} → ${after} (expected ${flipped})`);
        await w.setGameRule('doDaylightCycle', String(before)); // 还原
        return `doDaylightCycle ${before} → ${after} → restored`;
      });

      await rec.checkAsync('world-time-weather-difficulty', async () => {
        const t0 = await w.getTime();
        await w.setTime(6000);
        // Folia：world.set* 走**全局 region**、world.get* 走目标区块 region——两个调度队列之间没有
        // 先后保证（全异步后不再靠"同步阻塞"串起来）。这里用有界等待确认写入可见，而不是放宽断言。
        const t1 = await waitAdaptiveAsync(async () => {
          const t = await w.getTime();
          return Math.abs(Number(t) - 6000) <= 20 ? t : null;
        }, 5000) ?? await w.getTime();
        if (Math.abs(Number(t1) - 6000) > 20) throw new Error(`world.time round-trip: ${t0} → ${t1}`);
        const d0 = await w.getDifficulty();
        await w.setDifficulty('NORMAL');
        const d1 = await waitAdaptiveAsync(async () => {
          const d = await w.getDifficulty();
          return /normal/i.test(String(d)) ? d : null;
        }, 5000) ?? await w.getDifficulty();
        if (!/normal/i.test(String(d1))) throw new Error(`difficulty round-trip: ${d0} → ${d1}`);
        await w.setStorm(false);
        const storm = await waitAdaptiveAsync(async () => ((await w.getStorm()) === false ? true : null), 5000);
        if (storm !== true) throw new Error('world.storm = true after setStorm(false)');
        return `time ${t0}→${t1} difficulty ${d0}→${d1} storm=false`;
      });

      await rec.checkAsync('world-chunk-light', async () => {
        const chunk = await w.getChunkAt(0, 0);
        const snap = await chunk.getSnapshot();
        const top = await chunk.getTopSnapshot(); // 顶部快照（数据面在 world-block 用例已覆盖）
        const sky = await w.getSkyLightLevel(0, 200, 0);
        const blockLight = await w.getBlockLightLevel(0, 200, 0);
        if (!chunk || !snap || !top) throw new Error('getChunkAt/getSnapshot/getTopSnapshot returned null');
        if (typeof sky !== 'number' || typeof blockLight !== 'number') throw new Error(`light levels: ${sky}/${blockLight}`);
        return `chunk(${chunk.x},${chunk.z}) snapshot ok sky=${sky} block=${blockLight}`;
      });

      await rec.checkAsync('world-dropitem-sound-particle', async () => {
          await w.dropItem(spot.x, spot.y, spot.z, 'minecraft:diamond', 2);
          await playSound('world', 'minecraft:entity.experience_orb.pickup', spot.x, spot.y, spot.z, 1.0, 1.0);
          await spawnParticle({ particle: 'minecraft:flame', world: 'world', x: spot.x, y: spot.y + 1, z: spot.z, count: 8, offsetX: 0.5, offsetY: 0.5, offsetZ: 0.5 });
          await sleep(900); // 客户端观测窗口（spawn_entity / sound_effect / world_particles）
        return 'dropped 2 diamonds + sound + 8 flame particles';
      });

      await sleep(400);
    } finally {
      const pig = await LivingEntity.get(pigUuid);
      if (pig) await pig.remove().catch(() => {});
    }
  },
};
