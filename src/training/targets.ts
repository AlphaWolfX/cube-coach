import { type CatalogueItem, type SolveReport, type Step, type StepReport, kindOf } from './types';

/** Each step's part of a solve. It hardly changes between slow and fast solvers, so one set will do. */
export const SHARES: Record<Step, number> = { cross: 0.12, f2l: 0.54, oll: 0.16, pll: 0.18 };
/** How much of a pair or a last-layer case should be looking. The rest is turning. */
const SEEING = 1 / 3;
const PAIRS = 4;
/** Solves that count as recent, and how few are too few to judge by. */
const RECENT = 25;
export const ENOUGH_SOLVES = 5;

const STEP_MS = 5_000;
const NEAR_MS = 1_000;

/** The next time to aim for: the next whole 5 seconds, unless that's nearly reached already. */
export const nextTarget = (averageMs: number): number =>
  Math.max(STEP_MS, Math.floor((averageMs - NEAR_MS) / STEP_MS) * STEP_MS);

/** How long one go at this item may take, looking included, for a solve in `goalMs`. */
export function itemTarget({ id, looks }: Pick<CatalogueItem, 'id' | 'looks'>, goalMs: number): number {
  const kind = kindOf(id);
  if (kind === 'look') return Infinity;
  return (SHARES[kind] * goalMs) / (looks ?? (kind === 'f2l' ? PAIRS : 1));
}

export const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

/** finding: looking for pairs and stopping during them. pairs: turning them. */
export type Spot = 'cross' | 'finding' | 'pairs' | 'oll' | 'pll';

export interface WeakSpot { spot: Spot; /** Usual time and how far that is over the target, in milliseconds. */ ms: number; over: number; why: string }

const seconds = (ms: number) => {
  const whole = Math.max(1, Math.round(ms / 1000));
  return `${whole} second${whole === 1 ? '' : 's'}`;
};
const ORDER = ['first', 'second', 'third', 'last'];

/** Where the time goes in recent solves, furthest over the target first. Empty until there are enough of them. */
export function weakSpots(reports: readonly SolveReport[], goalMs: number): WeakSpot[] {
  const recent = reports.toSorted((a, b) => (a.at < b.at ? -1 : 1)).slice(-RECENT);
  if (recent.length < ENOUGH_SOLVES) return [];
  const usual = (step: StepReport['step'], part: (s: StepReport) => number) =>
    median(recent.map(({ steps }) => steps.filter((s) => s.step === step).reduce((sum, s) => sum + part(s), 0)));
  const all = (s: StepReport) => s.seeing + s.turning;

  const finding = [0, 1, 2, 3].map((k) =>
    median(recent.map(({ steps }) => steps.filter(({ step }) => step === 'pair')[k]?.seeing ?? 0)));
  const slowest = finding.indexOf(Math.max(...finding));
  const turnsPerPair = usual('pair', (s) => s.turns) / PAIRS;

  const spot = (name: Spot, ms: number, share: number, why: string): WeakSpot => ({ spot: name, ms, over: ms - share * goalMs, why });
  const cross = usual('cross', all);
  const pairs = usual('pair', (s) => s.turning);
  const [oll, pll] = [usual('oll', all), usual('pll', all)];
  return [
    spot('finding', usual('pair', (s) => s.seeing), SHARES.f2l * SEEING, `Finding the ${ORDER[slowest]} pair costs you ${seconds(finding[slowest])}.`),
    spot('cross', cross, SHARES.cross, `Your cross takes ${seconds(cross)}.`),
    spot('pairs', pairs, SHARES.f2l * (1 - SEEING), `Your pairs take ${Math.round(turnsPerPair)} turns each.`),
    spot('pll', pll, SHARES.pll, `PLL takes you ${seconds(pll)}.`),
    spot('oll', oll, SHARES.oll, `OLL takes you ${seconds(oll)}.`),
  ].sort((a, b) => b.over - a.over);
}
