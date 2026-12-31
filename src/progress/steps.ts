import type { StepSummary, StepTotals } from '../review';
import type { Recording, Solve } from '../solve/solve';
import { Unanswered } from '../background';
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
interface Chunk {
  version: number;
  steps: Record<string, Flat | null>;
  /** Solves that are still as an earlier version split them, until they're worked out anew. Better that than nothing to show. */
  older?: Record<string, Flat>;
}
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
  /** What an earlier version made of a solve. It's shown until this version has worked it out. */
  private readonly older = new Map<string, StepSummary>();
  /** Solves that couldn't be worked out this time. They're tried again the next time the app starts, not before. */
  private readonly failed = new Map<string, string>();

  constructor(
    private readonly cache: Cache,
    private readonly recording: (id: string) => Promise<Recording | null>,
    private readonly summarise: Summarise,
    private readonly version: number,
    /** Told about a solve that couldn't be split because something broke, which isn't the same as one that has no steps. */
    private readonly broke: (solve: Solve, error: unknown) => void = () => {},
  ) {}

  /** Reads what was worked out before, by this version or an earlier one. */
  async load(solves: readonly Solve[]): Promise<void> {
    await Promise.all([...new Set(solves.map(monthOf))].map(async (month) => {
      const chunk = await this.cache.setting<Chunk>(keyOf(month));
      if (!chunk || typeof chunk !== 'object') return;
      const isCurrent = chunk.version === this.version;
      for (const [id, steps] of Object.entries(chunk.steps ?? {})) {
        if (isCurrent) { if (!this.known.has(id)) this.known.set(id, steps && unflat(id, this.version, steps)); } else this.keepOlder(id, chunk.version, steps);
      }
      for (const [id, steps] of Object.entries(chunk.older ?? {})) this.keepOlder(id, chunk.version - 1, steps);
    }));
  }

  private keepOlder(id: string, version: number, steps: Flat | null): void {
    if (this.older.has(id) || !isFlat(steps)) return;
    this.older.set(id, unflat(id, version, steps));
  }

  /** As this version splits it, or else as an earlier one did. */
  get(id: string): StepSummary | null { return this.known.get(id) ?? (this.known.has(id) ? null : this.older.get(id) ?? null); }

  /** Whether the latest solves that count all have something to show. */
  knowsLatest(solves: readonly Solve[], count: number): boolean {
    return counted(solves).filter(({ complete }) => complete).slice(-count).every(({ id }) => this.has(id));
  }

  private has(id: string): boolean { return this.known.has(id) || this.older.has(id) || this.failed.has(id); }

  /** Recorded solves that still have to be worked out by this version, newest first. */
  missing(solves: readonly Solve[]): Solve[] {
    return solves.filter((solve) => solve.complete && solve.deletedAt === null && !this.known.has(solve.id) && !this.failed.has(solve.id))
      .sort((a, b) => (a.at < b.at ? 1 : -1));
  }

  /** How many couldn't be worked out, and what the last of them said. */
  get failures(): { count: number; last: string } { return { count: this.failed.size, last: [...this.failed.values()].at(-1) ?? '' }; }

  /** Forgets which ones failed, so that `catchUp` tries them again. */
  retry(): void { this.failed.clear(); }

  /**
   * Works out what's missing, newest first, saving as it goes. `carryOn` is asked after
   * every batch, so it can wait for a quiet moment, or stop by answering false.
   * `each` is told after every solve, so what's shown can follow one by one.
   */
  async catchUp(solves: readonly Solve[], carryOn: () => boolean | Promise<boolean> = () => true, each: () => void = () => {}): Promise<void> {
    const missing = this.missing(solves);
    for (let i = 0; i < missing.length; i += BATCH) {
      const batch = missing.slice(i, i + BATCH);
      try {
        for (const solve of batch) {
          const recording = await this.recording(solve.id);
          const steps = recording && await this.split(solve, recording);
          if (steps !== undefined) this.known.set(solve.id, steps);
          each();
        }
      } finally {
        // Also when it stops halfway: what's done is done.
        await this.save(solves, new Set(batch.map(monthOf)));
      }
      if (!(await carryOn())) return;
    }
  }

  /** One solve that can't be split must not stop the rest. Undefined if it broke: then it isn't known to have no steps. */
  private async split(solve: Solve, recording: Recording): Promise<StepSummary | null | undefined> {
    try {
      const steps = await this.summarise(solve, recording);
      return steps && addsUp(solve, steps) ? { ...steps, version: this.version } : null;
    } catch (error) {
      // Nobody answered at all: the next solve would fare no better.
      if (error instanceof Unanswered) throw error;
      console.error(error);
      this.failed.set(solve.id, error instanceof Error ? error.message : String(error));
      this.broke(solve, error);
      return undefined;
    }
  }

  private async save(solves: readonly Solve[], months: Set<string>): Promise<void> {
    const chunks = new Map([...months].map((month): [string, Chunk] => [month, { version: this.version, steps: {} }]));
    for (const solve of solves) {
      const chunk = chunks.get(monthOf(solve));
      if (!chunk) continue;
      const steps = this.known.get(solve.id);
      if (steps !== undefined) chunk.steps[solve.id] = steps && flat(steps);
      else if (this.older.has(solve.id)) (chunk.older ??= {})[solve.id] = flat(this.older.get(solve.id)!);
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
      if (!this.has(solve.id)) break;
      const steps = this.get(solve.id);
      if (steps && solve.penalty !== 'DNF') found.push({ solve, steps });
    }
    return found.reverse();
  }
}

/** What was kept may be from a version that kept it another way: only what reads as steps is used. */
function isFlat(kept: unknown): kept is Flat {
  if (!Array.isArray(kept) || !Array.isArray(kept[0]) || !Array.isArray(kept[1])) return false;
  const numbers: unknown[] = kept[0];
  return numbers.length >= 12 && numbers.length % 3 === 0 && numbers.every((n) => typeof n === 'number' && Number.isFinite(n));
}
