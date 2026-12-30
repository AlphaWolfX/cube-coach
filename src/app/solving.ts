import { batch, computed, signal } from '@preact/signals';
import type { CubeMove } from '../bluetooth/session';
import { formatTurn } from '../cube/state';
import type { Scrambler } from '../scramble/scrambler';
import { type Phase, SolveFlow } from '../solve/flow';
import type { Recording, Solve } from '../solve/solve';
import type { Quat } from '../solve/tilt';
import type { SolveSteps, StepKind, StepTime, StripTurn } from '../ui';
import type { Library } from './library';
import type { CubeListener } from './link';
import type { Settings } from './settings';
import { type StartTracker, type StepTracker, startTracker } from './tracker';

export const STEP_ORDER: readonly StepKind[] = ['cross', 'pair', 'pair', 'pair', 'pair', 'oll', 'pll'];
/** Until there are real solves to go by: a 50-second solve. */
export const FIRST_PACE: readonly number[] = [7_000, 7_500, 7_000, 6_500, 6_000, 7_500, 8_500];
/** Solves that decide what's usual, and how few of them say nothing yet. */
const PACE_FROM = 12;
const PACE_NEEDS = 5;

/** What the solve page shows. `finished` lasts until the first turn after a solve. */
export type SolveScreen = Phase | 'finished';

export interface SolvingOptions {
  scrambler: Scrambler;
  library: Library;
  settings: Settings;
  /** The live step tracker from src/review. */
  tracker?: StartTracker;
  now?: () => number;
}

/** The steps of a recorded solve, for the ring, the bar and the times. Null if some of its turns are missing. */
export function stepsOf(solve: Pick<Solve, 'time' | 'complete'>, recording: Recording, usual: readonly number[], start: StartTracker = startTracker): SolveSteps | null {
  if (!solve.complete) return null;
  const tracker = start(recording.start);
  let ends: readonly number[] = [];
  recording.turns.split(' ').filter(Boolean).forEach((turn, i) => { ends = tracker.turn(turn, recording.times[i]); });
  const done = ends.length === STEP_ORDER.length;
  return { status: done ? 'done' : 'stopped', steps: timesOf(ends, usual), elapsed: () => solve.time };
}

/** `ends` is when each finished step was finished, as a StepTracker gives it. */
export const timesOf = (ends: readonly number[], usual: readonly number[]): StepTime[] => STEP_ORDER.map((kind, i) =>
  ({ kind, usual: usual[i], time: i < ends.length ? ends[i] - (i ? ends[i - 1] : 0) : null }));

/** Before a solve: how long each step usually takes. */
const usualSteps = (usual: readonly number[]): SolveSteps => ({ status: 'ready', steps: timesOf([], usual), elapsed: () => 0 });

/** Runs solves and exposes what's happening. The rules are in SolveFlow; this only makes it visible. */
export class Solving implements CubeListener {
  readonly phase = signal<Phase>('no-cube');
  readonly screen = computed<SolveScreen>(() =>
    (this.finished.value && this.phase.value !== 'solving' && this.phase.value !== 'ready' ? 'finished' : this.phase.value));
  /** Set if there's no scramble to show. */
  readonly problem = signal('');
  /** What's left of the scramble, the next turn first. Turns that undo a mistake are marked wrong. */
  readonly turns = signal<readonly StripTurn[]>([]);
  readonly scramble = signal('');
  /** The steps of the solve that's running or just finished, and before that how long each usually takes. */
  readonly steps = computed<SolveSteps>(() => (this.screen.value === 'finished' && this.ended.value) || this.running.value);
  /** The solve that just ended. It stays until the next turn, or until it's deleted. */
  readonly finished = computed<Solve | null>(() => {
    const solve = this.finishedId.value === null ? undefined : this.options.library.find(this.finishedId.value);
    return solve && solve.deletedAt === null ? solve : null;
  });
  /** How long each of the seven steps usually takes. Set it from src/progress; until then the last 12 solves decide. */
  readonly usual = signal<readonly number[]>(FIRST_PACE);

  private readonly finishedId = signal<string | null>(null);
  /** The steps of the solve that just ended; null if it couldn't be split. */
  private readonly ended = signal<SolveSteps | null>(null);
  private readonly running = signal(usualSteps(FIRST_PACE));
  private readonly flow: SolveFlow;
  private readonly start: StartTracker;
  private tracker: StepTracker | null = null;
  private cube = '';

  constructor(private readonly options: SolvingOptions) {
    this.start = options.tracker ?? startTracker;
    this.flow = new SolveFlow({
      scrambler: options.scrambler,
      now: options.now,
      inspection: () => options.settings.inspection.peek(),
      changed: () => this.sync(),
      save: (solve, recording) => this.save(solve, recording),
    });
  }

  /** Milliseconds since the first turn. Read it on every frame; it isn't a signal. */
  readonly elapsed = (): number => this.flow.elapsed;
  /** Milliseconds of the countdown left, below zero when over; null if there's none. Read it on every frame. */
  readonly inspectionLeft = (): number | null => this.flow.inspectionLeft;

  /** Another scramble instead of this one. */
  skip(): void { this.finishedId.value = null; this.flow.skipScramble(); }
  /** Give up. The solve is kept as a DNF. */
  stop(): void { this.flow.stop(); }

  cubeState(state: string, cube: string): void {
    this.cube = cube;
    this.flow.cubeState(state, cube);
  }

  cubeTurn(move: CubeMove): void {
    if (this.screen.peek() === 'finished') {
      // They're ready for the next one. Whatever they turned isn't a mistake: the scramble starts from here.
      this.finishedId.value = null;
      this.flow.cubeState(move.state, this.cube);
      return;
    }
    this.flow.cubeTurn(move);
    this.follow(move);
  }

  cubeTilt(q: Quat): void { this.flow.cubeTilt(q); }
  cubeGone(): void { this.flow.cubeGone(); }

  /** Works out what's usual from the latest solves. */
  async learnPace(): Promise<void> {
    const { library } = this.options;
    const recent = library.current.peek().filter(({ complete, penalty }) => complete && penalty !== 'DNF').slice(0, PACE_FROM);
    if (!recent.length) return;
    if (recent.length < PACE_NEEDS) {
      const scale = recent.reduce((sum, { time }) => sum + time, 0) / recent.length / FIRST_PACE.reduce((a, b) => a + b);
      this.usual.value = FIRST_PACE.map((time) => time * scale);
    } else {
      const recordings = await Promise.all(recent.map(({ id }) => library.recording(id)));
      const splits = recent.flatMap((solve, i) => {
        const steps = recordings[i] && stepsOf(solve, recordings[i], FIRST_PACE, this.start);
        return steps?.status === 'done' ? [steps] : [];
      });
      if (splits.length < PACE_NEEDS) return;
      this.usual.value = STEP_ORDER.map((_, step) => {
        const times = splits.map(({ steps }) => steps[step].time!).sort((a, b) => a - b);
        return (times[(times.length - 1) >> 1] + times[times.length >> 1]) / 2;
      });
    }
    if (this.running.peek().status === 'ready') this.running.value = usualSteps(this.usual.peek());
  }

  private follow({ turn }: CubeMove): void {
    if (this.flow.phase !== 'solving') {
      // Taking back the first turn means the solve hasn't started after all.
      if (this.tracker) this.running.value = usualSteps(this.usual.peek());
      this.tracker = null;
      return;
    }
    const first = !this.tracker;
    this.tracker ??= this.start(this.flow.target);
    const before = this.running.peek().steps.filter(({ time }) => time !== null).length;
    const ends = this.tracker.turn(turn, this.flow.elapsed);
    if (first || ends.length !== before) {
      this.running.value = { status: 'solving', steps: timesOf(ends, this.usual.peek()), elapsed: this.elapsed };
    }
  }

  private save(solve: Solve, recording: Recording): void {
    this.tracker = null;
    batch(() => {
      this.ended.value = stepsOf(solve, recording, this.usual.peek(), this.start);
      this.running.value = usualSteps(this.usual.peek());
      this.finishedId.value = solve.id;
      void this.options.library.add(solve, recording).then(() => this.learnPace()).catch(console.error);
    });
  }

  private sync(): void {
    const { flow } = this;
    batch(() => {
      this.phase.value = flow.phase;
      this.problem.value = flow.problem;
      this.scramble.value = flow.scramble;
      this.turns.value = flow.phase !== 'scrambling' ? [] : flow.guide.todo.map((turn, i) => ({
        id: turn.step ?? `undo ${flow.guide.wrong - i}`, text: formatTurn(turn), wrong: turn.step === null,
      }));
    });
  }
}
