// 极简 e2e 冒烟插件：只做轻量同步检查（+ 一条 fetch 帧回归），验证运行时能加载并执行插件、
// 经**套件 HTTP 端点**回传报告（日志不再承载结果）。不依赖假玩家。
import { onLoad, log, getEnv, getVersionSync, getMaxPlayersSync, readFileSync, existsSync, request } from 'yeow-api';

const NAME = 'minimal';
interface Result { name: string; ok: boolean; detail?: string; info?: string }
const results: Result[] = [];

function detail(e: unknown): string {
  const err = e as { stack?: string; message?: string };
  return String(err?.stack ?? err?.message ?? e);
}

function check(name: string, fn: () => string | void): void {
  try { results.push({ name, ok: true, info: fn() ?? undefined }); }
  catch (e) { results.push({ name, ok: false, detail: detail(e) }); }
}

/** 从插件数据目录读取套件端点（适配器启动前写入）。 */
function endpoint(): string | null {
  try {
    if (!existsSync('e2e.json')) return null;
    const port = Number(JSON.parse(readFileSync('e2e.json', 'utf8') as string).port);
    return Number.isInteger(port) && port > 0 ? `http://127.0.0.1:${port}` : null;
  } catch { return null; }
}

onLoad(async () => {
  check('env', () => {
    const e = getEnv();
    if (!e || typeof e.yeow?.version !== 'string') throw new Error('env.yeow.version missing');
    return `platform=${e.yeow.platform} version=${e.yeow.version} mc=${e.minecraftVersion} arch=${e.arch}`;
  });
  check('version', () => {
    const v = getVersionSync();
    if (typeof v !== 'string' || v.length === 0) throw new Error('server.getVersion empty');
    return v;
  });
  check('maxPlayers', () => {
    const m = getMaxPlayersSync();
    if (typeof m !== 'number' || m <= 0) throw new Error('server.getMaxPlayers invalid');
    return String(m);
  });

  const base = endpoint();
  if (!base) { log.error('[e2e] suite endpoint missing (e2e.json)'); return; }

  // fetch 上行帧回归：命中套件端点即证明 `$send('http','requestAsync',…)` 帧正确
  // （修复前 polyfill 把 {t,p} 信封塞进第二个参数 → 必然 reject）。
  await new Promise<void>((resolve) => {
    fetch(`${base}/config`)
      .then((r) => r.json() as Promise<{ clients?: number }>)
      .then((cfg) => {
        if (typeof cfg?.clients !== 'number') throw new Error(`unexpected config: ${JSON.stringify(cfg)}`);
        results.push({ name: 'fetch-frame', ok: true, info: `config ok (clients=${cfg.clients})` });
      })
      .catch((e) => results.push({ name: 'fetch-frame', ok: false, detail: detail(e) }))
      .then(() => resolve());
  });

  const ok = results.filter((r) => r.ok).length;
  try {
    await request(`${base}/report`, {
      method: 'POST',
      body: JSON.stringify({ plugin: NAME, ok, fail: results.length - ok, results }),
      timeout: 8000,
    });
    log.info(`[e2e] report sent: ${ok} ok / ${results.length - ok} fail`);
  } catch (e) {
    log.error(`[e2e] report failed: ${detail(e)}`);
  }
});
