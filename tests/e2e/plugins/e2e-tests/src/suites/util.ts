import { stringToBytes, bytesToString, gzip } from 'yeow-api';
import type { Suite } from '../lib/suite.js';

/** util 通道：UTF-8 ↔ 字节、gzip 压缩/解压（一次性 + 流式，全异步）。 */
export const utilSuite: Suite = {
  name: 'util',
  async run({ rec }) {
    await rec.checkAsync('util-utf8', async () => {
      const s = await bytesToString(await stringToBytes('中😀'));
      if (s !== '中😀') throw new Error(`roundtrip mismatch: ${JSON.stringify(s)}`);
      return JSON.stringify(s);
    });

    await rec.checkAsync('util-gzip', async () => {
      const z = await gzip.compress(await stringToBytes('hello gzip'));
      const s = await bytesToString(await gzip.decompress(z));
      if (s !== 'hello gzip') throw new Error(`gzip roundtrip mismatch: ${JSON.stringify(s)}`);
      return `${JSON.stringify(s)} (${z.length} bytes)`;
    });

    await rec.checkAsync('util-async', async () => {
      const s = await bytesToString(await stringToBytes('中😀 async'));
      if (s !== '中😀 async') throw new Error('async utf8 roundtrip');
      const z = await gzip.compress('hello async gzip');
      const d = await bytesToString(await gzip.decompress(z));
      if (d !== 'hello async gzip') throw new Error('async gzip roundtrip');
      return 'utf8 + gzip (async)';
    });

    // 流式 gzip：createCompressor → write×n → finish（write/finish 均为异步，输出需按序拼接）
    await rec.checkAsync('util-gzip-stream', async () => {
      const c = await gzip.createCompressor();
      const parts: Uint8Array[] = [];
      parts.push(await c.write(await stringToBytes('chunk-1|')));
      parts.push(await c.write(await stringToBytes('chunk-2')));
      parts.push(await c.finish());
      const total = parts.reduce((n, p) => n + (p?.length ?? 0), 0);
      if (total === 0) throw new Error('compressor produced no output');
      const merged = new Uint8Array(total);
      let off = 0;
      for (const p of parts) { if (p?.length) { merged.set(p, off); off += p.length; } }
      const d = await bytesToString(await gzip.decompress(merged));
      if (d !== 'chunk-1|chunk-2') throw new Error(`stream roundtrip mismatch: ${JSON.stringify(d)}`);
      return `${total} bytes (2 chunks)`;
    });
  },
};
