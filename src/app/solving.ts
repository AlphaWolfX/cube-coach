import { batch, computed, signal } from '@preact/signals';
import type { CubeMove } from '../bluetooth/session';
import { type Cues, newBest } from '../cues';
import { type Face, SOLVED, formatTurn, parseTurn } from '../cube/state';
import { LiveSteps, type Takeaway } from '../review';
import type { Scrambler } from '../scramble/scrambler';
import { type Phase, SolveFlow } from '../solve/flow';
import type { Recording, Solve } from '../solve/solve';
import { result } from '../solve/stats';
import type { Quat } from '../solve/tilt';
import type { SolveSteps, StripTurn } from '../ui';
import type { Library } from './library';
import type { CubeListener } from './link';
import type { Progress } from './progress';
import type { Reviews } from './reviews';
import type { Settings } from './settings';
import { stepsBefore, stepsOf, timesOf } from './steps';

/** What the solve page shows. `finished` lasts until the first turn of the next scramble. */
export type SolveScreen = Phase | 'finished';

export interface SolvingOptions {
  scrambler: Scrambler;
  library: Library;
  settings: Settings;
  progress: Progress;
  reviews: Reviews;
  cues?: Cues;
  /** They turned this side when the scramble asked for it, which says something about how they hold the cube. */
  asAsked?: (face: Face) => void;
  now?: () => number;
}

/** A new record means little before there are this many solves to beat. */
const RECORD_FROM = 5;

/** The turns that are left, for the strip. Those that undo a mistake are marked wrong. */
export const stripOf = ({ todo, wrong }: SolveFlow['guide']): StripTurn[] =>
  todo.map((turn, i) => ({ id: turn.step ?? `undo ${wrong - i}`, text: formatTurn(turn), wrong: turn.step === null }));

/** Runs solves and exposes what's happening. The rules are in SolveFlow; this only makes it visible. */
export class Solving implements CubeListener {
  readonly phase = signal<Phase>('no-cube');
  readonly screen = computed<SolveScreen>(() =>
    (this.finished.value && this.phase.value !== 'solving' && this.phase.value !== 'ready' ? 'finished' : this.phase.value));
  /** Set if there's no scramble to show. */
  readonly problem = signal('');
  /** What's left of the scramble in cube names, the next turn first. Turns that undo a mistake are marked wrong. */
  readonly turns = signal<readonly StripTurn[]>([]);
  /** The whole scramble as it's being followed, in cube names, and how many of its turns are done. */
  readonly scramble = signal<{ turns: readonly string[]; done: number }>({ turns: [], done: 0 });
  /** The steps of the solve that's running or just finished, and before that how long each usually takes. */
  readonly steps = computed<SolveSteps>(() => (this.screen.value === 'finished' && this.ended.value ? this.ended.value.steps : this.running.value));
  /** The solve that just ended. It stays until the next scramble is begun, or until it's deleted. */
  readonly finished = computed<Solve | null>(() => {
    const solve = this.finishedId.value === null ? undefined : this.options.library.find(this.finishedId.value);
    return solve && solve.deletedAt === null ? solve : null;
  });
  /** The one thing to say about it, if anything. It comes a moment after the solve has ended. */
  readonly takeaway = computed<Takeaway | null>(() => (this.finished.value && this.ended.value?.takeaway) ?? null);
  /** Milliseconds over what was usual before it. Null for a DNF, and until it's known what's usual. */
  readonly difference = computed<number | null>(() => {
    const [solve, usual] = [this.finished.value, this.ended.value?.usual];
    return solve && usual && solve.penalty !== 'DNF' ? result(solve) - usual : null;
  });
  /** Opens the review of the solve that just ended, for someone who asks for it with the cube. Set by the page that can. */
  review: ((solve: Solve) => void) | null = null;

  private readonly finishedId = signal<string | null>(null);
  /** About the solve that just ended. `usual` is null until it's known. */
  private readonly ended = signal<{ steps: SolveSteps; takeaway: Takeaway | null; usual: number | null } | null>(null);
  /** The steps of the solve that's running, or null before one. */
  private readonly live = signal<SolveSteps | null>(null);
  private readonly running = computed(() => this.live.value ?? stepsBefore(this.options.progress.pace.value));
  private readonly flow: SolveFlow;
  private following: LiveSteps | null = null;
  private cube = '';

  constructor(private readonly options: SolvingOptions) {
    this.flow = new SolveFlow({
      scrambler: options.scrambler,
      now: options.now,
      inspection: () => options.settings.inspection.peek(),
      changed: () => this.sync(),
      save: (solve, recording) => this.save(solve, recording),
      keep: (entry) => options.library.keepUnfinished(entry),
    });
  }

  /** Milliseconds since the first turn. Read it on every frame; it isn't a signal. */
  readonly elapsed = (): number => this.flow.elapsed;
  /** Milliseconds of the countdown left, below zero when over; null if there's none. Read it on every frame. */
  readonly inspectionLeft = (): number | null => {
    const left = this.flow.inspectionLeft;
    this.options.cues?.inspection(left);
    return left;
  };

  /** Another scramble instead of this one. */
  skip(): void { this.next(); this.flow.skipScramble(); }
  /** The scramble of the last solve once more. */
  again(): void { this.next(); this.flow.sameScramble(); }
  /** Done looking at the solve that just ended. */
  next(): void { this.finishedId.value = null; }
  /** Give up. The solve is kept as a DNF, unless even its cross wasn't done: then it was only a knock or a false start. */
  stop(): void {
    if (this.running.peek().steps[0].time !== null) return this.flow.stop();
    this.flow.discard();
    this.forgetSteps();
  }

  cubeState(state: string, cube: string): void {
    this.cube = cube;
    this.flow.cubeState(state, cube);
  }

  cubeTurn(move: CubeMove): void {
    const turn = parseTurn(move.turn);
    const { guide } = this.flow;
    const expected = this.flow.phase === 'scrambling' && guide.expects(turn);
    if (this.screen.peek() === 'finished') {
      // Fiddling with a solved cube shouldn't take the result away. The scramble is worked out again from there.
      if (!expected) return this.flow.cubeState(move.state, this.cube);
      this.finishedId.value = null;
    }
    if (expected && !guide.wrong) this.options.asAsked?.(turn.face);
    // Before the turn that ends it, so that the steps are all there.
    if (this.following) this.follow(move);
    this.flow.cubeTurn(move);
    // Taking back the first turn means the solve hasn't started after all.
    if (this.flow.phase !== 'solving') this.forgetSteps();
    else if (!this.following) this.follow(move);
  }

  cubeTilt(q: Quat): void { this.flow.cubeTilt(q); }
  cubeGone(): void { this.flow.cubeGone(); this.options.cues?.closeControl(); }
  /** A solve goes on through a short break in the connection. */
  waits(): boolean { return this.phase.peek() === 'solving'; }

  private follow({ turn, state }: CubeMove): void {
    const first = !this.following;
    if (first) this.options.cues?.cue('start');
    this.following ??= new LiveSteps(this.flow.target);
    const steps = this.following.turn(parseTurn(turn), this.flow.elapsed, state);
    const before = this.running.peek().steps;
    if (first || before.some(({ time }, i) => time !== (steps[i]?.time ?? null))) {
      this.live.value = { status: 'solving', steps: timesOf(steps, this.options.progress.pace.peek()), elapsed: this.elapsed };
    }
  }

  private forgetSteps(): void {
    this.live.value = null;
    this.following = null;
  }

  private save(solve: Solve, recording: Recording): void {
    const { library, progress, reviews, cues } = this.options;
    const pace = progress.pace.peek();
    const best = progress.averages.solves.length >= RECORD_FROM ? progress.averages.best(1)?.value ?? 0 : 0;
    const isBest = result(solve) < best;
    batch(() => {
      // The steps as they were seen, until the review has looked closer.
      const { steps } = this.running.peek();
      const status = steps.every(({ time }) => time !== null) ? 'done' : 'stopped';
      this.ended.value = { steps: { status, steps, elapsed: () => solve.time }, takeaway: null, usual: progress.usualTime };
      this.forgetSteps();
      this.finishedId.value = solve.id;
      void library.add(solve, recording).catch(console.error);
    });
    if (solve.penalty !== 'DNF') {
      cues?.cue(isBest ? 'best' : 'solved', isBest ? newBest(result(solve)) : undefined);
      cues?.openControl(SOLVED, { next: () => this.next(), again: () => this.again(), more: () => this.review?.(solve) });
    }
    void reviews.justNow(solve).then((review) => {
      if (!review || this.finished.peek()?.id !== solve.id) return;
      this.ended.value = { ...this.ended.peek()!, steps: stepsOf(review, pace), takeaway: review.takeaway };
      if (review.takeaway && !isBest) cues?.cue('explain', review.takeaway.text);
    }, console.error);
  }

  private sync(): void {
    const { flow } = this;
    batch(() => {
      this.phase.value = flow.phase;
      this.problem.value = flow.problem;
      const { steps, todo } = flow.guide;
      const next = todo.find(({ step }) => step !== null)?.step ?? steps.length;
      this.scramble.value = { turns: steps.map(formatTurn), done: next };
      this.turns.value = flow.phase !== 'scrambling' ? [] : stripOf(flow.guide);
    });
    if (flow.phase === 'scrambling' || flow.phase === 'ready') this.options.cues?.follow(flow.guide);
  }
}
