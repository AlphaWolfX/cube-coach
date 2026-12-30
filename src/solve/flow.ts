import type { CubeMove } from '../bluetooth/session';
import { SOLVED, applyTurns, isSolved, parseTurn } from '../cube/state';
import { ScrambleGuide } from '../scramble/guide';
import type { Scrambler } from '../scramble/scrambler';
import { type TimedTurn, turnTimes } from './clock';
import { type Penalty, type Recording, type Solve, countTurns } from './solve';
import { type Quat, TiltLog } from './tilt';

/**
 * no-cube: waiting for a connection. preparing: working out turns to show.
 * scrambling: following the scramble. ready: the next turn starts the timer. solving: it's running.
 */
export type Phase = 'no-cube' | 'preparing' | 'scrambling' | 'ready' | 'solving';

export const INSPECTION_MS = 15_000;
const INSPECTION_DNF_MS = 17_000;
/** After this many wrong turns, new turns from here are quicker than undoing them all. */
const REROUTE_AFTER = 6;
const TILT_BEFORE_START_MS = 60_000;

export interface FlowOptions {
  scrambler: Scrambler;
  /** Must store the solve before anything else happens to it. */
  save: (solve: Solve, recording: Recording) => void;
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
  private startedAt = 0;
  private startedOn = new Date(0);
  private turns: (TimedTurn & { turn: string })[] = [];
  private tilt = new TiltLog();

  private readonly now: () => number;
  private readonly today: () => Date;

  constructor(private readonly options: FlowOptions) {
    this.now = options.now ?? (() => performance.now());
    this.today = options.today ?? (() => new Date());
  }

  get elapsed(): number { return this.phase === 'solving' ? this.now() - this.startedAt : 0; }

  /** Milliseconds of inspection left, below zero when over; null if there's no countdown. */
  get inspectionLeft(): number | null {
    return this.phase === 'ready' && this.options.inspection() ? INSPECTION_MS - (this.now() - this.readyAt) : null;
  }

  /** The cube connected, or its state had to be corrected. */
  cubeState(state: string, cube: string): void {
    this.cube = cube;
    this.state = state;
    if (this.phase === 'solving') {
      if (isSolved(state)) this.finish('');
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
        break;
      case 'solving':
        this.turns.push({ turn, localTime, cubeTime, arrived: this.now() });
        if (isSolved(state)) this.finish('');
        // A turn that was straight away undone was a slip, not the start of a solve.
        else if (state === this.target && this.turns.length === 2) {
          this.phase = 'ready';
          this.turns = [];
        }
        break;
    }
    this.options.changed();
  }

  cubeTilt(q: Quat): void {
    if (this.phase === 'ready' || this.phase === 'solving') this.tilt.add(this.now(), q);
    if (this.phase === 'ready') this.tilt.forgetBefore(this.now() - TILT_BEFORE_START_MS);
  }

  cubeGone(): void {
    if (this.phase === 'solving') this.finish('DNF');
    this.cube = null;
    this.asked++;
    this.phase = 'no-cube';
    this.options.changed();
  }

  /** Give up on this solve. It is kept as a DNF. */
  stop(): void {
    if (this.phase === 'solving') this.finish('DNF');
  }

  skipScramble(): void {
    if (this.phase === 'solving') return;
    this.scramble = '';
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
  }

  private start(): void {
    this.phase = 'solving';
    this.startedAt = this.now();
    this.startedOn = this.today();
  }

  private finish(penalty: Penalty): void {
    const times = turnTimes(this.turns);
    const turns = this.turns.map(({ turn }) => turn).join(' ');
    const thinking = Math.max(0, Math.round(this.startedAt - this.readyAt));
    if (!penalty && this.options.inspection()) {
      if (thinking > INSPECTION_DNF_MS) penalty = 'DNF';
      else if (thinking > INSPECTION_MS) penalty = '+2';
    }
    const solved = isSolved(this.state);
    const id = crypto.randomUUID();
    const solve: Solve = {
      id,
      at: this.startedOn.toISOString(),
      time: solved ? times[times.length - 1] : Math.round(this.now() - this.startedAt),
      penalty,
      scramble: this.scramble,
      turns: countTurns(turns),
      thinking,
      complete: applyTurns(this.target, turns) === this.state,
      updatedAt: this.today().getTime(),
      deletedAt: null,
    };
    const recording: Recording = {
      id, start: this.target, turns, times, tilt: this.tilt.pack(this.startedAt), cube: this.cube ?? '',
    };
    this.options.save(solve, recording);
    this.scramble = '';
    void this.prepare();
  }
}
