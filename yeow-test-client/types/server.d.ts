import { EventEmitter } from 'node:events';
import type { VirtualClient, ConnectOptions } from './index.js';
import type { TestBridgeClient, TestEndpoint } from './bridge.js';

export interface EnsurePaperOptions {
  version?: string;
  cacheDir?: string;
  build?: number | string;
}

export interface EnsureServerOptions extends EnsurePaperOptions {
  project?: 'paper' | 'folia';
}

export interface LaunchServerOptions {
  mcVersion?: string;
  version?: string;
  server?: 'paper' | 'folia';
  dir?: string;
  port?: number;
  host?: string;
  memory?: string;
  javaHome?: string;
  java?: string;
  serverJar?: string;
  cacheDir?: string;
  runtimeJar?: string;
  runtimeConfig?: string;
  pluginPackages?: (string | { path: string; name?: string })[];
  plugins?: (string | { path: string })[];
  properties?: Record<string, string | number | boolean>;
  onlineMode?: boolean;
  seed?: string;
  keepWorld?: boolean;
  readyTimeout?: number;
  onLine?: (line: string) => void;
  env?: Record<string, string>;
}

export interface ServerHandle extends EventEmitter {
  process: unknown;
  dir: string;
  host: string;
  port: number;
  mcVersion: string;
  server: 'paper' | 'folia';
  serverJar: string;
  pluginsDir: string;
  yeowDir: string;
  logs(): string[];
  exited(): boolean;
  console(line: string): void;
  command(line: string): void;
  waitForLog(pattern: string | RegExp, options?: { timeout?: number; from?: number }): Promise<string>;
  connectClient(options?: Partial<ConnectOptions>): Promise<VirtualClient>;
  testEndpointFile(): string;
  waitForTestEndpoint(options?: { timeout?: number; file?: string }): Promise<TestEndpoint>;
  bridge(options?: { timeout?: number }): Promise<TestBridgeClient>;
  stop(options?: { timeout?: number }): Promise<number>;
  kill(): void;
}

export function ensurePaperJar(options?: EnsurePaperOptions): Promise<string>;
export function ensureServerJar(options?: EnsureServerOptions): Promise<string>;
export function patchServerProperties(file: string, patch: Record<string, string | number | boolean>): void;
export function launchServer(options?: LaunchServerOptions): Promise<ServerHandle>;
export function launchYeowServer(options?: LaunchServerOptions): Promise<ServerHandle>;
