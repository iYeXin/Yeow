// 极简 e2e 冒烟插件：只做轻量检查（+ 一条 fetch 帧回归），验证运行时能加载并执行插件、
// 经**套件 HTTP 端点**回传报告（日志不再承载结果）。不依赖假玩家。
import { onLoad, onUnload, registerCommand, log, getEnv, getVersion, getMaxPlayers, readFile, exists, request, test } from 'yeow-api';

const NAME = 'minimal';
// 插件侧测试钩子（未启用运行时测试桥时 no-op；供 @yeow/test-client 的 TestBridgeClient 使用）。
test.handle('ping', () => 'pong');
test.handle('env', () => getEnv());
test.ready({ plugin: NAME });
interface Result { name: string; ok: boolean; detail?: string; info?: string }
const results: Result[] = [];

function detail(e: unknown): string {
  const err = e as { stack?: string; message?: string };
  return String(err?.stack ?? err?.message ?? e);
}

/** 记录一条异步断言：fn 抛错即失败。 */
async function check(name: string, fn: () => Promise<string | void> | string | void): Promise<void> {
  try { results.push({ name, ok: true, info: (await fn()) ?? undefined }); }
  catch (e) { results.push({ name, ok: false, detail: detail(e) }); }
}

/** 从插件数据目录读取套件端点（适配器启动前写入）。 */
async function endpoint(): Promise<string | null> {
  try {
    if (!(await exists('e2e.json'))) return null;
    const port = Number(JSON.parse(await readFile('e2e.json', 'utf8') as string).port);
    return Number.isInteger(port) && port > 0 ? `http://127.0.0.1:${port}` : null;
  } catch { return null; }
}

onLoad(async () => {
  await check('env', () => {
    const e = getEnv();
    if (!e || typeof e.yeow?.version !== 'string') throw new Error('env.yeow.version missing');
    return `platform=${e.yeow.platform} version=${e.yeow.version} mc=${e.minecraftVersion} arch=${e.arch}`;
  });
  await check('version', async () => {
    const v = await getVersion();
    if (typeof v !== 'string' || v.length === 0) throw new Error('server.getVersion empty');
    return v;
  });
  await check('maxPlayers', async () => {
    const m = await getMaxPlayers();
    if (typeof m !== 'number' || m <= 0) throw new Error('server.getMaxPlayers invalid');
    return String(m);
  });

  const base = await endpoint();
  if (!base) { log.error('[e2e] suite endpoint missing (e2e.json)'); return; }

  // 跨插件同名命令探针的**对侧**：与 e2e-tests 注册同名命令 `e2eshared`。
  // Bukkit 允许同名命令并存（第二个注册者落到 `fallbackPrefix:name`）；套件在报告到齐后用
  // `/yeow unload minimal` 卸载本插件，随后复核 e2e-tests 的那一份**仍可解析**——
  // 守护"注销按名字匹配会把别的插件同名命令一起摘掉"这一缺陷。
  await registerCommand('e2eshared', {
    description: 'shares its name with the e2e-tests plugin (command-ownership probe)',
    executor: (payload) => {
      // 回显自身身份：套件据此判定"同名命令到底由哪个插件执行"，从而与加载先后无关
      const phase = payload.args?.[0] ?? 'none';
      log.info(`[e2e-log] INFO e2eshared-${phase}-minimal`);
    },
  });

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
      body: JSON.stringify({ plugin: NAME, ok, fail: results.length - ok, results, reloadMarker: '[e2e] report sent' }),
      timeout: 8000,
    });
    log.info(`[e2e] report sent: ${ok} ok / ${results.length - ok} fail`);
  } catch (e) {
    log.error(`[e2e] report failed: ${detail(e)}`);
  }
});

// 卸载信号：套件的「跨插件同名命令注销」探针据此确认本插件已下线，再复核 e2e-tests 的同名命令。
// 有意**不**写进报告的 logMarkers——探针可能因插件/套件筛选被跳过，声明了反而会产生假失败。
onUnload(() => {
  log.info('[e2e-log] INFO minimal-unloaded');
});
