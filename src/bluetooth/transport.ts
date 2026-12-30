import {
  GAN_ENCRYPTION_KEYS,
  GAN_GEN2_COMMAND_CHARACTERISTIC, GAN_GEN2_SERVICE, GAN_GEN2_STATE_CHARACTERISTIC,
  GAN_GEN3_COMMAND_CHARACTERISTIC, GAN_GEN3_SERVICE, GAN_GEN3_STATE_CHARACTERISTIC,
  GAN_GEN4_COMMAND_CHARACTERISTIC, GAN_GEN4_SERVICE, GAN_GEN4_STATE_CHARACTERISTIC,
} from './gan/definitions';

export type Generation = 2 | 3 | 4;

export interface CubeService { generation: Generation; service: string; command: string; state: string }

/** A GAN cube is recognised by the Bluetooth service it offers, not by its model name. */
export const CUBE_SERVICES: readonly CubeService[] = [
  { generation: 2, service: GAN_GEN2_SERVICE, command: GAN_GEN2_COMMAND_CHARACTERISTIC, state: GAN_GEN2_STATE_CHARACTERISTIC },
  { generation: 3, service: GAN_GEN3_SERVICE, command: GAN_GEN3_COMMAND_CHARACTERISTIC, state: GAN_GEN3_STATE_CHARACTERISTIC },
  { generation: 4, service: GAN_GEN4_SERVICE, command: GAN_GEN4_COMMAND_CHARACTERISTIC, state: GAN_GEN4_STATE_CHARACTERISTIC },
];

export const CUBE_NAME_PREFIXES = ['GAN', 'MG', 'AiCube'];

export const isCubeName = (name: string | undefined): name is string =>
  !!name && CUBE_NAME_PREFIXES.some((prefix) => name.startsWith(prefix));

/** An open Bluetooth link that carries encrypted packets. Bluefy, the iPhone app and the simulator each have one. */
export interface CubeTransport {
  readonly name: string;
  readonly address: string;
  readonly generation: Generation;
  /** Start receiving. Called once, before the first write. */
  listen(onPacket: (packet: Uint8Array) => void, onClosed: () => void): Promise<void>;
  write(packet: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

/** Asks the person for the cube's address when it can't be read automatically; null means they gave up. */
export type AskAddress = (cubeName: string) => Promise<string | null>;

/** Shown to the person as is. */
export class CubeError extends Error {}

export function normaliseAddress(text: string): string | null {
  const hex = text.replace(/[^0-9a-f]/gi, '').toUpperCase();
  return hex.length === 12 ? hex.match(/../g)!.join(':') : null;
}

/** GAN cubes put their address, reversed, in the last six of nine advertised bytes. */
export function addressFromAdvert(bytes: Uint8Array): string | null {
  const data = bytes.slice(0, 9);
  if (data.length < 6) return null;
  return [...data.slice(-6)].reverse().map((b) => b.toString(16).padStart(2, '0')).join(':').toUpperCase();
}

/** GAN company identifiers all end in 01. */
export const isGanCompany = (id: number): boolean => (id & 0xff) === 0x01;

export const keysFor = (name: string) => GAN_ENCRYPTION_KEYS[name.startsWith('AiCube') ? 1 : 0];

const addressKey = (name: string) => `cube-address:${name}`;

export const rememberedAddress = {
  get(name: string): string | null {
    try { return localStorage.getItem(addressKey(name)); } catch { return null; }
  },
  set(name: string, address: string): void {
    try { localStorage.setItem(addressKey(name), address); } catch { /* only a convenience */ }
  },
  forget(name: string): void {
    try { localStorage.removeItem(addressKey(name)); } catch { /* only a convenience */ }
  },
};
