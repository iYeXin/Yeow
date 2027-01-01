import type { RawCapabilities } from './index.js';

export const CAPS_SCHEMA: number;
export const DEFAULT_VERSION: string;
export const PACKETS: Readonly<Record<string, string>>;
export const payloads: Record<string, (...args: any[]) => any>;

export function clientLibraryFor(version: string): unknown;
export function protocolDataFor(version: string): any;
export function protocolNumber(version: string): number | null;
export function protocolSupports(version: string): boolean;
export function cmpVersion(a: string, b: string): -1 | 0 | 1;
export function packetFields(version: string, packetName: string): string[];
export function supportsPacket(version: string, name: string): boolean;
export function itemIdFor(version: string, name: string): number | null;
export function itemNameFor(version: string, id: number): string | null;
export function packetsFor(version: string): Record<string, string>;
export function emptyItemFor(version: string): unknown;
export function fieldTypeOf(version: string, packetName: string, field: string): string;
export function capabilitiesFor(version: string): RawCapabilities;
export function resolveProtocol(options?: { serverVersion?: string; clientVersion?: string }): {
  serverVersion: string;
  clientVersion: string;
  protocol: number | null;
  packets: Record<string, string>;
  caps: RawCapabilities & { serverVersion: string };
};
export function assertPacketsSupported(version: string, table?: Record<string, string>): Record<string, string>;
export function payloadsFor(version: string): Record<string, (...args: any[]) => any>;
export function tickEndSupported(version: string): boolean;
