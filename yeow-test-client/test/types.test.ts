import {
  VirtualClient, createDaemon, protocol, launchServer,
  type ChatMessage, type ClientState, type ConnectOptions, type PacketRecord,
} from '@yeow/test-client';
import type { ServerHandle } from '@yeow/test-client/server';
import { TestBridgeClient } from '@yeow/test-client/bridge';

async function typecheck(): Promise<void> {
  const options: ConnectOptions = {
    host: '127.0.0.1',
    port: 25565,
    username: 'Typecheck',
    version: 'auto',
  };
  const client = await VirtualClient.connect(options);
  const state: ClientState = client.state;
  const position = state.position;
  if (position) {
    await client.player.moveTo(position.x, position.y, position.z);
  }
  client.on('message', (message: ChatMessage) => {
    const text: string = message.text;
    void text;
  });
  client.on('packet', (record: PacketRecord) => {
    const name: string = record.name;
    void name;
  });
  client.chat('hello');
  client.command('/help');
  await client.tabComplete('he');
  client.player.moveBy(1, 0, 0);
  client.player.look(0, 0);
  client.player.sneak(true);
  const block = client.world.dig({ instant: true });
  client.world.useItem(0);
  client.inventory.click(0);
  client.inventory.dropHeld();
  client.inventory.close();
  client.inventory.heldItem(0);
  client.raw.send('chat_command', { command: 'help' });
  await client.waitForMessage((message) => message.text.includes('hello'));
  const protocolNumber: number | null = protocol.protocolNumber('26.3');
  void protocolNumber;
  void block;
  await client.close();

  const daemon = await createDaemon({ port: 0 });
  const url: string = daemon.url;
  void url;
  await daemon.close();
}

async function serverTypecheck(): Promise<void> {
  const server: ServerHandle = await launchServer({ mcVersion: '1.21.4', dir: '.work/typecheck' });
  const client = await server.connectClient({ username: 'TypecheckBot' });
  await client.close();
  const bridge: TestBridgeClient = await server.bridge();
  const status = await bridge.status();
  const logs = await bridge.logs({ since: 0, limit: 10 });
  await bridge.reload('demo');
  await bridge.console('version');
  void status;
  void logs;
  await server.stop();
}

void typecheck;
void serverTypecheck;
