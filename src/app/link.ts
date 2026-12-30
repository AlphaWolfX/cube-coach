import { batch, signal } from '@preact/signals';
import { isPhone } from '../bluetooth/device';
import { type CubeInfo, type CubeMove, CubeSession } from '../bluetooth/session';
import type { AskAddress, CubeTransport } from '../bluetooth/transport';
import { explain } from '../bluetooth/trouble';
import { OPPOSITE, SCRAMBLE_HOLD, SOLVING_HOLD, type Hold } from '../cube/hold';
import { type Grip, Orientation } from '../cube/orientation';
import { type Face, SOLVED, isSolved, parseTurn } from '../cube/state';
import type { Quat } from '../solve/tilt';
import type { CubePicture } from './picture';

/** Something that follows the cube: a solve, or a drill. Turns and states are in cube names. */
export interface CubeListener {
  /** The cube is there and in this state, or its state had to be corrected. */
  cubeState(state: string, cube: string): void;
  cubeTurn(move: CubeMove): void;
  cubeTilt(q: Quat): void;
  /** It was put straight on screen: from now on every tilt is turned by this much. The cube itself didn't move. */
  cubeCentred?(by: Quat): void;
  /** It disconnected, or something else follows it now. */
  cubeGone(): void;
  /** How to ask for the cube to be held while that isn't known. `SCRAMBLE_HOLD` if left out. */
  readonly hold?: Hold;
  /** Whether something is running that a short break in the connection shouldn't end. */
  waits?(): boolean;
}

export type LinkStatus = 'off' | 'connecting' | 'on' | 'unsupported';

export interface LinkOptions {
  /** Finds the cube and opens it. Null if this browser can't. */
  open: ((ask: AskAddress) => Promise<CubeTransport>) | null;
  /** Waits for the cube from last time, where that needs no tap. Returns null if there isn't one. */
  known?: () => Promise<CubeTransport> | null;
  picture: CubePicture;
  /** Called when the cube connects, and again after coming back to the app. */
  keepScreenOn?: () => void;
  /** How long a cube that dropped out may take to come back, in milliseconds. */
  patience?: number;
  /** Hears everything the cube does, whoever follows it. */
  always?: CubeListener;
}

/** Long enough for a weak moment in the connection, or to wake the cube with a turn. */
const PATIENCE_MS = 20_000;
const TRY_AGAIN_MS = 500;
/** Held another way for this long, it's no longer just passing through. */
const HELD_MS = 300;

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** The connection to the cube, and everything known about it. */
export class CubeLink {
  readonly status = signal<LinkStatus>('off');
  /** What went wrong, and what to do about it. */
  readonly problem = signal('');
  readonly name = signal('');
  /** The cube's own Bluetooth address, which a computer has to be told. */
  readonly address = signal('');
  /** From 0 to 100; null until the cube says. */
  readonly battery = signal<number | null>(null);
  readonly state = signal(SOLVED);
  /** Which sides are up and in front, from moment to moment; null until the cube says. */
  readonly grip = signal<Grip | null>(null);
  /**
   * How it's held, for naming turns to the person holding it. It follows once they've held it that way for
   * a moment. Null while it isn't known which way is up: then ask for `asked`, and name turns as if they do.
   */
  readonly hold = signal<Hold | null>(null);
  readonly asked = signal<Hold>(SCRAMBLE_HOLD);
  readonly info = signal<CubeInfo>({});
  /** For the technical details in Settings. */
  readonly turns = signal<readonly string[]>([]);
  readonly counts = signal({ read: 0, recovered: 0, corrections: 0 });
  /** How often the cube has said how it's held. Not a signal: it changes many times a second. */
  tilts = 0;
  /** Counts up whenever the cube may count its tilt from another start than before. */
  tiltStart = 0;
  /** Set while the person has to type the cube's address. */
  readonly asking = signal<{ answer: (address: string | null) => void } | null>(null);

  private session: CubeSession | null = null;
  private orientation = new Orientation();
  /** Whether this connection knows which way the cube is held. */
  private centred = false;
  private turnedRight: Face | null = null;
  private holding: ReturnType<typeof setTimeout> | undefined;
  /** They disconnected it themselves, so it shouldn't come back by itself. */
  private left = false;
  private readonly listeners: CubeListener[] = [];

  constructor(private readonly options: LinkOptions) {
    if (options.open) return;
    this.status.value = 'unsupported';
    this.problem.value = `Open this page in ${isPhone() ? 'Bluefy' : 'Chrome or Edge'} to connect.`;
  }

  /**
   * Follow the cube until the returned function is called. Only the latest follower hears
   * from it: a drill opened over the solve page takes the cube, and gives it back.
   */
  follow(listener: CubeListener): () => void {
    this.listener?.cubeGone();
    this.listeners.push(listener);
    this.askFor(listener);
    if (this.session) listener.cubeState(this.session.state, this.name.peek());
    return () => {
      const wasLatest = this.listener === listener;
      this.listeners.splice(this.listeners.indexOf(listener), 1);
      if (!wasLatest) return;
      listener.cubeGone();
      if (this.listener) this.askFor(this.listener);
      if (this.session) this.listener?.cubeState(this.session.state, this.name.peek());
    };
  }

  /** Whether a page is doing something with the cube. */
  get isFollowed(): boolean { return !!this.listener; }

  private get listener(): CubeListener | undefined { return this.listeners[this.listeners.length - 1]; }

  private tell(what: (listener: CubeListener) => void): void {
    if (this.options.always) what(this.options.always);
    if (this.listener) what(this.listener);
  }

  async connect(): Promise<void> {
    const { open } = this.options;
    if (!open || this.status.peek() !== 'off') return;
    this.left = false;
    await this.first(open(() => this.ask()));
  }

  /** Waits quietly for the cube from last time, when the app opens or comes back. If it isn't there, nothing is said. */
  async find(): Promise<void> {
    const known = this.status.peek() === 'off' && !this.left && this.options.known?.();
    if (!known) return;
    await this.first(known);
    if (this.status.peek() === 'off') this.problem.value = '';
  }

  async disconnect(): Promise<void> {
    this.left = true;
    await this.session?.close();
    this.problem.value = '';
  }

  /** A cube that may be another one, or may have been anywhere since. */
  private async first(opening: Promise<CubeTransport>): Promise<void> {
    this.orientation = new Orientation();
    this.orientation.recentre(this.asked.peek());
    this.forgetHold();
    batch(() => {
      this.status.value = 'connecting';
      this.problem.value = '';
      this.battery.value = this.grip.value = null;
      this.info.value = {};
      this.turns.value = [];
      this.counts.value = { read: 0, recovered: 0, corrections: 0 };
    });
    try {
      await this.start(await opening);
    } catch (error) {
      console.error(error);
      batch(() => {
        this.status.value = 'off';
        this.problem.value = explain(error);
      });
    }
  }

  private async start(transport: CubeTransport): Promise<void> {
    const { picture } = this.options;
    this.name.value = transport.name;
    this.address.value = transport.address;
    let gone = false;
    const session = await CubeSession.open(transport, {
      state: (state, reason) => {
        picture.show(state);
        this.state.value = state;
        if (reason === 'corrected') this.count('corrections');
        // Until it's fully open, `follow` isn't given it either.
        if (this.session) this.tell((listener) => listener.cubeState(state, transport.name));
      },
      move: (move) => batch(() => {
        picture.turn(parseTurn(move.turn));
        this.state.value = move.state;
        this.turns.value = [...this.turns.peek(), move.turn].slice(-12);
        this.count('read');
        if (move.cubeTime === null) this.count('recovered');
        if (this.session) this.tell((listener) => listener.cubeTurn(move));
      }),
      gyro: (quaternion) => {
        this.tilts++;
        const held = this.orientation.update(quaternion);
        this.tell((listener) => listener.cubeTilt(held));
        this.showHold();
      },
      battery: (percent) => { this.battery.value = percent; },
      info: (info) => { this.info.value = info; },
      closed: () => {
        gone = true;
        this.session = null;
        void this.comeBack(transport);
      },
    });
    if (gone) return;
    this.session = session;
    this.status.value = 'on';
    this.tell((listener) => listener.cubeState(session.state, transport.name));
    this.options.keepScreenOn?.();
  }

  /** It dropped out. That's often only for a moment, so it's looked for before anyone hears of it. */
  private async comeBack(transport: CubeTransport): Promise<void> {
    const waiting = !this.left && this.listener?.waits?.();
    if (!waiting) this.tell((listener) => listener.cubeGone());
    // The cube may count its tilt from another start by the time it's back.
    this.forgetHold();
    const until = Date.now() + (this.options.patience ?? PATIENCE_MS);
    if (!this.left) this.status.value = 'connecting';
    while (!this.left && Date.now() < until) {
      try {
        const again = await inTime(transport.reopen(), until - Date.now());
        // Whatever was said about how it's held while it was away, it wasn't there to be told.
        this.forgetHold();
        return await this.start(again);
      } catch {
        await pause(Math.min(TRY_AGAIN_MS, Math.max(0, until - Date.now())));
      }
    }
    this.status.value = 'off';
    if (!this.left) this.problem.value = 'The cube disconnected. Turn a side to wake it, then connect.';
    if (waiting) this.tell((listener) => listener.cubeGone());
  }

  /** Call while the cube is held white up, green in front, or another way that's known. */
  recentre(held = SCRAMBLE_HOLD): void {
    this.centred = true;
    this.tiltStart++;
    const before = this.orientation.current();
    this.orientation.recentre(held);
    const by = this.orientation.current().multiply(before.invert());
    this.tell((listener) => listener.cubeCentred?.(by));
    this.showHold();
    this.hold.value = this.grip.peek() && held;
  }

  /**
   * For the button that's always beside the cube. They hold it with green in front, and white or yellow up: as
   * this page asks for, or in the middle of a solve, whichever is up. Returns how that is.
   */
  straighten(): Hold {
    const { listener } = this;
    const isYellowUp = listener?.waits?.() && this.grip.peek()?.up === 'D';
    const held = isYellowUp ? SOLVING_HOLD : listener?.hold ?? SCRAMBLE_HOLD;
    this.recentre(held);
    return held;
  }

  /** Until it's known how the cube is held, it's shown the way it should be. */
  private askFor({ hold = SCRAMBLE_HOLD }: CubeListener): void {
    if (this.centred || same(this.asked.peek(), hold)) return;
    this.asked.value = hold;
    this.tiltStart++;
    this.orientation.recentre(hold);
    if (this.session) this.showHold();
  }

  /**
   * They turned `face` when it was asked for. Someone holding the cube another way gets some letters right by
   * chance, but only on opposite sides. So two that aren't opposite show it's held as they were asked to.
   */
  turnedAsAsked(face: Face): void {
    if (this.centred) return;
    if (this.turnedRight && this.turnedRight !== face && this.turnedRight !== OPPOSITE[face]) this.recentre(this.asked.peek());
    this.turnedRight = face;
  }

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

  private forgetHold(): void {
    this.centred = false;
    this.tiltStart++;
    this.turnedRight = null;
    clearTimeout(this.holding);
    this.hold.value = null;
  }

  private showHold(): void {
    this.options.picture.hold(this.orientation.current());
    const grip = this.orientation.grip();
    if (same(this.grip.peek(), grip)) return;
    this.grip.value = grip;
    clearTimeout(this.holding);
    if (this.centred && !same(this.hold.peek(), grip)) this.holding = setTimeout(() => { this.hold.value = grip; }, HELD_MS);
  }

  private ask(): Promise<string | null> {
    return new Promise((resolve) => {
      this.asking.value = { answer: (address) => { this.asking.value = null; resolve(address); } };
    });
  }
}

const same = (a: Hold | null, b: Hold): boolean => a?.up === b.up && a.front === b.front;

/** Rejects if it takes too long, and closes what still opens after that. */
function inTime(opening: Promise<CubeTransport>, ms: number): Promise<CubeTransport> {
  return new Promise((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => { late = true; reject(new Error('Too late')); }, ms);
    opening.then((transport) => {
      clearTimeout(timer);
      if (late) void transport.close().catch(() => {});
      else resolve(transport);
    }, reject);
  });
}
