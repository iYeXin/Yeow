// 由 @yeow/test-client 驱动的真实协议无头测试示例。
// 运行：npm test（需要 Node >= 22；目标服务器版本默认 1.21.4，可用 YEOW_TEST_MC_VERSION 覆盖）
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchYeowServer } from '@yeow/test-client';

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function waitForLog(bridge, pattern, timeout = 15000) {
  const re = pattern instanceof RegExp ? pattern : new RegExp(String(pattern));
  let since = 0;
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const out = await bridge.logs({ since, limit: 1000 });
    for (const entry of out.logs ?? []) if (re.test(entry.message ?? '')) return entry;
    if (out.next !== undefined) since = Math.max(since, out.next);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timeout waiting for plugin log: ${pattern}`);
}

test('plugin answers /ping over the real protocol', async () => {
  const root = process.cwd();
  const cfg = JSON.parse(readFileSync(join(root, 'yeow.config.json'), 'utf8'));
  const pluginZip = join(root, 'dist', `${cfg.name}-${cfg.version}.yeow.zip`);
  if (!existsSync(pluginZip)) throw new Error(`missing ${pluginZip}; run npm run build first`);

  const assetsDir = join(root, '.yeow', 'assets');
  const runtimeJar = readdirSync(assetsDir).find((n) => /^yeow-runtime-\d.*\.jar$/.test(n));
  if (!runtimeJar) throw new Error(`missing yeow-runtime jar in ${assetsDir}`);
  if (!existsSync(join(assetsDir, runtimeJar))) throw new Error(`missing runtime jar: ${runtimeJar}`);

  const server = await launchYeowServer({
    mcVersion: process.env.YEOW_TEST_MC_VERSION || '1.21.4',
    dir: join(root, '.yeow', 'test-server'),
    port: Number(process.env.YEOW_TEST_PORT || 25566),
    runtimeJar: join(assetsDir, runtimeJar),
    pluginPackages: [pluginZip],
    javaHome: process.env.YEOW_TEST_JAVA_HOME || undefined,
    readyTimeout: 120000,
  });

  try {
    const bridge = await server.bridge({ timeout: 20000 });
    await waitForLog(bridge, new RegExp(`\\[${escapeRe(cfg.name)}\\] Ready`));

    const alice = await server.connectClient({ username: 'TestBot', timeout: 20000 });
    try {
      await alice.command('/ping');
      const msg = await alice.messages.waitFor(
        (m) => /Ping: \d+ms/.test(m.text),
        { timeout: 10000 },
      );
      assert.match(msg.text, /Ping: \d+ms/);
    } finally {
      await alice.close();
    }
  } finally {
    await server.stop();
  }
});
