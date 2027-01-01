export interface TestEndpoint {
  url: string;
  token: string;
  pid: number;
  platform: string;
  minecraftVersion: string;
  runtimeVersion: string | null;
  startedAt: number;
  file: string;
}

export interface BridgeLogEntry {
  seq: number;
  time: number;
  level: string;
  logger: string;
  message: string;
}

export interface BridgeEvent {
  seq: number;
  time: number;
  plugin: string;
  type: 'ready' | 'emit' | string;
  name?: string;
  data: unknown;
}

export class TestBridgeClient {
  constructor(endpoint: TestEndpoint | { url: string; token: string });
  readonly endpoint: TestEndpoint | { url: string; token: string };
  readonly url: string;
  readonly token: string;
  request(method: string, path: string, body?: unknown): Promise<any>;
  status(): Promise<{ ok: boolean; platform: string; minecraftVersion: string; runtimeVersion: string | null; console: boolean; plugins: unknown[] }>;
  plugins(): Promise<{ plugins: unknown[] }>;
  console(command: string): Promise<boolean>;
  command(command: string): Promise<boolean>;
  logs(options?: { since?: number; limit?: number }): Promise<{ logs: BridgeLogEntry[]; next: number }>;
  waitForLog(pattern: string | RegExp, options?: { timeout?: number; since?: number; interval?: number }): Promise<BridgeLogEntry>;
  events(options?: { since?: number; limit?: number; plugin?: string }): Promise<{ events: BridgeEvent[]; next: number }>;
  waitForEvent(type: string, options?: { plugin?: string; name?: string; since?: number; timeout?: number; interval?: number }): Promise<BridgeEvent>;
  ready(plugin: string, options?: { since?: number; timeout?: number; interval?: number }): Promise<BridgeEvent>;
  probe<T = unknown>(plugin: string, probe: string, args?: unknown, options?: { timeout?: number }): Promise<T>;
  reload(plugin: string): Promise<{ ok: boolean; plugin: string }>;
  unload(plugin: string): Promise<{ ok: boolean; plugin: string }>;
  load(path: string): Promise<{ ok: boolean; path: string }>;
}

export function testEndpointFile(dir: string): string;
export function waitForTestEndpoint(dir: string, options?: { timeout?: number; file?: string }): Promise<TestEndpoint>;
export function createTestBridgeClient(endpointOrDir: TestEndpoint | string, options?: { timeout?: number }): Promise<TestBridgeClient>;
