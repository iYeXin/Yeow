import {
  writeFile, readFile, appendFile, exists, deleteFile,
  list, mkdir, stat, isDirectory,
} from 'yeow-api';
import type { Suite } from '../lib/suite.js';

/** fs 通道（plugin 级 = 插件数据目录，免权限声明）：读写/追加/目录/列举/stat/删除（全异步）。 */
export const fsSuite: Suite = {
  name: 'fs',
  async run({ rec }) {
    await rec.checkAsync('fs', async () => {
      const file = 'e2e-fs.txt';
      await writeFile(file, 'value-123');
      await appendFile(file, '-appended');
      const text = await readFile(file, 'utf8');
      if (text !== 'value-123-appended') throw new Error(`readFile/appendFile: ${JSON.stringify(text)}`);

      const dir = 'e2e-fs-dir';
      await mkdir(dir);
      if (!(await isDirectory(dir))) throw new Error('isDirectory');
      const st = await stat(file);
      if (typeof st.size !== 'number' || st.size <= 0) throw new Error('stat.size');
      await writeFile(`${dir}/x.txt`, 'x');
      const files = await list(dir);
      if (!Array.isArray(files) || !files.includes('x.txt')) throw new Error(`list: ${JSON.stringify(files)}`);

      await deleteFile(`${dir}/x.txt`);
      await deleteFile(file);
      if (await exists(file)) throw new Error('delete left the file behind');
      return `size=${st.size}, dir/list/delete ok`;
    });

    // 缺失文件必须是清晰错误（不是 TypeError）
    await rec.checkAsync('fs-missing-file-error', async () => {
      try {
        await readFile('e2e-definitely-missing.txt', 'utf8');
        throw new Error('reading a missing file should fail');
      } catch (e) {
        const msg = String((e as { message?: string }).message ?? e);
        if (msg.includes('TypeError') || msg.includes('of null')) throw new Error(`unclear error: ${msg}`);
        return msg.slice(0, 60);
      }
    });
  },
};
