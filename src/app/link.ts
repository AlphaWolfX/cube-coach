import { type ReadonlySignal, batch, signal } from '@preact/signals';
import { isPhone } from '../bluetooth/device';
import { type CubeInfo, type CubeMove, CubeSession } from '../bluetooth/session';
import type { AskAddress, CubeTransport } from '../bluetooth/transport';
import { explain } from '../bluetooth/trouble';
import { OPPOSITE, SOLVING_HOLD, type Hold, wasWide } from '../cube/hold';
import { type Grip, Orientation } from '../cube/orientation';
import { type Face, SOLVED, type Turn, isSolved, parseTurn } from '../cube/state';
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
  /** The cube disconnected, whoever was following it. */
  gone?(): void;
}

/** Long enough for a weak moment in the connection, or to wake the cube with a turn. */
const PATIENCE_MS = 20_000;
const TRY_AGAIN_MS = 500;
/** Held another way for this long, it's no longer just passing through. */
export const HELD_MS = 300;
/** A side's report and the cube going round with it belong together if they're no further apart: the hand turned two layers. */
const WIDE_MS = 600;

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
  /**
   * The last turn the cube reported, if the whole cube went round with it: the hand turned two layers and the cube reports
   * the side that stayed. Null after any other turn. For taking such a turn back as the one turn it was.
   */
  readonly wide = signal<Turn | null>(null);
  readonly asked: ReadonlySignal<Hold> = signal(SOLVING_HOLD);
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
  private heard: { turn: Turn; at: number } | null = null;
  /** How the cube was held before it was last taken another way, and when that was. */
  private regrip: { from: Grip; at: number } | null = null;
  private holding: ReturnType<typeof setTimeout> | undefined;
  /** They disconnected it themselves, so it shouldn't come back by itself. */
  private left = false;
  private readonly listeners: CubeListener[] = [];

  constructor(private readonly options: LinkOptions) {
    options.picture.setHold(this.asked.peek());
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
    if (this.session) listener.cubeState(this.session.state, this.name.peek());
    return () => {
      const wasLatest = this.listener === listener;
      this.listeners.splice(this.listeners.indexOf(listener), 1);
      if (!wasLatest) return;
      listener.cubeGone();
      if (this.session) this.listener?.cubeState(this.session.state, this.name.peek());
    };
  }

  /** Whether a page is doing something with the cube. */
  get isFollowed(): boolean { return !!this.listener; }

  private get listener(): CubeListener | undefined { return this.listeners[this.listeners.length - 1]; }

  private tell(what: (listener: CubeListener) => void): void {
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

  /** After a disconnect they didn't ask for: the cube is waited for again, as when the app opens. */
  async findAgain(): Promise<void> {
    this.left = false;
    await this.find();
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
        this.heard = { turn: parseTurn(move.turn), at: Date.now() };
        this.wide.value = this.wentRound(this.grip.peek());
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
    this.options.gone?.();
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

  /** Call while the cube is held the way it's asked for, or another way that's known. */
  recentre(held = this.asked.peek()): void {
    this.centred = true;
    this.tiltStart++;
    const before = this.orientation.current();
    this.orientation.recentre(held);
    const by = this.orientation.current().multiply(before.invert());
    this.tell((listener) => listener.cubeCentred?.(by));
    this.showHold();
    this.hold.value = this.grip.peek() && held;
  }

  /** For the button that's always beside the cube. They hold it as it's asked for, in the middle of a solve too. Returns how that is. */
  straighten(): Hold {
    this.recentre();
    return this.asked.peek();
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

  /** The turn just heard, if the cube went from how it was held to `grip` with it, the way it does when two layers are turned. */
  private wentRound(grip: Grip | null): Turn | null {
    const { heard, regrip } = this;
    if (!heard || !regrip || !grip || Math.abs(heard.at - regrip.at) > WIDE_MS) return null;
    return wasWide(heard.turn, regrip.from, grip) ? heard.turn : null;
  }

  private forgetHold(): void {
    this.heard = this.regrip = null;
    this.wide.value = null;
    this.centred = false;
    this.tiltStart++;
    this.turnedRight = null;
    clearTimeout(this.holding);
    this.hold.value = null;
  }

  private showHold(): void {
    this.options.picture.hold(this.orientation.current());
    const grip = this.orientation.grip();
    const from = this.grip.peek();
    if (same(from, grip)) return;
    this.grip.value = grip;
    if (from) {
      this.regrip = { from, at: Date.now() };
      this.wide.value = this.wentRound(grip) ?? this.wide.peek();
    }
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
