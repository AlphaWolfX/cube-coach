import { type Signal, batch, computed, signal } from '@preact/signals';
import type { CubeMove } from '../bluetooth/session';
import type { Cues } from '../cues';
import { type Face, SOLVED, type Turn, formatTurn, parseTurn } from '../cube/state';
import { LiveSteps, type Takeaway } from '../review';
import type { Scrambler } from '../scramble/scrambler';
import { type Phase, SolveFlow } from '../solve/flow';
import type { Side } from '../solve/own';
import type { Recording, Solve } from '../solve/solve';
import { result } from '../solve/stats';
import type { Quat } from '../solve/tilt';
import type { SolveSteps, StepTime, StripTurn } from '../ui';
import { backAsOne, quartersIn } from './walk';
import type { Library } from './library';
import type { CubeListener } from './link';
import type { Progress } from './progress';
import type { Reviews } from './reviews';
import type { Settings } from './settings';
import type { Stuck } from './stuck';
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
  /** Helps in the last layer. */
  stuck?: Stuck;
  /** They turned this side when the scramble asked for it, which says something about how they hold the cube. */
  asAsked?: (face: Face) => void;
  /** How the cube is held. */
  side?: () => Side | null;
  /** The coach is there. */
  isCoached?: Signal<boolean>;
  now?: () => number;
}

/** A new record means little before there are this many solves to beat. */
const RECORD_FROM = 5;

/** This turn with its `whole`, if it was a double one in `before` and half of it has been done since. */
export function halfOf(turn: StripTurn, before: readonly StripTurn[]): StripTurn {
  const was = before.find(({ id }) => id === turn.id);
  const whole = was?.whole ?? was?.text ?? '';
  return whole.endsWith('2') && whole !== turn.text && whole[0] === turn.text[0] ? { ...turn, whole } : turn;
}

/** The turns that are left, for the strip. Those that undo a mistake are marked wrong. `before` is what it was until now. */
export const stripOf = ({ todo, wrong, steps }: SolveFlow['guide'], before: readonly StripTurn[] = []): StripTurn[] =>
  todo.map((turn, i) => {
    const text = formatTurn(turn);
    // A wrong turn of the middle layer is taken back as one, with one arrow.
    const back = i ? 0 : quartersIn(todo.filter(({ step }) => step === null));
    if (turn.step === null) return backAsOne(halfOf({ id: `undo ${wrong - i}`, text, wrong: true }, before), todo, back);
    const whole = formatTurn(steps[turn.step]);
    // Only a double turn can be half done. Any other that's changed was made up for on the way back from a mistake.
    return { id: turn.step, text, ...(whole !== text && whole.endsWith('2') && { whole }), wrong: false };
  });

/** Always the same one, so that nothing is drawn again for it. */
const NO_TURNS: readonly StripTurn[] = [];

/** Runs solves and exposes what's happening. The rules are in SolveFlow; this only makes it visible. */
export class Solving implements CubeListener {
  readonly phase = signal<Phase>('no-cube');
  readonly screen = computed<SolveScreen>(() =>
    (this.finished.value && !['own', 'ready', 'solving'].includes(this.phase.value) ? 'finished' : this.phase.value));
  /** They don't follow the scramble: they scramble the cube themselves, or solve it as it was. */
  readonly own = signal<'' | 'scramble' | 'solve'>('');
  /** With the coach nothing is timed, counted or kept. */
  readonly isCoached: Signal<boolean>;
  /** Counts the cubes that were solved with it. */
  readonly coached = signal(0);
  /** Set if there's no scramble to show. */
  readonly problem = signal('');
  /** What's left of the scramble in cube names, the next turn first. Turns that undo a mistake are marked wrong. */
  readonly turns = signal<readonly StripTurn[]>(NO_TURNS);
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
  /** Milliseconds over what was usual before it, or over the last try at the same scramble. Null for a DNF, and until there's something to compare with. */
  readonly difference = computed<{ ms: number; than: 'usual' | 'last try' } | null>(() => {
    const [solve, before] = [this.finished.value, this.ended.value?.before];
    return solve && before && solve.penalty !== 'DNF' ? { ms: result(solve) - before.time, than: before.than } : null;
  });

  private readonly finishedId = signal<string | null>(null);
  /** About the solve that just ended, and the time to compare it with. */
  private readonly ended = signal<{ steps: SolveSteps; takeaway: Takeaway | null; before: { time: number; than: 'usual' | 'last try' } | null } | null>(null);
  /** The solve whose scramble is being done once more, and how long its steps took once that's known. */
  private readonly lastTry = signal<{ solve: Solve; steps: readonly StepTime[] } | null>(null);
  /** How long each step took in the last try, or usually takes. */
  private readonly pace = computed(() => {
    const [usual, steps] = [this.options.progress.pace.value, this.lastTry.value?.steps];
    // What went wrong last time isn't something to keep pace with.
    const last = steps?.filter(({ kind }) => kind !== 'mistake');
    return usual.map((time, i) => last?.[i]?.time ?? time);
  });
  /** The steps of the solve that's running, or null before one. */
  private readonly live = signal<SolveSteps | null>(null);
  private readonly running = computed(() => this.live.value ?? stepsBefore(this.pace.value));
  private readonly flow: SolveFlow;
  private following: LiveSteps | null = null;
  /** The cube that `stuck` was told is ready to be solved. */
  private readyFor = '';

  constructor(private readonly options: SolvingOptions) {
    this.isCoached = options.isCoached ?? signal(false);
    this.flow = new SolveFlow({
      scrambler: options.scrambler,
      now: options.now,
      inspection: () => options.settings.inspection.peek(),
      changed: () => this.sync(),
      began: () => this.beganBefore(),
      side: options.side,
      save: (solve, recording) => this.save(solve, recording),
      keep: (entry) => { if (!entry || !this.isCoached.peek()) options.library.keepUnfinished(entry); },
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

  /**
   * With the coach from here on, or without it. In the middle of a solve it joins in, and that solve doesn't count any
   * more. One that was begun with it can't become a time, so it's over when the coach leaves.
   */
  coach(isCoached: boolean): void {
    if (isCoached === this.isCoached.peek()) return;
    const isSolving = this.phase.peek() === 'solving';
    if (isSolving && !isCoached) this.stop();
    batch(() => {
      if (!isSolving) this.next();
      this.lastTry.value = null;
      this.isCoached.value = isCoached;
    });
    // What was put aside of it, in case the app closes, isn't a solve to bring back.
    if (isSolving && isCoached) this.options.library.keepUnfinished(null);
  }

  /** Another scramble instead of this one. */
  skip(): void {
    this.next();
    this.lastTry.value = null;
    this.flow.use();
  }
  /** The same scramble once more, to do better. */
  again(solve: Solve): void {
    if (!solve.scramble) return;
    this.next();
    this.lastTry.value = { solve, steps: [] };
    this.flow.use(solve.scramble);
    void this.options.reviews.of(solve).then((review) => {
      if (review && this.lastTry.peek()?.solve === solve) this.lastTry.value = { solve, steps: stepsOf(review, []).steps };
    });
  }
  /** What they're turning isn't meant to follow the scramble. */
  goOwnWay(): void { this.flow.goOwnWay(); }
  /** The scramble on screen after all. */
  follow(): void { this.flow.follow(); }
  /** Done looking at the solve that just ended. */
  next(): void { this.finishedId.value = null; }
  /** Give up. The solve is kept as a DNF, unless even its cross wasn't done: then it was only a knock or a false start, and there's nothing to return. */
  stop(): Solve | null {
    if (this.phase.peek() !== 'solving') return null;
    this.options.cues?.talk('');
    if (this.running.peek().steps[0].time !== null && !this.isCoached.peek()) {
      this.flow.stop();
      return this.finished.peek();
    }
    this.flow.discard();
    this.forgetSteps();
    return null;
  }

  cubeState(state: string, cube: string): void {
    this.flow.cubeState(state, cube);
    if (this.following) this.options.stuck?.startFrom(state);
  }

  cubeTurn(move: CubeMove): void {
    const turn = parseTurn(move.turn);
    const { guide } = this.flow;
    const expected = this.flow.phase === 'scrambling' && guide.expects(turn);
    // Fiddling with a solved cube shouldn't take the result away. The scramble is worked out again from there.
    const isIdle = this.screen.peek() === 'finished' && !expected;
    if (expected) this.finishedId.value = null;
    if (expected && !guide.wrong) this.options.asAsked?.(turn.face);
    // Before the turn that ends it, so that the steps are all there.
    if (this.following) this.step(turn, move.state, this.flow.elapsed);
    // Nobody asks how to scramble.
    if (this.options.stuck?.asked.peek()) this.flow.settle();
    this.flow.cubeTurn(move, isIdle);
    if (this.flow.phase === 'solving' && !this.following) this.step(turn, move.state, this.flow.elapsed);
  }

  cubeTilt(q: Quat): void { this.flow.cubeTilt(q); }
  cubeCentred(by: Quat): void { this.flow.cubeCentred(by); }
  cubeGone(): void { this.flow.cubeGone(); }
  /** A solve goes on through a short break in the connection. */
  waits(): boolean { return this.phase.peek() === 'solving'; }

  /** Its turns so far are only now known to be a solve. */
  private beganBefore(): void {
    this.forgetSteps();
    this.options.stuck?.ready(this.flow.target);
    for (const { turn, state, time } of this.flow.solved) this.step(turn, state, time);
  }

  private step(turn: Turn, state: string, time: number): void {
    const first = !this.following;
    if (first) this.options.cues?.finish();
    this.following ??= new LiveSteps(this.flow.target);
    const steps = timesOf(this.following.turn(turn, time, state), this.pace.peek());
    const before = this.running.peek().steps;
    if (first || steps.length !== before.length || steps.some(({ kind, time }, i) => kind !== before[i].kind || time !== before[i].time)) {
      this.live.value = { status: 'solving', steps, elapsed: this.elapsed };
    }
    this.options.stuck?.turn(turn, state);
  }

  private forgetSteps(): void {
    this.live.value = null;
    this.following = null;
    this.options.stuck?.over();
  }

  private save(solved: Solve, recording: Recording): void {
    const { library, progress, reviews, cues, stuck } = this.options;
    if (this.isCoached.peek()) {
      this.forgetSteps();
      if (solved.penalty === 'DNF') return;
      this.coached.value++;
      return cues?.feel('solved');
    }
    const helped = stuck?.helpedWith ?? [];
    const solve: Solve = helped.length ? { ...solved, helped } : solved;
    const pace = this.pace.peek();
    const lastTry = this.lastTry.peek()?.solve;
    const usual = progress.usualTime;
    const before = lastTry ? lastTry.penalty !== 'DNF' && { time: result(lastTry), than: 'last try' as const } : usual && { time: usual, than: 'usual' as const };
    const best = progress.averages.solves.length >= RECORD_FROM ? progress.averages.best(1)?.value ?? 0 : 0;
    // Knowing the scramble is no record, and nor is being told what to turn.
    const isBest = !lastTry && !helped.length && result(solve) < best;
    batch(() => {
      // The steps as they were seen, until the review has looked closer.
      const { steps } = this.running.peek();
      const status = steps.every(({ time }) => time !== null) ? 'done' : 'stopped';
      this.ended.value = { steps: { status, steps, elapsed: () => solve.time }, takeaway: null, before: before || null };
      this.forgetSteps();
      this.lastTry.value = null;
      this.finishedId.value = solve.id;
      void library.add(solve, recording).catch(console.error);
    });
    if (solve.penalty !== 'DNF') cues?.feel(isBest ? 'best' : 'solved');
    void reviews.justNow(solve).then((review) => {
      // With turns missing it can't be taken apart again, and the steps as they were seen are the better ones.
      if (!review?.steps.length || this.finished.peek()?.id !== solve.id) return;
      this.ended.value = { ...this.ended.peek()!, steps: stepsOf(review, pace), takeaway: review.takeaway };
    }, console.error);
  }

  private sync(): void {
    const { flow, readyFor, options: { stuck } } = this;
    batch(() => {
      this.own.value = !flow.isOwn ? '' : flow.phase === 'own' && !flow.isScrambling ? 'solve' : flow.phase === 'own' ? 'scramble' : 'solve';
      if (flow.isOwn && flow.phase !== 'own') this.lastTry.value = null;
      // Taking back the first turn means the solve hasn't started after all.
      if (flow.phase !== 'solving' && (this.following || (readyFor && flow.phase !== 'ready'))) this.forgetSteps();
      this.readyFor = flow.phase === 'ready' ? flow.target : '';
      if (this.readyFor && this.readyFor !== readyFor) stuck?.ready(flow.target);
      this.phase.value = flow.phase;
      this.problem.value = flow.problem;
      const { steps, todo } = flow.guide;
      const next = todo.find(({ step }) => step !== null)?.step ?? steps.length;
      this.scramble.value = { turns: steps.map(formatTurn), done: next };
      this.turns.value = flow.phase !== 'scrambling' ? NO_TURNS : stripOf(flow.guide, this.turns.peek());
    });
  }
}
