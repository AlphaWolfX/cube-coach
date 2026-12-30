import type { RawQuaternion } from '../cube/orientation';
import { SOLVED, applyTurn, parseTurns, toPieces } from '../cube/state';
import { GanGen4CubeEncrypter } from './gan/encrypter';
import { CubeError, type CubeTransport, keysFor } from './transport';

const ADDRESS = 'AB:12:34:56:78:9A';
const TURN_CODES = { U: 2, R: 32, F: 8, D: 1, L: 16, B: 4 };
const HISTORY_CODES = { U: 1, R: 5, F: 3, D: 0, L: 4, B: 2 };

interface Logged { face: keyof typeof TURN_CODES; reverse: boolean }

/**
 * A pretend GAN cube that speaks the real encrypted protocol (generation 4),
 * so everything above the Bluetooth radio can be tested without a cube.
 */
export class SimulatedCube implements CubeTransport {
  readonly name = 'GAN simulator';
  readonly generation = 4;
  state = SOLVED;
  /** Turn packets to lose, as a weak Bluetooth link would. */
  dropNext = 0;
  /** What its gyro says. Call `tilt` to change it. Yellow is up and green in front at first. */
  tilted: RawQuaternion = { x: 0, y: -1, z: 0, w: 0 };
  /** From 0 to 100. Call `sendBattery` after changing it. */
  battery = 87;
  /** While true it can't be reached, as when it fell asleep or lies in another room. */
  away = false;

  private readonly cipher: GanGen4CubeEncrypter;
  private readonly history = new Map<number, Logged>();
  private serial = 0;
  private onPacket: (packet: Uint8Array) => void = () => {};
  private onClosed = () => {};

  constructor(readonly address = ADDRESS, private readonly realAddress = address) {
    const { key, iv } = keysFor(this.name);
    const salt = this.realAddress.split(':').map((part) => parseInt(part, 16)).reverse();
    this.cipher = new GanGen4CubeEncrypter(new Uint8Array(key), new Uint8Array(iv), new Uint8Array(salt));
  }

  async listen(onPacket: (packet: Uint8Array) => void, onClosed: () => void): Promise<void> {
    this.onPacket = onPacket;
    this.onClosed = onClosed;
  }

  async close(): Promise<void> { this.onClosed(); }

  async reopen(): Promise<CubeTransport> {
    if (this.away) throw new CubeError('No cube found. Turn a side to wake it, then try again.');
    return this;
  }

  async write(packet: Uint8Array): Promise<void> {
    const message = this.cipher.decrypt(packet);
    if (message[0] === 0xdf) this.sendInfo();
    else if (message[0] === 0xdd && message[3] === 0xed) { this.sendState(); this.tilt(this.tilted); }
    else if (message[0] === 0xdd && message[3] === 0xef) this.sendBattery();
    else if (message[0] === 0xd2) this.state = SOLVED;
    else if (message[0] === 0xd1) this.sendHistory(message[2], message[4]);
  }

  /** Turn the cube, for example "R U R' U2". A half turn is two quarter turns, as on the real cube. */
  turn(text: string): void {
    for (const { face, quarters } of parseTurns(text)) {
      for (let i = 0; i < (quarters === 2 ? 2 : 1); i++) {
        const reverse = quarters === 3;
        this.state = applyTurn(this.state, { face, quarters: reverse ? 3 : 1 });
        this.serial = (this.serial + 1) & 0xff;
        this.history.set(this.serial, { face, reverse });
        if (this.dropNext > 0) { this.dropNext--; continue; }
        this.send(new Bits().byte(0x01).byte(7)
          .little32(Math.floor(performance.now())).little16(this.serial)
          .add(reverse ? 1 : 0, 2).add(TURN_CODES[face], 6));
      }
    }
  }

  tilt(q: RawQuaternion): void {
    this.tilted = q;
    const signed = (v: number) => (v < 0 ? 0x8000 : 0) | Math.round(Math.min(1, Math.abs(v)) * 0x7fff);
    this.send(new Bits().byte(0xec).byte(10)
      .add(signed(q.w), 16).add(signed(q.x), 16).add(signed(q.y), 16).add(signed(q.z), 16));
  }

  sendState(): void {
    const { cp, co, ep, eo } = toPieces(this.state);
    const bits = new Bits().byte(0xed).byte(16).little16(this.serial);
    cp.slice(0, 7).forEach((v) => bits.add(v, 3));
    co.slice(0, 7).forEach((v) => bits.add(v, 2));
    bits.add(0, 2);
    ep.slice(0, 11).forEach((v) => bits.add(v, 4));
    eo.slice(0, 11).forEach((v) => bits.add(v, 1));
    this.send(bits);
  }

  sendBattery(): void { this.send(new Bits().byte(0xef).byte(1).byte(this.battery)); }

  private sendInfo(): void {
    this.send(new Bits().byte(0xfa).byte(5).byte(0).little16(2026).byte(6).byte(25));
    const model = 'Simulator';
    const bits = new Bits().byte(0xfc).byte(model.length + 1).byte(0);
    [...model].forEach((c) => bits.byte(c.charCodeAt(0)));
    this.send(bits);
    this.send(new Bits().byte(0xfd).byte(2).byte(0).add(1, 4).add(0, 4));
    this.send(new Bits().byte(0xfe).byte(2).byte(0).add(1, 4).add(0, 4));
  }

  private sendHistory(from: number, count: number): void {
    const bits = new Bits().byte(0xd1).byte(count / 2 + 1).byte(from);
    for (let i = 0; i < count; i++) {
      const turn = this.history.get((from - i) & 0xff);
      bits.add(turn ? HISTORY_CODES[turn.face] : 7, 3).add(turn?.reverse ? 1 : 0, 1);
    }
    this.send(bits);
  }

  private send(bits: Bits): void {
    const packet = this.cipher.encrypt(bits.toPacket());
    setTimeout(() => this.onPacket(packet), 0);
  }
}

class Bits {
  private text = '';
  add(value: number, length: number): this {
    this.text += value.toString(2).padStart(length, '0');
    return this;
  }
  byte(value: number): this { return this.add(value, 8); }
  little16(value: number): this { return this.byte(value & 0xff).byte((value >> 8) & 0xff); }
  little32(value: number): this { return this.little16(value & 0xffff).little16((value >>> 16) & 0xffff); }
  toPacket(): Uint8Array {
    const bits = this.text.padEnd(160, '0');
    return Uint8Array.from({ length: bits.length / 8 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  }
}
