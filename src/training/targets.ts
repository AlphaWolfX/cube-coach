import { dayOf } from './days';
import { type CatalogueItem, type SolveReport, type Step, type StepReport, kindOf } from './types';

/** Each step's part of a solve. It hardly changes between slow and fast solvers, so one set will do. */
export const SHARES: Record<Step, number> = { cross: 0.12, f2l: 0.54, oll: 0.16, pll: 0.18 };
/** How much of a pair or a last-layer case should be looking. The rest is turning. */
export const SEEING = 1 / 3;
const PAIRS = 4;
/** Every solve counts, the latest most: one that has this many after it counts half, and so on. */
const HALF_AFTER = 25;
/** One day counts for no more than this many solves, however many there were: a bad evening is one evening. */
const DAY_MOST = 8;
/** An average leaves out this much of the fastest and of the slowest, like every average of solves. */
const TRIMMED = 0.1;
/** The latest solves, which say whether something that used to cost time still does. */
const LATELY = 12;
/** How few solves are too few to judge by. */
export const ENOUGH_SOLVES = 5;

const STEP_MS = 5_000;
const NEAR_MS = 1_000;

/** The next time to aim for: the next whole 5 seconds, unless that's nearly reached already. */
export const nextTarget = (averageMs: number): number =>
  Math.max(STEP_MS, Math.floor((averageMs - NEAR_MS) / STEP_MS) * STEP_MS);

/** How long a step may take in a solve of `goalMs`. The four add up to it. */
export const stepTarget = (step: Step, goalMs: number): number => SHARES[step] * goalMs;

/** How long one go at this item may take, looking included, for a solve in `goalMs`. */
export function itemTarget({ id, looks }: Pick<CatalogueItem, 'id' | 'looks'>, goalMs: number): number {
  const kind = kindOf(id);
  if (kind === 'look') return Infinity;
  return stepTarget(kind, goalMs) / (looks ?? (kind === 'f2l' ? PAIRS : 1));
}

export const median = (values: readonly number[]): number => middle(values.toSorted((a, b) => a - b));

/** The median of numbers already in order. */
export const middle = (sorted: readonly number[]): number => {
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

/**
 * What's usual among values that count for different amounts: their average by weight, without the fastest and the
 * slowest tenth. Unlike the middle one, it's right for a step that's done in one look some days and in two on others.
 */
export function usually(values: readonly number[], weights: readonly number[]): number {
  const order = values.map((value, i) => ({ value, weight: weights[i] })).sort((a, b) => a.value - b.value);
  const total = order.reduce((sum, { weight }) => sum + weight, 0);
  const [from, to] = [TRIMMED * total, (1 - TRIMMED) * total];
  let [before, sum, counted] = [0, 0, 0];
  for (const { value, weight } of order) {
    const part = Math.max(0, Math.min(before + weight, to) - Math.max(before, from));
    sum += part * value;
    counted += part;
    before += weight;
  }
  return counted ? sum / counted : 0;
}

/** The middle of values that count for different amounts: half of the weight is below it. */
export function middleBy(values: readonly number[], weights: readonly number[]): number {
  const order = values.map((value, i) => ({ value, weight: weights[i] })).sort((a, b) => a.value - b.value);
  const half = order.reduce((sum, { weight }) => sum + weight, 0) / 2;
  let before = 0;
  for (const [i, { value, weight }] of order.entries()) {
    before += weight;
    if (before > half) return value;
    // Exactly between two of them.
    if (before === half && order[i + 1]) return (value + order[i + 1].value) / 2;
  }
  return order.at(-1)?.value ?? 0;
}

/** Adds a number where it keeps the order. */
export function insert(sorted: number[], value: number): void {
  let [from, to] = [0, sorted.length];
  while (from < to) {
    const half = (from + to) >> 1;
    if (sorted[half] < value) from = half + 1;
    else to = half;
  }
  sorted.splice(from, 0, value);
}

/**
 * finding: looking for pairs and stopping during them. pairs: turning them. rotations: turning the whole cube during
 * the pairs. That one is no part of a solve like the others: its time is inside finding and pairs.
 */
export type Spot = 'cross' | 'finding' | 'pairs' | 'oll' | 'pll' | 'rotations';
/** The parts a solve is made of. */
export type StepSpot = Exclude<Spot, 'rotations'>;

/**
 * Turning the whole cube during the pairs: this often in a solve is nothing to work on, and each one beyond costs about
 * this long. In real solves a pair stopped for a second where the cube was turned in the middle of it, and for a
 * fifth of that elsewhere; before a pair it disappears in the looking. The review's `takeaway` has the same two.
 */
export const ROTATIONS = { fair: 2, ms: 600 };

export interface WeakSpot<S extends Spot = Spot> {
  spot: S;
  /** Usual time and how far that is over the target, in milliseconds. */
  ms: number;
  over: number;
  /** For finding: which pair takes longest to find, from 0. */
  pair?: number;
  why: string;
  /** What `why` counts, to compare it with an earlier time: milliseconds, or turns for pairs. */
  figure: { name: string; value: number };
}

const seconds = (ms: number) => {
  const whole = Math.max(1, Math.round(ms / 1000));
  return `${whole} second${whole === 1 ? '' : 's'}`;
};
const ORDER = ['first', 'second', 'third', 'last'];
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** Each spot's part of a solve. The five add up to it. */
const SPOT_SHARES: Record<StepSpot, number> = { finding: SHARES.f2l * SEEING, cross: SHARES.cross, pairs: SHARES.f2l * (1 - SEEING), pll: SHARES.pll, oll: SHARES.oll };

/** How long a spot may take in a solve of `goalMs`. */
export const spotTarget = (spot: Spot, goalMs: number): number => (spot === 'rotations' ? ROTATIONS.fair * ROTATIONS.ms : SPOT_SHARES[spot] * goalMs);

const all = (s: StepReport) => s.seeing + s.turning;

/**
 * Solves with how much each counts, and the day each belongs to. Without weights they all count the same, and what's
 * usual is the middle one.
 */
export interface Counted { solves: readonly SolveReport[]; weights?: readonly number[]; days?: readonly number[] }

/**
 * What a solve spent on a step, by one measure of it. With weights: each day's average, and of those the middle one by
 * how much the days count. An average is right for a step that's done in one look in some solves and in two in others,
 * and the middle of the days isn't moved by one day that went badly.
 */
function usualOf({ solves, weights, days }: Counted, step: StepReport['step'], part: (s: StepReport) => number): number {
  const values = solves.map(({ steps }) => steps.filter((s) => s.step === step).reduce((sum, s) => sum + part(s), 0));
  return weights && days ? byDay(values, weights, days) : median(values);
}

const ONES: readonly number[] = Array.from({ length: 64 }, () => 1);

function byDay(values: readonly number[], weights: readonly number[], days: readonly number[]): number {
  const each = new Map<number, { values: number[]; weight: number }>();
  values.forEach((value, i) => {
    const day = each.get(days[i]) ?? { values: [], weight: 0 };
    day.values.push(value);
    day.weight += weights[i];
    each.set(days[i], day);
  });
  const all = [...each.values()];
  return middleBy(all.map((day) => usually(day.values, day.values.length > ONES.length ? day.values.map(() => 1) : ONES)), all.map(({ weight }) => weight));
}

/** How long each spot usually takes in these solves. */
export const spotTimes = (solves: Counted): Record<Spot, number> => ({
  finding: usualOf(solves, 'pair', (s) => s.seeing), cross: usualOf(solves, 'cross', all), pairs: usualOf(solves, 'pair', (s) => s.turning),
  pll: usualOf(solves, 'pll', all), oll: usualOf(solves, 'oll', all), rotations: usualRotations(solves) * ROTATIONS.ms,
});

/** Whether a gyro saw how the cube was held through the pairs of this solve. */
const sawPairs = ({ steps }: SolveReport): boolean => steps.some(({ step }) => step === 'pair') && steps.every(({ step, rotations }) => step !== 'pair' || rotations !== undefined);
/** How often the whole cube is usually turned during the pairs of a solve, going by the solves a gyro saw. 0 if there's none. */
function usualRotations({ solves, weights, days }: Counted): number {
  const seen = solves.flatMap((solve, i) => (sawPairs(solve) ? [i] : []));
  if (!seen.length) return 0;
  const values = seen.map((i) => solves[i].steps.reduce((sum, { step, rotations }) => sum + (step === 'pair' ? rotations! : 0), 0));
  return weights && days ? byDay(values, seen.map((i) => weights[i]), seen.map((i) => days[i])) : median(values);
}

/**
 * Turning the whole cube during the pairs, as a weak spot: what it costs beyond what's fair. Like the others it goes
 * by all solves and by the latest few, whichever is less. Null until a gyro saw enough solves.
 */
export function rotationSpot(reports: readonly SolveReport[]): WeakSpot | null {
  const recent = counted(reports.filter(sawPairs));
  if (!recent.solves.length) return null;
  const [usual, now] = [usualRotations(recent), usualRotations(lately(recent))];
  const shown = Number(usual.toFixed(usual < 9.5 ? 1 : 0));
  return {
    spot: 'rotations', ms: usual * ROTATIONS.ms, over: (Math.min(usual, now) - ROTATIONS.fair) * ROTATIONS.ms,
    why: `You turn the cube ${shown} times in F2L. Fill the back slots where they are.`, figure: { name: 'Rotations in F2L', value: usual },
  };
}

/** Every weak spot there is: the parts of a solve, furthest over first, and then turning the cube, if a gyro saw it. */
export function everySpot(reports: readonly SolveReport[], goalMs: number): WeakSpot[] {
  const turned = rotationSpot(reports);
  return [...weakSpots(reports, goalMs), ...(turned ? [turned] : [])];
}

/** The looking and the turning of a step, apart. For the cross, looking is stopping inside it. */
export const stepParts = (solves: Counted, step: 'cross' | 'oll' | 'pll'): { looking: number; turning: number } =>
  ({ looking: usualOf(solves, step, (s) => s.seeing), turning: usualOf(solves, step, (s) => s.turning) });

/**
 * Every solve, oldest first, with how much it says about how it goes now: the latest counts most and each older one a
 * little less, without end. A day of many solves counts no more than a day of a few, so one bad evening doesn't
 * outweigh a week. Empty until there are enough of them.
 */
export function counted(reports: readonly SolveReport[]): Required<Counted> {
  const solves = reports.toSorted((a, b) => (a.at < b.at ? -1 : 1));
  if (solves.length < ENOUGH_SOLVES) return { solves: [], weights: [], days: [] };
  const days = solves.map(({ at }) => dayOf(at));
  const onDay = new Map<number, number>();
  for (const day of days) onDay.set(day, (onDay.get(day) ?? 0) + 1);
  const weights = new Array<number>(solves.length);
  let after = 0;
  for (let i = solves.length - 1; i >= 0; i--) {
    const part = Math.min(1, DAY_MOST / onDay.get(days[i])!);
    weights[i] = part * 0.5 ** (after / HALF_AFTER);
    after += part;
  }
  return { solves, weights, days };
}

/** The latest few of them, all counting the same: their average says how it goes right now. */
const lately = ({ solves }: Counted): Required<Counted> => {
  const latest = solves.slice(-LATELY);
  return { solves: latest, weights: latest.map(() => 1), days: latest.map(() => 0) };
};

/** Stops inside the cross longer than this are finding the way while turning. */
const CROSS_STOPS_MS = 1_000;
/** A cross rarely needs more than eight turns. From this many on, the turns are what to work on. */
const CROSS_TURNS = { enough: 8, many: 10 };

/**
 * Where the time goes, furthest over the target first. Every solve counts, the latest most. A spot is over by what it's
 * over in all of them and in the latest few, whichever is less: so one bad day makes nothing weak, and what's been put
 * right stops being weak after a dozen solves. Empty until there are enough of them.
 */
export function weakSpots(reports: readonly SolveReport[], goalMs: number): WeakSpot<StepSpot>[] {
  const recent = counted(reports);
  if (!recent.solves.length) return [];
  const usual = (step: StepReport['step'], part: (s: StepReport) => number) => usualOf(recent, step, part);
  const times = spotTimes(recent);
  const now = spotTimes(lately(recent));

  const finding = [0, 1, 2, 3].map((k) =>
    byDay(recent.solves.map(({ steps }) => steps.filter(({ step }) => step === 'pair')[k]?.seeing ?? 0), recent.weights, recent.days));
  const pair = finding.indexOf(Math.max(...finding));
  const turnsPerPair = usual('pair', (s) => s.turns) / PAIRS;

  const spot = (name: StepSpot, why: string, figure: WeakSpot['figure']): WeakSpot<StepSpot> =>
    ({ spot: name, ms: times[name], over: Math.min(times[name], now[name]) - spotTarget(name, goalMs), why, figure });
  const { cross, oll, pll } = times;
  // In the cross it's the stops or the turns, where it's clearly one of them.
  const [stops, crossTurns] = [usual('cross', (s) => s.seeing), Math.round(usual('cross', (s) => s.turns))];
  const crossWhy = stops > CROSS_STOPS_MS ? `You stop for ${Number((stops / 1_000).toFixed(1))} s in each cross.`
    : crossTurns >= CROSS_TURNS.many ? `Your cross takes ${crossTurns} turns. ${CROSS_TURNS.enough} are enough.` : `Your cross takes ${seconds(cross)}.`;
  return [
    { ...spot('finding', `Finding the ${ORDER[pair]} pair costs you ${seconds(finding[pair])}.`, { name: `${capital(ORDER[pair])} pair`, value: finding[pair] }), pair },
    spot('cross', crossWhy, { name: 'Cross', value: cross }),
    spot('pairs', `Your pairs take ${Math.round(turnsPerPair)} turns each.`, { name: 'Turns a pair', value: turnsPerPair }),
    spot('pll', `PLL takes you ${seconds(pll)}.`, { name: 'PLL', value: pll }),
    spot('oll', `OLL takes you ${seconds(oll)}.`, { name: 'OLL', value: oll }),
  ].sort((a, b) => b.over - a.over);
}

/** Better by less than this isn't worth mentioning. */
const WORTH_SAYING = { ms: 200, turns: 0.5, rotations: 0.5 };

/** Such as "First pair: 2.1 seconds, was 2.6." Empty unless it got better. */
export function progressText({ spot, figure: { name, value } }: WeakSpot, before: number): string {
  if (spot === 'pairs') {
    const [now, then] = [value, before].map((turns) => Math.round(turns));
    return before - value >= WORTH_SAYING.turns && now < then ? `${name}: ${now}, was ${then}.` : '';
  }
  if (spot === 'rotations') return before - value >= WORTH_SAYING.rotations ? `${name}: ${value.toFixed(1)}, was ${before.toFixed(1)}.` : '';
  const [now, then] = [value, before].map((ms) => (ms / 1000).toFixed(1));
  return before - value >= WORTH_SAYING.ms ? `${name}: ${now} seconds, was ${then}.` : '';
}
