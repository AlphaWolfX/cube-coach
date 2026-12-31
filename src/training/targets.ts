import { type CatalogueItem, type SolveReport, type Step, type StepReport, kindOf } from './types';

/** Each step's part of a solve. It hardly changes between slow and fast solvers, so one set will do. */
export const SHARES: Record<Step, number> = { cross: 0.12, f2l: 0.54, oll: 0.16, pll: 0.18 };
/** How much of a pair or a last-layer case should be looking. The rest is turning. */
export const SEEING = 1 / 3;
const PAIRS = 4;
/** Solves that count as recent, and how few are too few to judge by. */
const RECENT = 25;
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

/** finding: looking for pairs and stopping during them. pairs: turning them. */
export type Spot = 'cross' | 'finding' | 'pairs' | 'oll' | 'pll';

export interface WeakSpot {
  spot: Spot;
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
const SPOT_SHARES: Record<Spot, number> = { finding: SHARES.f2l * SEEING, cross: SHARES.cross, pairs: SHARES.f2l * (1 - SEEING), pll: SHARES.pll, oll: SHARES.oll };

/** How long a spot may take in a solve of `goalMs`. */
export const spotTarget = (spot: Spot, goalMs: number): number => SPOT_SHARES[spot] * goalMs;

const all = (s: StepReport) => s.seeing + s.turning;
/** What a solve spent on a step, by one measure of it. */
const usualOf = (solves: readonly SolveReport[], step: StepReport['step'], part: (s: StepReport) => number): number =>
  median(solves.map(({ steps }) => steps.filter((s) => s.step === step).reduce((sum, s) => sum + part(s), 0)));

/** How long each spot usually takes in these solves. */
export const spotTimes = (solves: readonly SolveReport[]): Record<Spot, number> => ({
  finding: usualOf(solves, 'pair', (s) => s.seeing), cross: usualOf(solves, 'cross', all), pairs: usualOf(solves, 'pair', (s) => s.turning),
  pll: usualOf(solves, 'pll', all), oll: usualOf(solves, 'oll', all),
});

/** The looking and the turning of a last-layer step, apart. */
export const stepParts = (solves: readonly SolveReport[], step: 'oll' | 'pll'): { looking: number; turning: number } =>
  ({ looking: usualOf(solves, step, (s) => s.seeing), turning: usualOf(solves, step, (s) => s.turning) });

/** The solves that say how it goes now, oldest first. Empty until there are enough of them. */
export function recentSolves(reports: readonly SolveReport[]): SolveReport[] {
  const recent = reports.toSorted((a, b) => (a.at < b.at ? -1 : 1)).slice(-RECENT);
  return recent.length < ENOUGH_SOLVES ? [] : recent;
}

/** Where the time goes in recent solves, furthest over the target first. Empty until there are enough of them. */
export function weakSpots(reports: readonly SolveReport[], goalMs: number): WeakSpot[] {
  const recent = recentSolves(reports);
  if (!recent.length) return [];
  const usual = (step: StepReport['step'], part: (s: StepReport) => number) => usualOf(recent, step, part);
  const times = spotTimes(recent);

  const finding = [0, 1, 2, 3].map((k) =>
    median(recent.map(({ steps }) => steps.filter(({ step }) => step === 'pair')[k]?.seeing ?? 0)));
  const pair = finding.indexOf(Math.max(...finding));
  const turnsPerPair = usual('pair', (s) => s.turns) / PAIRS;

  const spot = (name: Spot, why: string, figure: WeakSpot['figure']): WeakSpot =>
    ({ spot: name, ms: times[name], over: times[name] - spotTarget(name, goalMs), why, figure });
  const { cross, oll, pll } = times;
  return [
    { ...spot('finding', `Finding the ${ORDER[pair]} pair costs you ${seconds(finding[pair])}.`, { name: `${capital(ORDER[pair])} pair`, value: finding[pair] }), pair },
    spot('cross', `Your cross takes ${seconds(cross)}.`, { name: 'Cross', value: cross }),
    spot('pairs', `Your pairs take ${Math.round(turnsPerPair)} turns each.`, { name: 'Turns a pair', value: turnsPerPair }),
    spot('pll', `PLL takes you ${seconds(pll)}.`, { name: 'PLL', value: pll }),
    spot('oll', `OLL takes you ${seconds(oll)}.`, { name: 'OLL', value: oll }),
  ].sort((a, b) => b.over - a.over);
}

/** Better by less than this isn't worth mentioning. */
const WORTH_SAYING = { ms: 200, turns: 0.5 };

/** Such as "First pair: 2.1 seconds, was 2.6." Empty unless it got better. */
export function progressText({ spot, figure: { name, value } }: WeakSpot, before: number): string {
  if (spot === 'pairs') {
    const [now, then] = [value, before].map((turns) => Math.round(turns));
    return before - value >= WORTH_SAYING.turns && now < then ? `${name}: ${now}, was ${then}.` : '';
  }
  const [now, then] = [value, before].map((ms) => (ms / 1000).toFixed(1));
  return before - value >= WORTH_SAYING.ms ? `${name}: ${now} seconds, was ${then}.` : '';
}
