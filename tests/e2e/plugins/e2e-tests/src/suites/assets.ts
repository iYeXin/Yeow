import { assetsReadSync, assetsExtractSync, deleteFileSync, readFileSync } from 'yeow-api';
import { getAssetsPath } from 'yeow-dev';
import type { Suite } from '../lib/suite.js';

const ASSET = 'e2e-asset.txt';
const EXPECTED = 'e2e-asset-payload-42';

/** assets 通道：读取打包资源（getAssetsPath 命名空间）与解压到插件数据目录。 */
export const assetsSuite: Suite = {
  name: 'assets',
  run({ rec }) {
    rec.check('assets-read', () => {
      const text = assetsReadSync(getAssetsPath(ASSET), 'utf8');
      if (text.trim() !== EXPECTED) throw new Error(`asset content mismatch: ${JSON.stringify(text)}`);
      return `${EXPECTED} (${text.length} chars)`;
    });

    rec.check('assets-extract', () => {
      const out = 'e2e-asset-out.txt';
      const rel = assetsExtractSync(getAssetsPath(ASSET), out);
      if (typeof rel !== 'string' || rel.length === 0) throw new Error('extract returned no path');
      const text = readFileSync(out, 'utf8');
      if (text.trim() !== EXPECTED) throw new Error(`extracted content mismatch: ${JSON.stringify(text)}`);
      deleteFileSync(out);
      return `extracted → ${rel}`;
    });

    // 读取不存在的资源必须是清晰错误（曾抛 TypeError: of null）
    rec.check('assets-missing-error', () => {
      try {
        assetsReadSync(getAssetsPath('e2e-does-not-exist.txt'), 'utf8');
        throw new Error('reading a missing asset should fail');
      } catch (e) {
        const msg = String((e as { message?: string }).message ?? e);
        if (msg.includes('of null')) throw new Error(`unclear error: ${msg}`);
        if (!msg.includes('not found')) throw new Error(`unexpected error: ${msg}`);
        return msg.slice(0, 60);
      }
    });
  },
};
