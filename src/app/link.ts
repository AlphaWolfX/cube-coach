import { batch, signal } from '@preact/signals';
import { type CubeInfo, type CubeMove, CubeSession } from '../bluetooth/session';
import type { AskAddress, CubeTransport } from '../bluetooth/transport';
import { explain } from '../bluetooth/trouble';
import { type Grip, Orientation } from '../cube/orientation';
import { SOLVED, isSolved, parseTurn } from '../cube/state';
import type { Quat } from '../solve/tilt';
import type { CubePicture } from './picture';

/** Something that follows the cube: a solve, or a drill. Turns and states are in cube names. */
export interface CubeListener {
  /** The cube is there and in this state, or its state had to be corrected. */
  cubeState(state: string, cube: string): void;
  cubeTurn(move: CubeMove): void;
  cubeTilt(q: Quat): void;
  /** It disconnected, or something else follows it now. */
  cubeGone(): void;
}

export type LinkStatus = 'off' | 'connecting' | 'on' | 'unsupported';

export interface LinkOptions {
  /** Finds the cube and opens it. Null if this browser can't. */
  open: ((ask: AskAddress) => Promise<CubeTransport>) | null;
  picture: CubePicture;
  /** Called when the cube connects, and again after coming back to the app. */
  keepScreenOn?: () => void;
}

/** The connection to the cube, and everything known about it. */
export class CubeLink {
  readonly status = signal<LinkStatus>('off');
  /** What went wrong, and what to do about it. */
  readonly problem = signal('');
  readonly name = signal('');
  /** From 0 to 100; null until the cube says. */
  readonly battery = signal<number | null>(null);
  readonly state = signal(SOLVED);
  /** Which sides are up and in front; null until the cube says. */
  readonly grip = signal<Grip | null>(null);
  readonly info = signal<CubeInfo>({});
  /** For the technical details in Settings. */
  readonly turns = signal<readonly string[]>([]);
  readonly counts = signal({ read: 0, recovered: 0, corrections: 0 });
  /** How often the cube has said how it's held. Not a signal: it changes many times a second. */
  tilts = 0;
  /** Set while the person has to type the cube's address. */
  readonly asking = signal<{ answer: (address: string | null) => void } | null>(null);

  private session: CubeSession | null = null;
  private orientation = new Orientation();
  /** Whether this connection knows for sure which way the cube is held. */
  private centred = false;
  private readonly listeners: CubeListener[] = [];

  constructor(private readonly options: LinkOptions) {
    if (options.open) return;
    this.status.value = 'unsupported';
    this.problem.value = 'Open this page in Bluefy to connect.';
  }

  /**
   * Follow the cube until the returned function is called. Only the latest follower hears
   * from it: a drill opened over the solve page takes the cube, and gives it back.
   */
  follow(listener: CubeListener): () => void {
    this.listener?.cubeGone();
    this.listeners.push(listener);
    if (this.session) listener.cubeState(this.session.state, this.name.peek());
    return () => {
      const wasLatest = this.listener === listener;
      this.listeners.splice(this.listeners.indexOf(listener), 1);
      if (!wasLatest) return;
      listener.cubeGone();
      if (this.session) this.listener?.cubeState(this.session.state, this.name.peek());
    };
  }

  private get listener(): CubeListener | undefined { return this.listeners[this.listeners.length - 1]; }

  async connect(): Promise<void> {
    const { open, picture } = this.options;
    if (!open || this.status.peek() !== 'off') return;
    this.orientation = new Orientation();
    this.centred = false;
    batch(() => {
      this.status.value = 'connecting';
      this.problem.value = '';
      this.battery.value = null;
      this.grip.value = null;
      this.info.value = {};
      this.turns.value = [];
      this.counts.value = { read: 0, recovered: 0, corrections: 0 };
    });
    try {
      const transport = await open(() => this.ask());
      this.name.value = transport.name;
      this.session = await CubeSession.open(transport, {
        state: (state, reason) => {
          picture.show(state);
          this.state.value = state;
          if (reason === 'corrected') this.count('corrections');
          // Until it's fully open, `follow` isn't given it either.
          if (this.session) this.listener?.cubeState(state, transport.name);
        },
        move: (move) => batch(() => {
          picture.turn(parseTurn(move.turn));
          this.state.value = move.state;
          this.turns.value = [...this.turns.peek(), move.turn].slice(-12);
          this.count('read');
          if (move.cubeTime === null) this.count('recovered');
          if (this.session) this.listener?.cubeTurn(move);
        }),
        gyro: (quaternion) => {
          this.tilts++;
          const held = this.orientation.update(quaternion);
          this.listener?.cubeTilt(held);
          this.showHold();
        },
        battery: (percent) => { this.battery.value = percent; },
        info: (info) => { this.info.value = info; },
        closed: () => {
          this.session = null;
          this.status.value = 'off';
          this.problem.value = 'The cube disconnected. Turn a side to wake it, then connect.';
          this.listener?.cubeGone();
        },
      });
      this.status.value = 'on';
      this.listener?.cubeState(this.session.state, transport.name);
      this.options.keepScreenOn?.();
    } catch (error) {
      console.error(error);
      this.session = null;
      batch(() => {
        this.status.value = 'off';
        this.problem.value = explain(error);
      });
    }
  }

  async disconnect(): Promise<void> {
    await this.session?.close();
    this.problem.value = '';
  }

  /** Call while the cube is held white up, green in front. */
  recentre(): void {
    this.centred = true;
    this.orientation.recentre();
    this.showHold();
  }

  /** The same, for when that's only very likely: it counts once for each connection, and never over a recentring. */
  heldAsUsual(): void { if (!this.centred) this.recentre(); }

  /** Tells the cube it's solved, for when its own tracking has gone wrong. False if that didn't reach it. */
  async markSolved(): Promise<boolean> {
    if (!this.session) return false;
    return this.session.markSolved().then(() => true, () => false);
  }

  get solved(): boolean { return isSolved(this.state.value); }

  private count(what: 'read' | 'recovered' | 'corrections'): void {
    const counts = this.counts.peek();
    this.counts.value = { ...counts, [what]: counts[what] + 1 };
  }

  private showHold(): void {
    this.options.picture.hold(this.orientation.current());
    const grip = this.orientation.grip();
    const old = this.grip.peek();
    if (old?.up !== grip.up || old.front !== grip.front) this.grip.value = grip;
  }

  private ask(): Promise<string | null> {
    return new Promise((resolve) => {
      this.asking.value = { answer: (address) => { this.asking.value = null; resolve(address); } };
    });
  }
}
