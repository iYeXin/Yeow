import { EventEmitter } from 'node:events';

export type SupportLevel = 'full' | 'approx' | 'none';

export interface Capability {
  level: SupportLevel;
  reason?: string;
}

export type BehaviorName =
  | 'chat' | 'command' | 'tabComplete' | 'move' | 'look' | 'sneak'
  | 'dig' | 'useItem' | 'drop' | 'click' | 'closeWindow' | 'heldItem' | 'respawn';

export interface ClientCapabilities {
  chat: Capability;
  command: Capability;
  tabComplete: Capability;
  move: Capability;
  look: Capability;
  sneak: Capability;
  dig: Capability;
  useItem: Capability;
  drop: Capability;
  click: Capability;
  closeWindow: Capability;
  heldItem: Capability;
  respawn: Capability;
}

export interface RawCapabilities {
  schema: number;
  clientVersion: string;
  protocol: number;
  chatKind: string;
  chatSignature: 'none' | 'required';
  positionField: 'onGround' | 'flags';
  useItemSequence: boolean;
  useItemRotation: boolean;
  blockDigSequence: boolean;
  hasPlayerInput: boolean;
  hasPlayerLoaded: boolean;
  hasTickEnd: boolean;
  hasHeldItem: boolean;
  hasLook: boolean;
  dropVia: string;
  breakVia: string;
  emptyItem: unknown;
}

export interface ClientProfile {
  mc: string;
  clientVersion: string;
  protocol: number;
  java: number;
  capabilities: ClientCapabilities;
  rawCapabilities: RawCapabilities;
}

export interface Position {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface ClientState {
  connected: boolean;
  joined: boolean;
  playerLoaded: boolean;
  position: Position | null;
  health: number;
  food: number;
  foodSaturation: number;
  experience: { level: number; progress: number; total: number };
  gameMode: number | null;
  entityId: number | null;
  window: { windowId: number; stateId: number; inventoryType?: number | null; title?: string | null };
  windowState: Record<number, number>;
  selectedSlot: number;
  tabTransactionId: number;
  actionSequence: number;
  sneaking: boolean;
  lastError: string | null;
  disconnect: { kind: 'disconnect' | 'kick'; reason: unknown } | null;
}

export interface ChatMessage {
  type: 'system' | 'player' | 'chat';
  text: string;
  raw: unknown;
  time: number;
}

export interface TextEvent {
  text: string;
  raw: unknown;
}

export interface PacketRecord {
  direction: 'in' | 'out';
  name: string;
  state?: string;
  data: unknown;
  time: number;
}

export interface WaitOptions {
  timeout?: number;
  signal?: AbortSignal;
}

export interface ConnectOptions {
  host?: string;
  port?: number;
  username: string;
  version?: string | 'auto';
  auth?: 'offline' | 'microsoft' | { type?: string; options?: Record<string, unknown> };
  timeout?: number;
  id?: string;
  clientOptions?: Record<string, unknown>;
}

export interface RawApi {
  send(packet: string, data?: Record<string, unknown>): void;
  waitFor(name: string, predicate?: (data: any) => boolean, options?: WaitOptions): Promise<any>;
  history(options?: { limit?: number; direction?: 'in' | 'out'; name?: string }): PacketRecord[];
  readonly client: unknown;
  readonly protocol: ProtocolHelpers;
}

export interface ProtocolHelpers {
  serverVersion: string;
  clientVersion: string;
  protocol: number;
  rawCapabilities: RawCapabilities;
  packets: Record<string, string>;
  packetFields(name: string): string[];
  supportsPacket(name: string): boolean;
  itemId(name: string): number | null;
  payloads(): Record<string, (...args: any[]) => any>;
}

export class VirtualClient extends EventEmitter {
  static connect(input: string | ConnectOptions, extra?: Partial<ConnectOptions>): Promise<VirtualClient>;

  readonly id: string;
  readonly username: string;
  readonly host: string;
  readonly port: number;
  readonly version: string;
  readonly clientVersion: string;
  readonly protocolVersion: number;
  readonly profile: ClientProfile;
  readonly capabilities: ClientCapabilities;
  readonly protocol: ProtocolHelpers;
  readonly raw: RawApi;
  readonly messages: {
    waitFor(predicate?: (message: ChatMessage) => boolean, options?: WaitOptions): Promise<ChatMessage>;
    history(): ChatMessage[];
  };
  readonly player: {
    moveTo(x: number, y: number, z: number, options?: { onGround?: boolean }): void;
    moveBy(dx: number, dy: number, dz: number, options?: { onGround?: boolean }): void;
    look(yaw: number, pitch: number, options?: { onGround?: boolean }): void;
    sneak(on: boolean): void;
    respawn(): void;
  };
  readonly world: {
    dig(options?: { x?: number; y?: number; z?: number; face?: number; instant?: boolean }): Position;
    useItem(hand?: number): void;
  };
  readonly inventory: {
    click(slot?: number, options?: { mode?: number; button?: number; windowId?: number }): void;
    dropHeld(hotbarSlot?: number): void;
    close(windowId?: number): void;
    heldItem(slot?: number): void;
  };
  readonly state: ClientState;
  readonly connected: boolean;
  readonly closed: boolean;

  supports(action: string): boolean;
  capability(action: string): Capability;
  history(event: string, limit?: number): unknown[];
  waitFor<T = any>(event: string, predicate?: (value: T) => boolean, options?: WaitOptions): Promise<T>;
  waitForMessage(predicate?: (message: ChatMessage) => boolean, options?: WaitOptions): Promise<ChatMessage>;

  chat(text: string): void;
  command(command: string): void;
  tabComplete(text: string, options?: { timeout?: number }): Promise<string[]>;
  moveTo(x: number, y: number, z: number, options?: { onGround?: boolean }): void;
  moveBy(dx: number, dy: number, dz: number, options?: { onGround?: boolean }): void;
  look(yaw: number, pitch: number, options?: { onGround?: boolean }): void;
  sneak(on: boolean): void;
  respawn(): void;
  dig(options?: { x?: number; y?: number; z?: number; face?: number; instant?: boolean }): Position;
  useItem(hand?: number): void;
  click(slot?: number, options?: { mode?: number; button?: number; windowId?: number }): void;
  dropHeld(hotbarSlot?: number): void;
  closeWindow(windowId?: number): void;
  heldItem(slot?: number): void;
  close(reason?: string): Promise<void>;
  describe(): {
    id: string; username: string; host: string; port: number; version: string; clientVersion: string;
    protocol: number; connected: boolean; joined: boolean; capabilities: ClientCapabilities; state: ClientState;
  };

  on(event: 'message', listener: (message: ChatMessage) => void): this;
  on(event: 'title' | 'subtitle' | 'actionBar', listener: (event: TextEvent) => void): this;
  on(event: 'packet', listener: (record: PacketRecord) => void): this;
  on(event: 'state', listener: (state: ClientState) => void): this;
  on(event: 'disconnect' | 'kick' | 'end' | 'error', listener: (payload: any) => void): this;
  on(event: string, listener: (...args: any[]) => void): this;
}

export function connect(input: string | ConnectOptions, extra?: Partial<ConnectOptions>): Promise<VirtualClient>;

export interface ServerPing {
  version?: { name?: string; protocol?: number };
  players?: { max?: number; online?: number };
  description?: unknown;
  latency?: number;
}

export function pingServer(options?: { host?: string; port?: number; timeout?: number; protocol?: number }): Promise<ServerPing>;
export function parseServerAddress(address: string, defaultPort?: number): { host: string; port: number };

export interface DaemonOptions {
  host?: string;
  port?: number;
  token?: string;
}

export class ClientDaemon {
  constructor(options?: DaemonOptions);
  readonly host: string;
  readonly port: number | null;
  readonly token: string;
  readonly url: string;
  readonly clients: Map<string, VirtualClient>;
  start(): Promise<this>;
  close(): Promise<void>;
}

export function createDaemon(options?: DaemonOptions): Promise<ClientDaemon>;

export interface VersionInfo {
  mc: string;
  protocol: number;
  clientVersion: string;
  java: number;
  capabilities: ClientCapabilities;
}

export function getSupportedVersions(): VersionInfo[];
export function describeSupportedVersions(): VersionInfo[];
export function resolveProfile(version: string): ClientProfile;
export function resolveProfileFromPing(response: ServerPing): ClientProfile;
export function capabilityLevel(profile: ClientProfile, action: string): SupportLevel;
export const VERSION_DEFINITIONS: readonly { mc: string; clientVersion: string }[];

export class TestClientError extends Error {
  code: string;
  details?: unknown;
}
export class UnsupportedBehaviorError extends TestClientError {}
export class TimeoutError extends TestClientError {}
export class ConnectionClosedError extends TestClientError {}
export class InvalidStateError extends TestClientError {}

export declare namespace protocol {
  function clientLibraryFor(version: string): unknown;
  function protocolDataFor(version: string): any;
  function protocolNumber(version: string): number | null;
  function protocolSupports(version: string): boolean;
  function packetFields(version: string, packetName: string): string[];
  function supportsPacket(version: string, name: string): boolean;
  function itemIdFor(version: string, name: string): number | null;
  function payloadsFor(version: string): Record<string, (...args: any[]) => any>;
  function packetsFor(version: string): Record<string, string>;
  function capabilitiesFor(version: string): RawCapabilities;
  function tickEndSupported(version: string): boolean;
}

export * from './server.js';
export * from './bridge.js';
