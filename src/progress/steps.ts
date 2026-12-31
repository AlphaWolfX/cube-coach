import type { StepSummary, StepTotals } from '../review';
import type { Recording, Solve } from '../solve/solve';
import { counted } from './averages';

export const STEP_NAMES = ['cross', 'f2l', 'oll', 'pll'] as const;
export type StepName = (typeof STEP_NAMES)[number];

/** `summarise` from src/review, perhaps in a worker. Null if the solve can't be split into steps. */
export type Summarise = (solve: Solve, recording: Recording) => StepSummary | null | Promise<StepSummary | null>;

/** A solve together with its steps. */
export interface Reviewed { solve: Solve; steps: StepSummary }

export const timeOf = (step: StepTotals): number => step.thinking + step.turning;

/** Whether the steps and the mistakes really cover the whole solve, give or take rounding. */
export function addsUp(solve: Solve, steps: StepSummary): boolean {
  const total = (list: StepTotals[]) => list.reduce((sum, step) => sum + timeOf(step), 0);
  return Math.abs(total([...STEP_NAMES.map((name) => steps[name]), ...steps.mistakes]) - solve.time) <= 4
    && Math.abs(total(steps.pairs) - timeOf(steps.f2l)) <= 4;
}

/** The part of `Store` this needs. What's kept here can always be worked out again, so it isn't backed up. */
export interface Cache {
  setting<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

/**
 * One month of solves. Each is a flat list of numbers and the cases in it, to load fast; null can't be split into steps.
 * A third list has how often the whole cube was turned in each step, in the same order. It's missing for a solve without a gyro.
 */
interface Chunk { version: number; steps: Record<string, Flat | null> }
type Flat = [numbers: number[], cases: StepSummary['cases'], rotations?: number[]];

const PAIRS = 4;
function flat({ cross, f2l, oll, pll, pairs, mistakes, cases }: StepSummary): Flat {
  const steps = [cross, f2l, oll, pll, ...pairs, ...mistakes];
  const numbers = steps.flatMap(({ thinking, turning, turns }) => [thinking, turning, turns]);
  return steps.every(({ rotations }) => rotations !== undefined) ? [numbers, cases, steps.map(({ rotations }) => rotations!)] : [numbers, cases];
}

function unflat(id: string, version: number, [numbers, cases, rotations]: Flat): StepSummary {
  const steps: StepTotals[] = [];
  for (let i = 0; i < numbers.length; i += 3) steps.push({ thinking: numbers[i], turning: numbers[i + 1], turns: numbers[i + 2], ...(rotations && { rotations: rotations[i / 3] }) });
  const [cross, f2l, oll, pll, ...more] = steps;
  return { id, version, cross, f2l, oll, pll, pairs: more.slice(0, PAIRS), mistakes: more.slice(PAIRS), cases };
}

const monthOf = (solve: Solve) => solve.at.slice(0, 7);
const keyOf = (month: string) => `steps-${month}`;
const BATCH = 50;

/**
 * The steps of every recorded solve, kept so they needn't be worked out each time.
 * Raise `version` whenever the review would split a solve differently.
 */
export class Summaries {
  private readonly known = new Map<string, StepSummary | null>();

  constructor(
    private readonly cache: Cache,
    private readonly recording: (id: string) => Promise<Recording | null>,
    private readonly summarise: Summarise,
    private readonly version: number,
  ) {}

  /** Reads what was worked out before. */
  async load(solves: readonly Solve[]): Promise<void> {
    await Promise.all([...new Set(solves.map(monthOf))].map(async (month) => {
      const chunk = await this.cache.setting<Chunk>(keyOf(month));
      if (chunk?.version !== this.version) return;
      for (const [id, steps] of Object.entries(chunk.steps)) {
        if (!this.known.has(id)) this.known.set(id, steps && unflat(id, this.version, steps));
      }
    }));
  }

  get(id: string): StepSummary | null { return this.known.get(id) ?? null; }

  /** Whether the latest solves that count are all worked out. */
  knowsLatest(solves: readonly Solve[], count: number): boolean {
    return counted(solves).filter(({ complete }) => complete).slice(-count).every(({ id }) => this.known.has(id));
  }

  /** Recorded solves that still have to be worked out, newest first. */
  missing(solves: readonly Solve[]): Solve[] {
    return solves.filter((solve) => solve.complete && solve.deletedAt === null && !this.known.has(solve.id))
      .sort((a, b) => (a.at < b.at ? 1 : -1));
  }

  /**
   * Works out what's missing, newest first, saving as it goes. `carryOn` is asked after
   * every batch, so it can wait for a quiet moment, or stop by answering false.
   */
  async catchUp(solves: readonly Solve[], carryOn: () => boolean | Promise<boolean> = () => true): Promise<void> {
    const missing = this.missing(solves);
    for (let i = 0; i < missing.length; i += BATCH) {
      const batch = missing.slice(i, i + BATCH);
      for (const solve of batch) {
        const recording = await this.recording(solve.id);
        this.known.set(solve.id, recording && await this.split(solve, recording));
      }
      await this.save(solves, new Set(batch.map(monthOf)));
      if (!(await carryOn())) return;
    }
  }

  /** One solve that can't be split must not stop the rest. */
  private async split(solve: Solve, recording: Recording): Promise<StepSummary | null> {
    try {
      const steps = await this.summarise(solve, recording);
      return steps && addsUp(solve, steps) ? { ...steps, version: this.version } : null;
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  private async save(solves: readonly Solve[], months: Set<string>): Promise<void> {
    const chunks = new Map([...months].map((month): [string, Chunk] => [month, { version: this.version, steps: {} }]));
    for (const solve of solves) {
      const chunk = chunks.get(monthOf(solve));
      const steps = this.known.get(solve.id);
      if (chunk && steps !== undefined) chunk.steps[solve.id] = steps && flat(steps);
    }
    for (const [month, chunk] of chunks) await this.cache.set(keyOf(month), chunk);
  }

  /**
   * Solves that count with their steps, oldest first, without DNFs. It stops at the newest one
   * that isn't worked out yet, so that a gap never looks like a change.
   */
  reviewed(solves: readonly Solve[]): Reviewed[] {
    const newest = counted(solves).filter((solve) => solve.complete).reverse();
    const found: Reviewed[] = [];
    for (const solve of newest) {
      const steps = this.known.get(solve.id);
      if (steps === undefined) break;
      if (steps && solve.penalty !== 'DNF') found.push({ solve, steps });
    }
    return found.reverse();
  }
}
