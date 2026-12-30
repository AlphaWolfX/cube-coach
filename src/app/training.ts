import { type ReadonlySignal, type Signal, effect, signal } from '@preact/signals';
import type { Cues } from '../cues';
import { TWO_LOOK_OLL } from '../lastlayer';
import { type Reviewed, level } from '../progress';
import type { Scrambler } from '../scramble/scrambler';
import {
  type Attempt, type CatalogueItem, type Coach, type ItemId, type NextTask, type Notes, type Part, PracticeLog, Quiz, SESSION_MINUTES, type SessionPart,
  type Skill, type SolveReport, type Spot, type StepReport, firstTempo, fromSolves, nextTarget, planSession, skillsOf, tasksFor,
} from '../training';
import type { AskCoach } from './answers';
import { itemOf } from './coaches';
import { Practice } from './practice';
import type { Progress } from './progress';
import type { Settings } from './settings';
import { FIRST_PACE } from './steps';

export interface TrainingOptions {
  ask: AskCoach;
  path: Scrambler['path'];
  settings: Settings;
  progress: Progress;
  /** The store, for the goes. */
  notes: Notes;
  cues?: Cues;
  /** Called after anything was stored, so it can be backed up. */
  saved?: () => void;
}

export interface PracticeWish {
  /** Which goes: `reviews`, `newCase`, `blindCrosses` and `toTheBeat` in src/training, or any function like them. */
  next: NextTask;
  /** What it's for. Left out, they just felt like it. */
  part?: Part;
  spot?: Spot;
  /** Set things up or judge them another way than usual. */
  coach?: Partial<Coach>;
}

/** Working out what to practise takes a moment, so it waits until nothing else has happened for this long. */
const QUIET_MS = 1_000;
const QUIZ_CUBES = 6;
/** Solves that say how fast the pairs go, for the metronome's first tempo. */
const RECENT = 12;

/** Everything about practice that outlives one page. */
export class Training {
  /** How long a session may take. */
  readonly minutes: Signal<number>;
  /** Cases they say they know. Each is checked once before it's believed. */
  readonly knows: Signal<readonly ItemId[]>;
  /** How well each thing in `catalogue` is known. */
  get skills(): ReadonlySignal<ReadonlyMap<ItemId, Skill>> { return this.known; }
  /** The parts of a session, if it began now. */
  get plan(): ReadonlySignal<readonly SessionPart[]> { return this.planned; }

  private readonly known = signal<ReadonlyMap<ItemId, Skill>>(new Map());
  private readonly planned = signal<readonly SessionPart[]>([]);
  private readonly goes = signal(0);
  private reports: SolveReport[] = [];
  private fromSolves: Attempt[] = [];

  /** Everything there is to learn, in learning order, and every go so far. */
  static async open(options: TrainingOptions): Promise<Training> {
    const [catalogue, log] = await Promise.all([options.ask('catalogue'), PracticeLog.open(options.notes)]);
    return new Training(options, catalogue, log);
  }

  private constructor(private readonly options: TrainingOptions, readonly catalogue: readonly CatalogueItem[], private log: PracticeLog) {
    this.minutes = options.settings.of('sessionMinutes', SESSION_MINUTES);
    this.knows = options.settings.of<readonly ItemId[]>('knownCases', TWO_LOOK_OLL.map((id) => itemOf('oll', id)));
    let wait = 0;
    effect(() => {
      const reviewed = options.progress.reviewed.value;
      const change = () => {
        this.reports = reviewed.map(reportOf);
        this.fromSolves = fromSolves(this.reports);
        this.planAgain();
      };
      this.minutes.value; this.knows.value; this.goes.value;
      const timer = setTimeout(change, wait);
      wait = QUIET_MS;
      return () => clearTimeout(timer);
    });
  }

  /** Goes may have come from a backup. */
  async reload(): Promise<void> {
    this.log = await PracticeLog.open(this.options.notes);
    this.goes.value++;
  }

  /** Every go so far, those in solves included, oldest first. */
  get attempts(): Attempt[] {
    return [...this.log.attempts, ...this.fromSolves].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }

  /** The solve time to aim for next, in milliseconds. */
  get goal(): number { return nextTarget(level(this.options.progress.averages) ?? this.options.progress.usualTime ?? sum(FIRST_PACE)); }

  /** Practice on the cube: hand it to `useCube`. */
  practise({ next, part = 'free', spot, coach }: PracticeWish): Practice {
    const { ask, path, cues } = this.options;
    const save = this.saver(part, spot);
    return new Practice({ ask, path, cues, next, coach, save, earlier: (item) => this.attempts.filter((go) => go.item === item) });
  }

  /** "Where will this piece be?", on screen only. */
  async quiz(goes: number, part: Part = 'free', spot?: Spot): Promise<Quiz> {
    const cubes = await this.options.ask('quizCubes', QUIZ_CUBES);
    const pairs = new Map(cubes.flat().map((pair) => [pair.state, pair]));
    let cube = 0;
    return new Quiz({
      source: { start: () => cubes[cube++ % cubes.length][0].state, next: (state) => pairs.get(state) ?? null },
      goes, before: this.attempts, save: this.saver(part, spot),
    });
  }

  /** Today's session. */
  session(): Session { return new Session(this); }

  /** What comes next in a session that's under way. */
  partsAfter(spent: number, done: readonly SessionPart['part'][]): SessionPart[] {
    const { log } = this;
    return planSession({
      minutes: this.minutes.peek(), now: Date.now(), catalogue: this.catalogue, attempts: this.attempts, reports: this.reports, goalMs: this.goal,
      knows: new Set(this.knows.peek()), spots: log.spots, secondsPerGo: (what) => log.secondsPerGo(what), spent, done,
    });
  }

  /** The goes for one part of a session. */
  tasksFor(part: SessionPart): NextTask {
    return tasksFor(part, { now: Date.now(), skills: this.skills.peek(), attempts: this.attempts, bpm: this.tempo() });
  }

  private planAgain(): void {
    this.known.value = skillsOf(this.catalogue, this.attempts, this.goal, Date.now());
    this.planned.value = this.partsAfter(0, []);
  }

  private saver(part: Part, spot?: Spot): (attempt: Attempt) => void {
    const save = this.log.begin(part, spot);
    return (attempt) => {
      save(attempt).then(this.options.saved, console.error);
      this.goes.value++;
    };
  }

  private tempo(): number {
    const pairs = this.reports.slice(-RECENT).flatMap(({ steps }) => steps.filter(({ step }) => step === 'pair'));
    const [turns, ms] = [sum(pairs.map((pair) => pair.turns)), sum(pairs.map(({ seeing, turning }) => seeing + turning))];
    return ms ? firstTempo(turns, ms) : firstTempo(USUAL_PAIR_TURNS, sum(FIRST_PACE.slice(1, 5)) / 4);
  }
}

const USUAL_PAIR_TURNS = 8;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** A session, part by part. What comes next is worked out again each time, because it depends on how the last one went. */
export class Session {
  /** What's being done. Null once it's all over. */
  readonly part = signal<SessionPart | null>(null);
  /** For the parts on the cube, and for the one that's only on screen. While both are null it's time for real solves. */
  readonly practice = signal<Practice | null>(null);
  readonly quiz = signal<Quiz | null>(null);

  private readonly began = Date.now();
  private readonly done: SessionPart['part'][] = [];

  constructor(private readonly training: Training) { void this.next(); }

  /** On to the next part. Call it when one is finished, or to leave it out. After each real solve, too: there may be time for another. */
  async next(): Promise<void> {
    const before = this.part.peek();
    if (before) this.done.push(before.part);
    const planned = before ? [] : this.training.plan.peek();
    const [part = null] = planned.length ? planned : this.training.partsAfter((Date.now() - this.began) / 60_000, this.done);
    const isQuiz = part?.items[0] === 'look:quiz';
    const quiz = isQuiz ? await this.training.quiz(part.goes, 'weak', part.spot) : null;
    this.quiz.value = quiz;
    this.practice.value = !part || isQuiz || part.part === 'solves' ? null
      : this.training.practise({ next: this.training.tasksFor(part), part: part.part, spot: part.spot });
    this.part.value = part;
  }
}

/** A solve as the training engine wants it. */
export function reportOf({ solve, steps }: Reviewed): SolveReport {
  const names = ['cross', 'pair', 'pair', 'pair', 'pair', 'oll', 'pll'] as const;
  let end = 0;
  return {
    id: solve.id, at: solve.at, time: solve.time,
    steps: [steps.cross, ...steps.pairs, steps.oll, steps.pll].map(({ thinking, turning, turns }, i): StepReport => {
      end += thinking + turning;
      const step = names[i];
      const cases = steps.cases.filter((one) => one.step === i).map((one) => ({
        item: itemOf(step === 'oll' || step === 'pll' ? step : 'f2l', one.id), ok: one.ok, seeing: one.thinking, turning: one.turning, turns: one.turns,
      }));
      return { step, end, seeing: thinking, turning, turns, ...(cases.length && { cases }) };
    }),
  };
}
