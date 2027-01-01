// 可选的真实服务器冒烟测试：
//   YEOW_TEST_SMOKE_SERVER=127.0.0.1:25570 npm test
// 需要先启动一个离线 Paper/Folia/NeoForge 服务器（online-mode=false）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { VirtualClient, parseServerAddress } from '../src/index.js';

const server = process.env.YEOW_TEST_SMOKE_SERVER;

test('connect and basic actions against a real server', { skip: !server }, async () => {
  const { host, port } = parseServerAddress(server);
  const client = await VirtualClient.connect({ host, port, username: 'YeowSmoke', version: 'auto', timeout: 20000 });
  try {
    assert.ok(client.state.joined);
    assert.ok(client.state.position);
    assert.equal(client.state.playerLoaded, true);
    await client.chat('smoke');
    await client.command('help');
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(client.messages.history().length >= 0);
  } finally {
    await client.close();
  }
});
