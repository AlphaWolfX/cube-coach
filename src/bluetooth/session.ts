import { SOLVED, applyTurn, parseTurn } from '../cube/state';
import type { RawQuaternion } from '../cube/orientation';
import { GanGen2CubeEncrypter, type GanCubeEncrypter } from './gan/encrypter';
import {
  GanGen2ProtocolDriver, GanGen3ProtocolDriver, GanGen4ProtocolDriver,
  type GanCubeCommand, type GanCubeEvent, type GanCubeRawConnection, type GanProtocolDriver,
} from './gan/protocol';
import { CubeError, type CubeTransport, keysFor, rememberedAddress } from './transport';

export interface CubeMove {
  /** A quarter turn, such as R or U'. */
  turn: string;
  /** The whole cube after the turn. */
  state: string;
  /** Milliseconds on this device's clock; null if the packet was lost and the turn recovered later. */
  localTime: number | null;
  /** Milliseconds on the cube's own clock; null if recovered. */
  cubeTime: number | null;
}

export interface CubeInfo { model?: string; firmware?: string; hardware?: string }

export interface SessionEvents {
  /** The state was read from the cube: on connecting, or because ours had drifted from it. */
  state: (state: string, reason: 'connected' | 'corrected' | 'marked-solved') => void;
  move: (move: CubeMove) => void;
  gyro: (quaternion: RawQuaternion) => void;
  battery: (percent: number) => void;
  info: (info: CubeInfo) => void;
  closed: () => void;
}

const DRIVERS = { 2: GanGen2ProtocolDriver, 3: GanGen3ProtocolDriver, 4: GanGen4ProtocolDriver };
const FIRST_STATE_TIMEOUT = 6_000;

/** A live cube: decrypts its packets, keeps the state right and reports what happens. */
export class CubeSession {
  state = SOLVED;
  readonly name: string;
  readonly generation: number;

  private readonly driver: GanProtocolDriver;
  private readonly encrypter: GanCubeEncrypter;
  private readonly link: GanCubeRawConnection;
  private writes: Promise<unknown> = Promise.resolve();
  private lastSerial: number | null = null;
  private disputed: string | null = null;
  private ready = false;
  private closed = false;
  private onReady = () => {};
  private onFailed = (_: Error) => {};

  private constructor(private readonly transport: CubeTransport, private readonly events: SessionEvents) {
    this.name = transport.name;
    this.generation = transport.generation;
    this.driver = new DRIVERS[transport.generation]();
    const { key, iv } = keysFor(transport.name);
    const salt = transport.address.split(':').map((part) => parseInt(part, 16)).reverse();
    this.encrypter = new GanGen2CubeEncrypter(new Uint8Array(key), new Uint8Array(iv), new Uint8Array(salt));
    this.link = {
      // Queued, not awaited: a slow write must not let a later packet overtake this one.
      sendCommandMessage: async (message) => { void this.send(message).catch(() => {}); },
      disconnect: () => this.close(),
    };
  }

  /** Resolves once the cube's real state has been read. */
  static async open(transport: CubeTransport, events: SessionEvents): Promise<CubeSession> {
    const session = new CubeSession(transport, events);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const firstState = new Promise<void>((resolve, reject) => {
      session.onReady = resolve;
      session.onFailed = reject;
      timer = setTimeout(() => {
        // Data that can't be decoded nearly always means a wrong address, so don't reuse it.
        rememberedAddress.forget(transport.name);
        reject(new CubeError('Connected, but the cube’s data couldn’t be read. Try again.'));
      }, FIRST_STATE_TIMEOUT);
    });
    firstState.catch(() => {});
    try {
      await transport.listen((packet) => void session.receive(packet), () => session.handleClosed());
      await session.command('REQUEST_HARDWARE');
      await session.command('REQUEST_FACELETS');
      await session.command('REQUEST_BATTERY');
      await firstState;
    } catch (error) {
      session.closed = true;
      await transport.close().catch(() => {});
      throw error;
    } finally {
      clearTimeout(timer);
    }
    rememberedAddress.set(transport.name, transport.address);
    return session;
  }

  /** Tell the cube it is solved right now, for when its own tracking has gone wrong. */
  async markSolved(): Promise<void> {
    await this.command('REQUEST_RESET');
    this.state = SOLVED;
    this.events.state(SOLVED, 'marked-solved');
    await this.command('REQUEST_FACELETS');
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.handleClosed();
    await this.transport.close().catch(() => {});
  }

  private handleClosed(): void {
    if (this.closed) return;
    this.closed = true;
    this.onFailed(new CubeError('The cube disconnected.'));
    if (this.ready) this.events.closed();
  }

  private command(type: GanCubeCommand['type']): Promise<void> {
    const message = this.driver.createCommandMessage({ type } as GanCubeCommand);
    return message ? this.send(message) : Promise.resolve();
  }

  /** Bluetooth allows one write at a time. */
  private send(message: Uint8Array): Promise<void> {
    const write = this.writes.then(() => this.transport.write(this.encrypter.encrypt(message)));
    this.writes = write.catch(() => {});
    return write;
  }

  private async receive(packet: Uint8Array): Promise<void> {
    if (this.closed || packet.length < 16) return;
    for (const event of await this.driver.handleStateEvent(this.link, this.encrypter.decrypt(packet))) this.handle(event);
  }

  private handle(event: GanCubeEvent): void {
    if (this.closed) return;
    switch (event.type) {
      case 'FACELETS':
        if (!isPossible(event.state)) return;
        if (!this.ready) {
          this.ready = true;
          this.lastSerial = event.serial & 0xff;
          this.state = event.facelets;
          this.events.state(this.state, 'connected');
          this.onReady();
        } else if ((event.serial & 0xff) === this.lastSerial && event.facelets !== this.state) {
          // Same turn count but a different cube. Believe the cube once it says so twice:
          // some firmware sends one wrong state when its turn counter wraps around.
          if (this.disputed === event.facelets) {
            this.disputed = null;
            this.state = event.facelets;
            this.events.state(this.state, 'corrected');
          } else {
            this.disputed = event.facelets;
            void this.command('REQUEST_FACELETS').catch(() => {});
          }
        }
        break;
      case 'MOVE':
        if (!this.ready) return;
        this.lastSerial = event.serial & 0xff;
        this.disputed = null;
        this.state = applyTurn(this.state, parseTurn(event.move));
        this.events.move({
          turn: event.move, state: this.state, localTime: event.localTimestamp, cubeTime: event.cubeTimestamp,
        });
        break;
      case 'GYRO':
        this.events.gyro(event.quaternion);
        break;
      case 'BATTERY':
        this.events.battery(event.batteryLevel);
        break;
      case 'HARDWARE':
        this.events.info({ model: event.hardwareName, firmware: event.softwareVersion, hardware: event.hardwareVersion });
        break;
    }
  }
}

/** Packets decoded with the wrong address give nonsense; a real cube has each piece exactly once. */
function isPossible({ CP, EP }: { CP: number[]; EP: number[] }): boolean {
  const once = (perm: number[]) => new Set(perm).size === perm.length && perm.every((p) => p >= 0 && p < perm.length);
  return once(CP) && once(EP);
}
