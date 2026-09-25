import {
  writeFileSync, readFileSync, appendFileSync, existsSync, deleteFileSync,
  listSync, mkdirSync, statSync, isDirectorySync,
} from 'yeow-api';
import type { Suite } from '../lib/suite.js';

/** fs 通道（plugin 级 = 插件数据目录，免权限声明）：读写/追加/目录/列举/stat/删除。 */
export const fsSuite: Suite = {
  name: 'fs',
  run({ rec }) {
    rec.check('fs', () => {
      const file = 'e2e-fs.txt';
      writeFileSync(file, 'value-123');
      appendFileSync(file, '-appended');
      const text = readFileSync(file, 'utf8');
      if (text !== 'value-123-appended') throw new Error(`readFile/appendFile: ${JSON.stringify(text)}`);

      const dir = 'e2e-fs-dir';
      mkdirSync(dir);
      if (!isDirectorySync(dir)) throw new Error('isDirectory');
      const st = statSync(file);
      if (typeof st.size !== 'number' || st.size <= 0) throw new Error('stat.size');
      writeFileSync(`${dir}/x.txt`, 'x');
      const list = listSync(dir);
      if (!Array.isArray(list) || !list.includes('x.txt')) throw new Error(`list: ${JSON.stringify(list)}`);

      deleteFileSync(`${dir}/x.txt`);
      deleteFileSync(file);
      if (existsSync(file)) throw new Error('delete left the file behind');
      return `size=${st.size}, dir/list/delete ok`;
    });

    // 缺失文件必须是清晰错误（不是 TypeError）
    rec.check('fs-missing-file-error', () => {
      try {
        readFileSync('e2e-definitely-missing.txt', 'utf8');
        throw new Error('reading a missing file should fail');
      } catch (e) {
        const msg = String((e as { message?: string }).message ?? e);
        if (msg.includes('TypeError') || msg.includes('of null')) throw new Error(`unclear error: ${msg}`);
        return msg.slice(0, 60);
      }
    });
  },
};
