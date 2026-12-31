import type { Averages, Size } from './averages';
import type { StepTotals } from '../review';
import { type Reviewed, STEP_NAMES, type StepName, timeOf } from './steps';

/** The middle value, and the range that the middle half falls in. Milliseconds. */
export interface Usual { middle: number; low: number; high: number }

/** The value a share of the way through a sorted list, between two neighbours if need be. */
export function quantile(sorted: ArrayLike<number>, share: number): number {
  const place = (sorted.length - 1) * share;
  const [low, high] = [sorted[Math.floor(place)], sorted[Math.ceil(place)]];
  return low === high ? low : low + (high - low) * (place % 1);
}

/** Null under five values, because that says too little. */
export function usualOf(values: readonly number[]): Usual | null {
  if (values.length < 5) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return { middle: quantile(sorted, 0.5), low: quantile(sorted, 0.25), high: quantile(sorted, 0.75) };
}

const RECENT = 25;

/** What was usual just before a solve: the 25 before it, or before the next one if left out. */
export const usualTime = (averages: Averages, before = averages.solves.length): Usual | null =>
  usualOf(Array.from({ length: Math.min(RECENT, before) }, (_, i) => averages.at(1, before - 1 - i)!));

export interface UsualSteps extends Record<StepName, Usual> { /** In the order they're solved. */ pairs: Usual[] }

/** How long each step usually takes, for example to pace the step ring. Null under five solves. */
export function usualSteps(reviewed: readonly Reviewed[]): UsualSteps | null {
  const recent = reviewed.slice(-RECENT);
  if (recent.length < 5) return null;
  const steps = STEP_NAMES.map((name) => [name, usualOf(recent.map(({ steps }) => timeOf(steps[name])))!]);
  const pairs = [0, 1, 2, 3].map((pair) => usualOf(recent.map(({ steps }) => (steps.pairs[pair] ? timeOf(steps.pairs[pair]) : 0)))!);
  return { ...(Object.fromEntries(steps) as Record<StepName, Usual>), pairs };
}

/** What goes into each step of an average solve. */
export interface StepAverages extends Record<StepName, StepTotals> {
  /** In the order they're solved. */
  pairs: StepTotals[];
  /** How many there were in how many solves, and what one costs on average. Null if there were none. */
  mistakes: { count: number; solves: number; cost: number } | null;
  /** How often the whole cube is turned between and inside the pairs of a solve, among those of them a gyro saw. Null under five of those. */
  rotations: { each: number; solves: number } | null;
}

/** As many as the longest average that says what a solver is worth now. */
export const LATEST = 50;

/** What the latest solves took on average, step by step. Skipped steps count as nothing, so the four and the mistakes add up to a whole solve. Null under five. */
export function stepAverages(reviewed: readonly Reviewed[], last = LATEST): StepAverages | null {
  const latest = reviewed.slice(-last);
  if (latest.length < 5) return null;
  const average = (of: (one: Reviewed) => StepTotals | undefined): StepTotals => {
    const sum = { thinking: 0, turning: 0, turns: 0 };
    for (const one of latest) {
      const step = of(one);
      if (!step) continue;
      sum.thinking += step.thinking;
      sum.turning += step.turning;
      sum.turns += step.turns;
    }
    return { thinking: sum.thinking / latest.length, turning: sum.turning / latest.length, turns: sum.turns / latest.length };
  };
  const steps = STEP_NAMES.map((name) => [name, average(({ steps }) => steps[name])]);
  const mistakes = latest.flatMap((one) => one.steps.mistakes.map(timeOf));
  const turned = latest.flatMap((one) => one.steps.f2l.rotations ?? []);
  return {
    rotations: turned.length < 5 ? null : { each: turned.reduce((sum, count) => sum + count, 0) / turned.length, solves: turned.length },
    ...(Object.fromEntries(steps) as Record<StepName, StepTotals>), pairs: [0, 1, 2, 3].map((i) => average(({ steps }) => steps.pairs[i])),
    mistakes: mistakes.length ? { count: mistakes.length, solves: latest.length, cost: mistakes.reduce((sum, time) => sum + time, 0) / mistakes.length } : null,
  };
}

/** How many of the latest solves `level` goes by. */
export const levelSize = (averages: Averages): Size | undefined =>
  ([50, 12, 5] satisfies Size[]).find((size) => (averages.at(size) ?? Infinity) < Infinity);

/** The longest average there is, up to 50 solves: what this solver is worth right now. */
export function level(averages: Averages): number | null {
  const size = levelSize(averages);
  return size ? averages.at(size) : null;
}

/** The next goal: a multiple of five seconds, at least a second away. Null if there's none left. */
export const nextTarget = (level: number): number | null => (level < 6_000 ? null : Math.floor((level - 1_000) / 5_000) * 5_000);

/** How many of the latest solves already beat a time. */
export function beaten(averages: Averages, target: number, last: number): number {
  const { length } = averages.solves;
  let count = 0;
  for (let i = Math.max(0, length - last); i < length; i++) if (averages.at(1, i)! < target) count++;
  return count;
}

export interface StepAim { /** Average time to get to. */ time: number; /** Where most of it is to be won, if one of the two clearly has more in it. */ mostly: 'looking' | 'turning' | null }
/** This much of what's to be won, and it's mostly that. */
const MOSTLY = 0.6;
/** Closer than this, there's nothing to say. */
const THERE_MS = 100;

/** Under this many solves, a good quarter of them says little about what there is to win. */
const ENOUGH = 20;

/** What to get one step to, and how, going by the solver's own good solves. `target`: what it may take. Null if it's there already, or under five solves. */
export function stepAim(reviewed: readonly Reviewed[], name: StepName, target: number): StepAim | null {
  const recent = reviewed.slice(-LATEST);
  const steps = stepAverages(recent);
  if (!steps || timeOf(steps[name]) - target < THERE_MS) return null;
  if (recent.length < ENOUGH) return { time: target, mostly: null };
  const toWin = (part: 'thinking' | 'turning') =>
    Math.max(0, steps[name][part] - quantile(recent.map((one) => one.steps[name][part]).sort((a, b) => a - b), 0.25));
  const [looking, turning] = [toWin('thinking'), toWin('turning')];
  const share = looking / (looking + turning || 1);
  return { time: target, mostly: share >= MOSTLY ? 'looking' : share <= 1 - MOSTLY ? 'turning' : null };
}
