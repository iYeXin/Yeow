import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  patchServerProperties, testEndpointFile, launchServer, launchYeowServer,
} from '../src/index.js';

test('patchServerProperties updates existing keys, appends missing keys, and keeps unrelated lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yeow-test-server-'));
  const file = join(dir, 'server.properties');
  writeFileSync(file, '# comment\nserver-port=25565\nwhite-list=true\nmotd=Keep me\n');
  patchServerProperties(file, { 'server-port': 25570, 'white-list': false, 'level-seed': 'fixed' });
  const out = readFileSync(file, 'utf8');
  assert.match(out, /^# comment$/m);
  assert.match(out, /^server-port=25570$/m);
  assert.match(out, /^white-list=false$/m);
  assert.match(out, /^motd=Keep me$/m);
  assert.match(out, /^level-seed=fixed$/m);
});

test('testEndpointFile points at plugins/Yeow/test-endpoint.json', () => {
  assert.equal(testEndpointFile(join('a', 'b')), join('a', 'b', 'plugins', 'Yeow', 'test-endpoint.json'));
});

const serverJar = process.env.YEOW_TEST_SERVER_JAR;
const runtimeJar = process.env.YEOW_TEST_RUNTIME_JAR;

test('launchServer starts Paper and a virtual client can join', { skip: !serverJar }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yeow-test-paper-'));
  const port = Number(process.env.YEOW_TEST_PORT || 25576);
  const server = await launchServer({
    mcVersion: process.env.YEOW_TEST_MC_VERSION || '1.21.4',
    dir,
    port,
    serverJar,
    javaHome: process.env.YEOW_TEST_JAVA_HOME,
    readyTimeout: 90000,
  });
  try {
    const client = await server.connectClient({ username: 'FixtureSmoke', timeout: 20000 });
    assert.ok(client.state.joined);
    assert.ok(client.state.position);
    await client.close();
  } finally {
    await server.stop();
  }
});

test('launchYeowServer exposes the runtime test bridge', { skip: !serverJar || !runtimeJar }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yeow-test-bridge-'));
  const port = Number(process.env.YEOW_TEST_PORT || 25576) + 1;
  const server = await launchYeowServer({
    mcVersion: process.env.YEOW_TEST_MC_VERSION || '1.21.4',
    dir,
    port,
    serverJar,
    runtimeJar,
    javaHome: process.env.YEOW_TEST_JAVA_HOME,
    readyTimeout: 90000,
  });
  try {
    const bridge = await server.bridge({ timeout: 20000 });
    const status = await bridge.status();
    assert.equal(status.ok, true);
    if (status.console) assert.equal(await bridge.console('version'), true);
    const logs = await bridge.logs({ since: 0, limit: 10 });
    assert.ok(Array.isArray(logs.logs));
  } finally {
    await server.stop();
  }
});
