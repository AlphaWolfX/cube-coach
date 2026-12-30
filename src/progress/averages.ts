import type { Solve } from '../solve/solve';
import { hundredths, meanOf, trimmed } from '../solve/stats';

/** 1 stands for single solves. */
export const SIZES = [1, 5, 12, 50, 100, 1000] as const;
export type Size = (typeof SIZES)[number];

/** A best at the moment it was set, by the last solve of the average. */
export interface Best {
  /** Place in `Averages.solves`. */
  index: number;
  id: string;
  at: string;
  /** Milliseconds, in whole hundredths. */
  value: number;
}

/** A DNF as a number that sorts last and fits the typed arrays. */
const DNF = 2 ** 31 - 1;
const asNumber = (solve: Solve) => Math.min(DNF, hundredths(solve));

/** The last `size` results in order, so that dropping the best and worst is quick. */
class Window {
  /** For each solve, the average that ends with it. Null until there are enough. */
  readonly values: (number | null)[] = [];
  readonly bests: Best[] = [];
  private readonly sorted: Int32Array;
  private readonly drop: number;
  private length = 0;
  private sum = 0;

  constructor(private readonly size: Size) {
    this.sorted = new Int32Array(size);
    this.drop = size === 1 ? 0 : trimmed(size);
  }

  /** Forgets everything from solve `from` on, then goes through the rest again. */
  replay(results: Int32Array, from: number, solves: readonly Solve[]): void {
    this.values.length = from;
    while (this.bests.length && this.bests[this.bests.length - 1].index >= from) this.bests.pop();
    this.sorted.set(results.subarray(Math.max(0, from - this.size), from));
    this.length = Math.min(this.size, from);
    this.sorted.subarray(0, this.length).sort();
    this.sum = 0;
    for (let i = 0; i < this.length; i++) this.count(this.sorted[i], 1);

    for (let i = from; i < results.length; i++) {
      if (this.length === this.size) this.remove(results[i - this.size]);
      this.insert(results[i]);
      const value = this.average();
      this.values.push(value);
      if (value !== null && value < (this.bests[this.bests.length - 1]?.value ?? Infinity)) {
        this.bests.push({ index: i, id: solves[i].id, at: solves[i].at, value });
      }
    }
  }

  private count(result: number, sign: 1 | -1): void { if (result !== DNF) this.sum += sign * result; }

  private place(result: number): number {
    let [low, high] = [0, this.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.sorted[middle] < result) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  private remove(result: number): void {
    const place = this.place(result);
    this.sorted.copyWithin(place, place + 1, this.length--);
    this.count(result, -1);
  }

  private insert(result: number): void {
    const place = this.place(result);
    this.sorted.copyWithin(place + 1, place, this.length++);
    this.sorted[place] = result;
    this.count(result, 1);
  }

  private average(): number | null {
    const { size, drop, sorted } = this;
    if (this.length < size) return null;
    if (sorted[size - 1 - drop] === DNF) return Infinity;
    let sum = this.sum;
    for (let i = 0; i < drop; i++) {
      sum -= sorted[i];
      if (sorted[size - 1 - i] !== DNF) sum -= sorted[size - 1 - i];
    }
    return meanOf(sum, size - 2 * drop);
  }
}

const inOrder = (a: Solve, b: Solve) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * The solves that say how fast they are, oldest first. Not deleted ones, and not another go at a
 * scramble they had already seen, even if the first one has been deleted since.
 */
export function counted(solves: readonly Solve[]): Solve[] {
  const seen = new Set<string>();
  return solves.toSorted(inOrder).filter(({ scramble, deletedAt }) => {
    const isKnown = scramble !== '' && seen.has(scramble);
    seen.add(scramble);
    return !isKnown && deletedAt === null;
  });
}

/**
 * Every average of every solve. A DNF average is Infinity, as in src/solve/stats.ts.
 * After a change, only what comes after the oldest changed solve is worked out again.
 */
export class Averages {
  /** Those that count, oldest first. */
  solves: readonly Solve[] = [];
  private results = new Int32Array(0);
  private readonly windows = new Map(SIZES.map((size) => [size, new Window(size)]));

  constructor(solves: readonly Solve[] = []) { this.update(solves); }

  /** Takes all solves, in any order, whatever was added, changed, deleted or brought back. */
  update(solves: readonly Solve[]): void {
    const next = counted(solves);
    const results = Int32Array.from(next, asNumber);
    let from = 0;
    while (from < next.length && next[from].id === this.solves[from]?.id && results[from] === this.results[from]
      && next[from].at === this.solves[from].at) from++;
    [this.solves, this.results] = [next, results];
    for (const window of this.windows.values()) window.replay(results, from, next);
  }

  /** The average of `size` that ends with solve `index`: the latest one if left out. */
  at(size: Size, index = this.solves.length - 1): number | null { return this.windows.get(size)!.values[index] ?? null; }

  /** Every time a best was set, oldest first. Equalling a best doesn't count. */
  bests(size: Size): readonly Best[] { return this.windows.get(size)!.bests; }

  best(size: Size): Best | null { return this.bests(size).at(-1) ?? null; }

  /** Mean and standard deviation of the latest `last` solves, leaving out DNFs. */
  spread(last = Infinity): { count: number; mean: number | null; deviation: number | null } {
    const counted = this.results.subarray(Math.max(0, this.results.length - last)).filter((value) => value !== DNF);
    const count = counted.length;
    let sum = 0;
    for (const value of counted) sum += value;
    let squares = 0;
    for (const value of counted) squares += (value - sum / count) ** 2;
    return {
      count,
      mean: count ? meanOf(sum, count) : null,
      deviation: count > 1 ? Math.round(Math.sqrt(squares / (count - 1))) * 10 : null,
    };
  }
}
