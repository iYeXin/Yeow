import type { World } from 'yeow-api';

/**
 * 可站立的地面高度（最高实心方块 +1）：**从世界数据推导，绝不硬编码**。
 *
 * 背景（一次真实踩坑）：测试世界每次运行都用**随机种子**重新生成（`level-type=normal`、`level-seed` 为空），
 * 硬编码 `y=-59` 在某些种子上正好是**虚空**——实体生成后掉出世界被移除（**不触发 EntityDeathEvent**），
 * 表现成"spawn 事件有、实体随后查不到、伤害/死亡事件收不到"的抖动。
 */
export async function groundY(w: World, x: number, z: number): Promise<number> {
  return Math.floor(await w.getHighestBlockY(Math.floor(x), Math.floor(z))) + 1;
}

/** 诊断文本：某坐标的地面高度（失败信息里带上，便于区分"地形差异"与"真的没生成"）。 */
export async function terrainText(w: World, x: number, z: number): Promise<string> {
  try {
    return `groundY(${Math.floor(x)},${Math.floor(z)})=${await groundY(w, x, z)}`;
  } catch {
    return 'groundY=n/a';
  }
}

/** 诊断文本：生成点本体/上方/下方的方块类型（判断实体是否被塞进树叶/实心块而窒息）。 */
export async function spawnBlockText(w: World, x: number, y: number, z: number): Promise<string> {
  const bx = Math.floor(x), by = Math.floor(y), bz = Math.floor(z);
  const get = async (yy: number): Promise<string> => {
    try {
      const b = await w.getBlock(bx, yy, bz);
      return b?.type ?? 'null';
    } catch {
      return 'n/a';
    }
  };
  return `blocks y-1=${await get(by - 1)} y=${await get(by)} y+1=${await get(by + 1)}`;
}

const LIQUID = /(^|:)(water|lava)$/;
const AIRLIKE = /(^|:)(air|cave_air|void_air|grass|tall_grass|short_grass|fern|large_fern|dead_bush|snow|seagrass|kelp|vine|torch|dandelion|poppy|flowering_azalea|azalea|sugar_cane|lily_pad|moss_carpet|carpet)$/;
const NOT_SUPPORT = /(^|:)(leaf_litter|short_dry_grass|tall_dry_grass|bush|firefly_bush|cactus_flower|wildflowers|open_eyeblossom|closed_eyeblossom|pale_hanging_moss|hanging_roots|glow_lichen|sculk_vein|moss_carpet|pale_moss_carpet|snow_layer|dirt_path|farmland|leaves|oak_leaves|spruce_leaves|birch_leaves|jungle_leaves|acacia_leaves|dark_oak_leaves|mangrove_leaves|cherry_leaves|azalea_leaves|flowering_azalea_leaves|water|lava|air|cave_air|void_air|vine|kelp|seagrass|lily_pad|scaffolding|bamboo)$/;

/**
 * 生成点候选（先近后远，按环展开，保证确定性）。
 *
 * **不要扩大半径**：实体必须落在**玩家附近被 tick 的区块**里，否则会出现
 * "spawn 成功但实体永不进入世界列表 / 永不推进"（实测把候选扩到 ±16 后，
 * `getEntities` 就绪等待直接超时、`Entity not found` 遍地）。宁可"找不到干燥落脚点"时
 * 走 fallback 并在失败信息里写明（见下），也不要为了躲开水域把实体扔到远处。
 */
const CANDIDATES: Array<[number, number]> = [
  [0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [3, 3], [-3, 3], [3, -3], [-3, -3],
  [4, 0], [-4, 0], [0, 4], [0, -4], [6, 2], [-6, 2], [6, -2], [-6, -2], [8, 0], [-8, 0], [0, 8], [0, -8],
];

/**
 * 在 (x,z) 附近找一个**能安全落脚**的生成点：本体与上方为空气/植被，脚下为干燥实心方块。
 *
 * 背景（两次真实踩坑）：测试世界每次运行都用随机种子重新生成，且地形包含水域；
 * "取最高方块 +1" 会把实体生成在**树叶里**（窒息）或**水里**（溺水/被冲走），
 * 表现成"实体生成了、随后找不到、也没有死亡事件"。这里改为**按地形择地**（确定性，不是重试到通过）。
 */
export async function safeStand(w: World, x: number, z: number): Promise<{ x: number; y: number; z: number; note: string }> {
  const bx = Math.floor(x), bz = Math.floor(z);
  for (const [dx, dz] of CANDIDATES) {
    const cx = bx + dx, cz = bz + dz;
    let top: number;
    try {
      top = Math.floor(await w.getHighestBlockY(cx, cz));
    } catch {
      continue;
    }
    for (let y = top + 1; y >= top - 4; y--) {
      let here: string, above: string, below: string;
      try {
        here = (await w.getBlock(cx, y, cz))?.type ?? '';
        above = (await w.getBlock(cx, y + 1, cz))?.type ?? '';
        below = (await w.getBlock(cx, y - 1, cz))?.type ?? '';
      } catch {
        break;
      }
      const okHere = AIRLIKE.test(here);
      const okAbove = AIRLIKE.test(above);
      const okBelow = below !== '' && !NOT_SUPPORT.test(below) && !LIQUID.test(below);
      if (okHere && okAbove && okBelow) {
        return { x: cx + 0.5, y, z: cz + 0.5, note: `stand=(${cx},${y},${cz}) ground=${below}${dx || dz ? ` offset=(${dx},${dz})` : ''}` };
      }
    }
  }
  const y = Math.floor(await w.getHighestBlockY(bx, bz)) + 1;
  return { x: x, y, z, note: `fallback=highest+1(${y}) 未找到干燥落脚点` };
}
