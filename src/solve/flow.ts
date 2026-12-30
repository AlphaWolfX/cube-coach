import type { CubeMove } from '../bluetooth/session';
import { SOLVED, applyTurns, isSolved, parseTurn } from '../cube/state';
import { ScrambleGuide } from '../scramble/guide';
import type { Scrambler } from '../scramble/scrambler';
import { type TimedTurn, turnTimes } from './clock';
import { type Penalty, type Recording, type Solve, type SolveEntry, countTurns } from './solve';
import { type Quat, TiltLog, angleBetween, plain, turnedBy } from './tilt';

/**
 * no-cube: waiting for a connection. preparing: working out turns to show.
 * scrambling: following the scramble. ready: the next turn starts the timer. solving: it's running.
 */
export type Phase = 'no-cube' | 'preparing' | 'scrambling' | 'ready' | 'solving';

export const INSPECTION_MS = 15_000;
/** Someone who still hasn't started by now is doing something else, so the countdown waits for them again. */
const INSPECTION_OVER_MS = 17_000;
/** Tilting the scrambled cube this far means it was picked up to look at. */
const PICKED_UP = (30 * Math.PI) / 180;
/** After this many wrong turns, new turns from here are quicker than undoing them all. */
const REROUTE_AFTER = 6;
const TILT_BEFORE_START_MS = 60_000;
/** A running solve is written down this often. */
const KEEP_EVERY_MS = 1_000;

export interface FlowOptions {
  scrambler: Scrambler;
  /** Must store the solve before anything else happens to it. */
  save: (solve: Solve, recording: Recording) => void;
  /**
   * The solve so far, as a DNF: after its first turn and then about once a second, so it isn't lost if the
   * app is closed. Null once it turns out not to be a solve. `save` gets the same `id` in the end.
   */
  keep?: (entry: SolveEntry | null) => void;
  changed: () => void;
  inspection: () => boolean;
  now?: () => number;
  today?: () => Date;
}

/** Runs one solve after another from what the cube reports. Knows nothing about the screen. */
export class SolveFlow {
  phase: Phase = 'no-cube';
  scramble = '';
  guide = new ScrambleGuide('');
  problem = '';
  /** The scrambled cube a solve starts from. */
  target = SOLVED;

  private cube: string | null = null;
  private state = SOLVED;
  private asked = 0;

  private readyAt = 0;
  /** How the cube was held when the countdown began to wait, and when it was picked up after that. */
  private resting: Quat | null = null;
  private pickedUpAt: number | null = null;

  private id = '';
  private startedAt = 0;
  private startedOn = new Date(0);
  /** Started after the 15 seconds. */
  private late = false;
  private keptAt = 0;
  private turns: (TimedTurn & { turn: string })[] = [];
  private tilt = new TiltLog();

  private readonly now: () => number;
  private readonly today: () => Date;

  constructor(private readonly options: FlowOptions) {
    this.now = options.now ?? (() => performance.now());
    this.today = options.today ?? (() => new Date());
  }

  get elapsed(): number { return this.phase === 'solving' ? this.now() - this.startedAt : 0; }

  /** Milliseconds of inspection left, below zero when over; null if there's no countdown. It runs from when the cube is picked up. */
  get inspectionLeft(): number | null {
    return this.phase === 'ready' && this.options.inspection() ? INSPECTION_MS - this.inspected : null;
  }

  private get inspected(): number { return this.pickedUpAt === null || this.tooLate ? 0 : this.now() - this.pickedUpAt; }
  private get tooLate(): boolean { return this.pickedUpAt !== null && this.now() - this.pickedUpAt >= INSPECTION_OVER_MS; }

  /** The cube connected, or its state had to be corrected. */
  cubeState(state: string, cube: string): void {
    this.cube = cube;
    this.state = state;
    if (this.phase === 'solving') {
      // The last turns never arrived, so nobody knows quite when it was solved. It was no later than now.
      if (isSolved(state)) this.finish('', this.elapsed);
      return;
    }
    void this.prepare();
  }

  cubeTurn({ turn, state, localTime, cubeTime }: CubeMove): void {
    this.state = state;
    switch (this.phase) {
      case 'scrambling':
        this.guide.follow(parseTurn(turn));
        if (state === this.target) this.becomeReady();
        else if (this.guide.wrong >= REROUTE_AFTER) void this.prepare();
        break;
      case 'ready':
        this.start();
        this.turns.push({ turn, localTime, cubeTime, arrived: this.now() });
        this.keep();
        break;
      case 'solving':
        this.turns.push({ turn, localTime, cubeTime, arrived: this.now() });
        if (isSolved(state)) this.finish('');
        // A turn that was straight away undone was a slip, not the start of a solve.
        else if (state === this.target && this.turns.length === 2) {
          this.phase = 'ready';
          this.turns = [];
          this.options.keep?.(null);
        } else if (this.now() - this.keptAt >= KEEP_EVERY_MS) this.keep();
        break;
    }
    this.options.changed();
  }

  cubeTilt(q: Quat): void {
    if (this.phase === 'ready' || this.phase === 'solving') this.tilt.add(this.now(), q);
    if (this.phase !== 'ready') return;
    this.tilt.forgetBefore(this.now() - TILT_BEFORE_START_MS);
    if (this.tooLate) this.waitForPickUp();
    this.resting ??= plain(q);
    if (this.pickedUpAt === null && angleBetween(this.resting, q) > PICKED_UP) this.pickedUpAt = this.now();
  }

  /** The cube was put straight on screen, by this much. It didn't move itself, so that's no rotation and nobody picked it up. */
  cubeCentred(by: Quat): void {
    this.tilt.correct(by);
    this.resting &&= turnedBy(by, this.resting);
  }

  cubeGone(): void {
    if (this.phase === 'solving') this.finish('DNF', this.elapsed);
    this.cube = null;
    this.asked++;
    this.phase = 'no-cube';
    this.options.changed();
  }

  /** Give up on this solve. It is kept as a DNF. */
  stop(): void {
    if (this.phase === 'solving') this.finish('DNF', this.elapsed);
  }

  /** It wasn't a solve after all, for example a knock that started the timer. Goes back to the same scramble and keeps nothing. */
  discard(): void {
    if (this.phase !== 'solving') return;
    this.options.keep?.(null);
    void this.prepare();
  }

  /** Goes on with this scramble. Without one, a new one is made. */
  use(scramble = ''): void {
    if (this.phase === 'solving') return;
    this.scramble = scramble;
    if (scramble) this.target = applyTurns(SOLVED, scramble);
    void this.prepare();
  }

  /** Works out which turns to show from wherever the cube is now. */
  private async prepare(): Promise<void> {
    if (this.cube === null) return;
    const ask = ++this.asked;
    this.phase = 'preparing';
    this.problem = '';
    this.options.changed();
    try {
      if (!this.scramble) {
        const scramble = await this.options.scrambler.scramble();
        if (ask !== this.asked) return;
        this.scramble = scramble;
        this.target = applyTurns(SOLVED, scramble);
      }
      let from: string;
      let turns: string;
      do {
        from = this.state;
        turns = isSolved(from) ? this.scramble : await this.options.scrambler.path(from, this.target);
        if (ask !== this.asked) return;
        // Turned in the meantime: these turns no longer start from here.
      } while (from !== this.state);
      this.guide = new ScrambleGuide(turns);
      this.phase = 'scrambling';
      if (this.guide.done) this.becomeReady();
    } catch (error) {
      if (ask !== this.asked) return;
      console.error(error);
      this.problem = 'Couldn’t make a scramble. Close and reopen the app.';
    }
    this.options.changed();
  }

  private becomeReady(): void {
    this.phase = 'ready';
    this.readyAt = this.now();
    this.turns = [];
    this.tilt = new TiltLog();
    this.waitForPickUp();
  }

  private waitForPickUp(): void { this.resting = this.pickedUpAt = null; }

  private start(): void {
    this.phase = 'solving';
    this.id = crypto.randomUUID();
    this.startedAt = this.now();
    this.startedOn = this.today();
    this.late = this.options.inspection() && this.inspected > INSPECTION_MS;
  }

  private keep(): void {
    this.keptAt = this.now();
    this.options.keep?.(this.entry('DNF', this.elapsed));
  }

  /** `time` if it isn't when the last turn was made. */
  private entry(penalty: Penalty, time?: number): SolveEntry {
    const { id } = this;
    const times = turnTimes(this.turns);
    const turns = this.turns.map(({ turn }) => turn).join(' ');
    const solve: Solve = {
      id,
      at: this.startedOn.toISOString(),
      time: Math.round(time ?? times[times.length - 1]),
      penalty,
      scramble: this.scramble,
      turns: countTurns(turns),
      thinking: Math.max(0, Math.round(this.startedAt - this.readyAt)),
      complete: applyTurns(this.target, turns) === this.state,
      updatedAt: this.today().getTime(),
      deletedAt: null,
    };
    return { solve, recording: { id, start: this.target, turns, times, tilt: this.tilt.pack(this.startedAt), cube: this.cube ?? '' } };
  }

  private finish(penalty: Penalty, time?: number): void {
    const { solve, recording } = this.entry(penalty || (this.late ? '+2' : ''), time);
    this.options.save(solve, recording!);
    this.scramble = '';
    void this.prepare();
  }
}
