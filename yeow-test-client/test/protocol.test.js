import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeSupportedVersions, resolveProfile, protocol, pingServer, parseServerAddress,
  TestClientError, UnsupportedBehaviorError, createDaemon,
} from '../src/index.js';

test('version profiles cover the declared Yeow matrix', () => {
  const versions = describeSupportedVersions();
  assert.deepEqual(versions.map((v) => v.mc), ['1.18.2', '1.19.4', '1.20.4', '1.21.1', '1.21.4', '1.21.8', '26.1.2', '26.3']);
  const byMc = Object.fromEntries(versions.map((v) => [v.mc, v]));
  assert.equal(byMc['26.3'].protocol, 777);
  assert.equal(byMc['26.3'].clientVersion, '26.3');
  assert.equal(byMc['26.1.2'].protocol, 775);
  assert.equal(byMc['26.1.2'].clientVersion, '26.1');
  assert.equal(byMc['1.21.4'].protocol, 769);
});

test('capabilities expose honest support levels', () => {
  for (const version of ['1.19.4', '1.20.4']) {
    const profile = resolveProfile(version);
    assert.equal(profile.capabilities.command.level, 'full');
    assert.equal(profile.rawCapabilities.commandAck, 'lastSeen');
  }
  const v1214 = resolveProfile('1.21.4');
  assert.equal(v1214.capabilities.command.level, 'full');
  assert.equal(v1214.rawCapabilities.commandAck, 'none');
  assert.equal(v1214.rawCapabilities.sneakVia, 'entity_action');
  for (const version of ['1.21.8', '26.1.2', '26.3']) {
    const profile = resolveProfile(version);
    assert.equal(profile.capabilities.sneak.level, 'full');
    assert.equal(profile.rawCapabilities.sneakVia, 'player_input');
  }
  const v263 = resolveProfile('26.3');
  assert.equal(v263.capabilities.command.level, 'full');
});

test('protocol payloads derive version-specific shapes', () => {
  const pc263 = protocol.payloadsFor('26.3');
  const confirm = pc263.teleportConfirm({ teleportId: 7, x: 1, y: 2, z: 3, yaw: 4, pitch: 5 });
  assert.deepEqual(confirm, { teleportId: 7, x: 1, y: 2, z: 3, yaw: 4, pitch: 5 });
  const fields = protocol.packetFields('26.3', 'teleport_confirm');
  assert.ok(fields.includes('x'));

  const pc1214 = protocol.payloadsFor('1.21.4');
  assert.deepEqual(pc1214.teleportConfirm({ teleportId: 7 }), { teleportId: 7 });
  assert.equal(protocol.packetFields('26.3', 'position').includes('flags'), true);
  assert.equal(protocol.packetFields('1.18.2', 'position').includes('onGround'), true);
  assert.equal(protocol.packetFields('26.3', 'player_input').length > 0, true);
  assert.equal(protocol.tickEndSupported('26.3'), true);
  assert.deepEqual(protocol.payloadsFor('26.3').look(10, 20), { yaw: 10, pitch: 20, flags: { onGround: true } });
  assert.deepEqual(protocol.payloadsFor('1.18.2').look(10, 20), { yaw: 10, pitch: 20, onGround: true });
  assert.deepEqual(protocol.payloadsFor('1.21.8').playerInput(true), { inputs: { shift: true } });
  assert.deepEqual(protocol.payloadsFor('26.3').playerInput(false), { inputs: { shift: false } });
  const command = protocol.payloadsFor('1.20.4').command('/list');
  assert.equal(command.command, 'list');
  assert.equal(command.messageCount, 0);
  assert.deepEqual([...command.acknowledged], [0, 0, 0]);
  assert.deepEqual(command.argumentSignatures, []);
  assert.deepEqual(protocol.payloadsFor('1.19.4').command('/list').messageCount, 0);
});

test('server address parsing supports ports and IPv6', () => {
  assert.deepEqual(parseServerAddress('example.com:25566'), { host: 'example.com', port: 25566 });
  assert.deepEqual(parseServerAddress('example.com'), { host: 'example.com', port: 25565 });
  assert.deepEqual(parseServerAddress('[::1]:25567'), { host: '::1', port: 25567 });
});

test('errors expose stable codes', () => {
  const e = new UnsupportedBehaviorError('command', resolveProfile('1.19.4'), 'signed chat required');
  assert.equal(e.code, 'unsupported-behavior');
  assert.match(e.message, /command/);
  assert.ok(e instanceof TestClientError);
});

test('daemon rejects unauthenticated requests and answers health with token', async () => {
  const daemon = await createDaemon({ port: 0 });
  try {
    const unauth = await fetch(`${daemon.url}/v1/health`);
    assert.equal(unauth.status, 401);
    const res = await fetch(`${daemon.url}/v1/health`, { headers: { authorization: `Bearer ${daemon.token}` } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
  } finally {
    await daemon.close();
  }
});
