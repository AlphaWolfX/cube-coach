import { describe, expect, it } from 'vitest';
import { Averages, SIZES, type Size, distribution, formatDifference, formatTime, level, nextTarget, usualTime } from '../src/progress';
import { formatRough } from '../src/progress/format';
import type { Solve } from '../src/solve/solve';

const START = Date.UTC(2026, 0, 1, 12);
const solveOf = (n: number, time: number, penalty: Solve['penalty'] = ''): Solve => ({
  id: `s${n}`, at: new Date(START + n * 60_000).toISOString(), time, penalty, scramble: '', turns: 0, thinking: 0,
  complete: false, updatedAt: 1, deletedAt: null,
});
const inARow = (times: (number | 'DNF')[]) => times.map((time, n) => (time === 'DNF' ? solveOf(n, 1, 'DNF') : solveOf(n, time)));

/** Always the same numbers, so a failure can be repeated. */
function dice(seed = 1): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}
const someone = (count: number, next = dice()) => Array.from({ length: count }, (_, n) =>
  solveOf(n, Math.round(35_000 + 30_000 * next() * next()), next() < 0.04 ? 'DNF' : next() < 0.04 ? '+2' : ''));

/** The rules of competitions, done the slow way with strings of digits. */
function byHand(solves: Solve[], size: Size): number | null {
  if (solves.length < size) return null;
  const drop = { 1: 0, 5: 1, 12: 1, 50: 3, 100: 5, 1000: 50 }[size];
  const shown = solves.slice(-size).map(({ time, penalty }) => (penalty === 'DNF' ? Infinity : Math.floor((time + (penalty ? 2_000 : 0)) / 10)));
  const kept = shown.sort((a, b) => (a === b ? 0 : a - b)).slice(drop, size - drop);
  if (kept.includes(Infinity)) return Infinity;
  const [whole, rest] = [Math.floor(kept.reduce((a, b) => a + b, 0) / kept.length), kept.reduce((a, b) => a + b, 0) % kept.length];
  return (rest * 2 >= kept.length ? whole + 1 : whole) * 10;
}

function check(averages: Averages, solves: Solve[], every = 1): void {
  const live = solves.filter(({ deletedAt }) => deletedAt === null).sort((a, b) => (`${a.at} ${a.id}` < `${b.at} ${b.id}` ? -1 : 1));
  expect(averages.solves.map(({ id }) => id)).toEqual(live.map(({ id }) => id));
  for (const size of SIZES) {
    let best = Infinity;
    const bests: [string, number][] = [];
    for (let i = 0; i < live.length; i += every) {
      const value = byHand(live.slice(Math.max(0, i + 1 - size), i + 1), size);
      expect(averages.at(size, i)).toBe(value);
      if (value !== null && value < best) bests.push([live[i].id, best = value]);
    }
    if (every === 1) expect(averages.bests(size).map(({ id, value }) => [id, value])).toEqual(bests);
  }
}

describe('averages', () => {
  it('cut off single times and round averages, as in competitions', () => {
    const averages = new Averages(inARow([48_123, 47_357, 52_901, 49_518, 'DNF']));
    expect(formatTime(averages.at(5))).toBe('50.18');
    averages.update(inARow([48_123, 'DNF', 52_901, 49_518, 'DNF']));
    expect(formatTime(averages.at(5))).toBe('DNF');
    expect(formatTime(averages.best(1)!.value)).toBe('48.12');
  });

  it('allow as many DNFs as are left out', () => {
    const times = (dnfs: number) => inARow(Array.from({ length: 100 }, (_, i) => (i % 15 === 0 && i / 15 < dnfs ? 'DNF' : 50_000)));
    expect(new Averages(times(5)).at(100)).toBe(50_000);
    expect(new Averages(times(6)).at(100)).toBe(Infinity);
  });

  it('match working each one out by hand', () => {
    const solves = someone(1_300);
    check(new Averages(solves), solves);
  });

  it('stay right through any mix of adding, changing, deleting and bringing back', () => {
    const next = dice(7);
    const pick = (n: number) => Math.floor(next() * n);
    let solves = someone(160, next);
    const averages = new Averages(solves);
    for (let i = 0; i < 60; i++) {
      const at = pick(4) ? solves.length - 1 - pick(12) : pick(solves.length);
      const old = solves[at];
      const kind = pick(4);
      if (kind === 0) solves = [...solves, solveOf(200 + i, 30_000 + pick(20_000))];
      else if (kind === 1) solves = solves.with(at, { ...old, penalty: (['', '+2', 'DNF'] as const)[pick(3)] });
      else if (kind === 2) solves = solves.with(at, { ...old, deletedAt: old.deletedAt === null ? 1 : null });
      // Imported solves can land anywhere in the past.
      else solves = [...solves, { ...solveOf(pick(160), 45_000), id: `old${i}` }];
      averages.update(solves);
      check(averages, solves);
    }
  });

  it('take 10,000 solves in their stride', () => {
    const solves = someone(10_000);
    const averages = new Averages(solves);
    check(averages, solves, 997);
    // Processor time, because time on the clock depends on what else the machine is doing.
    const started = process.cpuUsage();
    for (let i = 0; i < 5; i++) averages.update([...solves, solveOf(10_001 + i, 40_000)]);
    expect(process.cpuUsage(started).user / 1000 / 5).toBeLessThan(100);
  });

  it('leave out another go at a scramble they had seen, also when the first one is gone', () => {
    const solves = [50_000, 30_000, 51_000, 20_000].map((time, n) => ({ ...solveOf(n, time), scramble: ['R U', 'R U', 'F D', 'F D'][n] }));
    const ids = () => averages.solves.map(({ id }) => id);
    const averages = new Averages(solves);
    expect([ids(), averages.best(1)!.value]).toEqual([['s0', 's2'], 50_000]);
    averages.update(solves.map((solve, n) => (n ? solve : { ...solve, deletedAt: 1 })));
    expect(ids()).toEqual(['s2']);
    // Not knowing the scramble says nothing.
    averages.update(solves.map((solve) => ({ ...solve, scramble: '' })));
    expect(ids()).toHaveLength(4);
  });

  it('don’t call an equal time a new best', () => {
    const averages = new Averages(inARow([44_308, 44_301, 44_299]));
    expect(averages.bests(1).map(({ index, value }) => [index, value])).toEqual([[0, 44_300], [2, 44_290]]);
  });

  it('give the mean and spread without DNFs', () => {
    const { count, mean, deviation } = new Averages(inARow([42_000, 'DNF', 44_000, 49_000])).spread();
    // 42, 44 and 49 are 3, 1 and 4 away from 45: the root of 26 / 2 is 3.606.
    expect([count, mean, deviation]).toEqual([3, 45_000, 3_610]);
    expect(new Averages(inARow([90_000, 42_000, 44_000])).spread(2).mean).toBe(43_000);
    expect(new Averages().spread()).toEqual({ count: 0, mean: null, deviation: null });
  });
});

describe('what’s usual', () => {
  it('leaves out the solve being compared', () => {
    const averages = new Averages(inARow([50_000, 51_000, 52_000, 53_000, 54_000, 20_000]));
    expect(usualTime(averages, 5)).toEqual({ low: 51_000, middle: 52_000, high: 53_000 });
    expect(usualTime(averages, 4)).toBeNull();
  });

  it('uses the longest average there is, and aims for the next five seconds', () => {
    expect(level(new Averages(inARow([50_000, 51_000, 52_000])))).toBeNull();
    expect(level(new Averages(someone(60)))).toBe(new Averages(someone(60)).at(50));
    expect([50_400, 46_000, 45_990, 61_000, 5_500].map(nextTarget)).toEqual([45_000, 45_000, 40_000, 60_000, null]);
  });
});

it('shows how the latest solves are spread out', () => {
  const averages = new Averages(someone(400));
  const { bins, dnfs, usually } = distribution(averages)!;
  const shown = averages.solves.slice(-100).map((_, i) => averages.at(1, 300 + i)!);
  expect(bins.length).toBeLessThanOrEqual(12);
  expect(dnfs).toBe(shown.filter((time) => time === Infinity).length);
  for (const { from, to, count } of bins) {
    expect(count).toBe(shown.filter((time) => time < Infinity && time >= (from ?? 0) && time < (to ?? Infinity)).length);
  }
  expect(bins.reduce((sum, { count }) => sum + count, 0)).toBe(100 - dnfs);
  const inside = shown.filter((time) => time >= usually[0] && time <= usually[1]).length;
  expect(Math.abs(inside - 0.8 * (100 - dnfs))).toBeLessThanOrEqual(2);
});

it('puts differences in plain words, using the times as shown', () => {
  expect(formatDifference(47_811, 48_239)).toBe('0.42 faster');
  expect(formatDifference(62_000, 48_239)).toBe('13.77 slower');
  expect(formatDifference(48_231, 48_239)).toBe('the same');
  expect([formatRough(-3_500, 1_200), formatRough(-3_100, 900), formatRough(1_400, 600), formatRough(640, 200)])
    .toEqual(['about 4 s', 'about 3 s', 'about 1.5 s', 'about 0.6 s']);
});
