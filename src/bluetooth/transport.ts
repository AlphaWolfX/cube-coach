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
  /** Connects to the same cube once more, after it dropped out. Rejects if it isn't there. */
  reopen(): Promise<CubeTransport>;
}

/** Asks the person for the cube's address when it can't be read automatically; null means they gave up. */
export type AskAddress = (cubeName: string) => Promise<string | null>;

/** Shown to the person as is. */
export class CubeError extends Error {}

/** Finds it in whatever was typed or pasted, such as a whole line from an app. */
export function normaliseAddress(text: string): string | null {
  const [found] = text.match(/(?<![0-9a-z]|[0-9a-f][:-])[0-9a-f]{2}(?:[\s:.–—_-]*[0-9a-f]{2}){5}(?![0-9a-z]|[:-][0-9a-f])/i) ?? [];
  return found ? found.replace(/[^0-9a-f]/gi, '').toUpperCase().match(/../g)!.join(':') : null;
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

/** Remembering is only a convenience, so it may fail. */
const remembered = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string): void {
    try { localStorage.setItem(key, value); } catch { /* asked again next time */ }
  },
  forget(key: string): void {
    try { localStorage.removeItem(key); } catch { /* asked again next time */ }
  },
};

export const rememberedAddress = {
  get: (name: string) => remembered.get(addressKey(name)),
  set: (name: string, address: string) => remembered.set(addressKey(name), address),
  forget: (name: string) => remembered.forget(addressKey(name)),
};

/** The cube this phone connected to last, for finding it again without a search. */
export interface KnownCube { id: string; name: string }

export const knownCube = {
  get(): KnownCube | null {
    try { return JSON.parse(remembered.get('cube') ?? 'null') as KnownCube | null; } catch { return null; }
  },
  set: (cube: KnownCube) => remembered.set('cube', JSON.stringify(cube)),
};
