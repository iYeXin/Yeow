import { stringToBytesSync, bytesToStringSync, stringToBytes, bytesToString, Gzip } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

/** util 通道：UTF-8 ↔ 字节、gzip 压缩/解压（同步 + 异步）。 */
export const utilSuite: Suite = {
  name: 'util',
  async run({ rec }) {
    rec.check('util-utf8', () => {
      const s = bytesToStringSync(stringToBytesSync('中😀'));
      if (s !== '中😀') throw new Error(`roundtrip mismatch: ${JSON.stringify(s)}`);
      return JSON.stringify(s);
    });

    rec.check('util-gzip', () => {
      const z = Gzip.compressSync(stringToBytesSync('hello gzip'));
      const s = bytesToStringSync(Gzip.decompressSync(z));
      if (s !== 'hello gzip') throw new Error(`gzip roundtrip mismatch: ${JSON.stringify(s)}`);
      return `${JSON.stringify(s)} (sync, ${z.length} bytes)`;
    });

    await rec.checkAsync('util-async', async () => {
      const s = await bytesToString(await stringToBytes('中😀 async'));
      if (s !== '中😀 async') throw new Error('async utf8 roundtrip');
      const z = await Gzip.compress('hello async gzip');
      const d = await bytesToString(await Gzip.decompress(z));
      if (d !== 'hello async gzip') throw new Error('async gzip roundtrip');
      return 'utf8 + gzip (async)';
    });

    // 流式 gzip：createCompressor → write×n → finish（write/finish 均为异步，输出需按序拼接）
    await rec.checkAsync('util-gzip-stream', async () => {
      const c = await Gzip.createCompressor();
      const parts: Uint8Array[] = [];
      parts.push(await c.write(stringToBytesSync('chunk-1|')));
      parts.push(await c.write(stringToBytesSync('chunk-2')));
      parts.push(await c.finish());
      const total = parts.reduce((n, p) => n + (p?.length ?? 0), 0);
      if (total === 0) throw new Error('compressor produced no output');
      const merged = new Uint8Array(total);
      let off = 0;
      for (const p of parts) { if (p?.length) { merged.set(p, off); off += p.length; } }
      const d = await bytesToString(await Gzip.decompress(merged));
      if (d !== 'chunk-1|chunk-2') throw new Error(`stream roundtrip mismatch: ${JSON.stringify(d)}`);
      return `${total} bytes (2 chunks)`;
    });
  },
};
