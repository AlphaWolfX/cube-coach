import type { StepTotals } from '../review';
import type { Solve } from '../solve/solve';
import { DAY_MS, dayOf, hasDate } from './days';
import { type Reviewed, STEP_NAMES, type StepName, timeOf } from './steps';
import { quantile } from './usual';

/** How the last two weeks differ from some time before: milliseconds, or turns. */
export interface Change {
  /** The average over the last two weeks. */
  now: number;
  /** How much higher that is than before. Below zero is down. */
  by: number;
  /** The real difference is within this much of `by`, 19 times out of 20. */
  margin: number;
  /** The same, 199 times out of 200: for looking at many things at once. */
  wideMargin: number;
  /** How many days ago it's compared with, on average. */
  ago: number;
}

/** Compared with about a month ago, and with about two. Null if there's too little to go on. */
export interface Changes { month: Change | null; twoMonths: Change | null }

export interface DayValue { /** From `dayOf`. */ day: number; value: number }

/** Days ago, first to last. */
const [LATELY, MONTH_AGO, TWO_MONTHS_AGO] = [[0, 13], [20, 41], [46, 76]] as const;
/** Older solves than this make no difference to any change. A little more than it takes, for the clocks. */
export const TREND_DAYS = TWO_MONTHS_AGO[1] + 2;
const [MIN_DAYS, MIN_VALUES] = [4, 20];
/** A day's solves rise and fall together, so 100 solves in a day don't say much more than 30. */
const DAY_NOISE = 15;

/** How many standard errors a range needs with few days: Student's t, from the normal value `z`. */
export const stretch = (z: number, freedom: number): number => z + (z ** 3 + z) / (4 * freedom)
  + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * freedom ** 2)
  + (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * freedom ** 3);

/** Holds outliers, such as a pop or a phone call, to where the ordinary values end. */
function calm(values: number[]): number[] {
  const middleOf = (list: number[]) => quantile(list.sort((a, b) => a - b), 0.5);
  const middle = middleOf([...values]);
  const reach = 3 * 1.4826 * middleOf(values.map((value) => Math.abs(value - middle)));
  return reach ? values.map((value) => Math.min(middle + reach, Math.max(middle - reach, value))) : values;
}

/**
 * Compares the days around now with those around a month and two months ago, going by the
 * average of each day: good and bad days would otherwise count many times over. A line
 * through everything can't say this, because progress is rarely a straight line: it still
 * goes down for someone who stopped improving weeks ago.
 */
export function changesOf(points: readonly DayValue[], now: Date): Changes {
  const today = dayOf(now);
  const recent = points.filter(({ day }) => day <= today && day >= today - TWO_MONTHS_AGO[1]);
  const values = calm(recent.map(({ value }) => value));
  const days = new Map<number, number[]>();
  recent.forEach(({ day }, i) => {
    const list = days.get(today - day);
    if (list) list.push(values[i]);
    else days.set(today - day, [values[i]]);
  });

  // How much days differ within one stretch tells how much stretches differ by chance.
  let [squares, freedom] = [0, 0];
  const averageOf = ([from, to]: readonly [number, number]) => {
    const inside = [...days].filter(([ago]) => ago >= from && ago <= to).map(([ago, list]) =>
      ({ ago, value: list.reduce((a, b) => a + b, 0) / list.length, weight: list.length / (list.length + DAY_NOISE), count: list.length }));
    const sum = (of: (day: (typeof inside)[number]) => number) => inside.reduce((all, day) => all + of(day), 0);
    if (inside.length < MIN_DAYS || sum(({ count }) => count) < MIN_VALUES) return null;
    const weight = sum((day) => day.weight);
    const value = sum((day) => day.weight * day.value) / weight;
    squares += sum((day) => day.weight * (day.value - value) ** 2);
    freedom += inside.length - 1;
    return { value, weight, ago: sum((day) => day.weight * day.ago) / weight };
  };
  const [lately, ...before] = [LATELY, MONTH_AGO, TWO_MONTHS_AGO].map(averageOf);
  const [month, twoMonths] = before.map((then): Change | null => {
    if (!lately || !then) return null;
    const error = Math.sqrt(squares / freedom * (1 / lately.weight + 1 / then.weight));
    return {
      now: lately.value, by: lately.value - then.value, ago: then.ago,
      margin: stretch(1.96, freedom) * error, wideMargin: stretch(2.807, freedom) * error,
    };
  });
  return { month, twoMonths };
}

/** Solves that may be recent enough to count, with their local day. */
function lately<T>(list: readonly T[], solveOf: (item: T) => Solve, now: Date): { item: T; day: number }[] {
  const from = new Date(now.getTime() - TREND_DAYS * DAY_MS).toISOString();
  return list.filter((item) => solveOf(item).at >= from && solveOf(item).penalty !== 'DNF' && hasDate(solveOf(item)))
    .map((item) => ({ item, day: dayOf(new Date(solveOf(item).at)) }));
}

/** Plain solve times, because a +2 says nothing about speed. */
export const timeChanges = (solves: readonly Solve[], now: Date): Changes =>
  changesOf(lately(solves, (solve) => solve, now).map(({ item, day }) => ({ day, value: item.time })), now);

export type StepChanges = Record<'total' | 'thinking' | 'turning' | 'turns', Changes>;

/** Skipping OLL or PLL is luck, so those solves don't count for that step. */
export function stepChanges(reviewed: readonly Reviewed[], now: Date): Record<StepName, StepChanges> {
  const recent = lately(reviewed, ({ solve }) => solve, now);
  return Object.fromEntries(STEP_NAMES.map((name) => {
    const steps = recent.map(({ item, day }) => ({ day, step: item.steps[name] })).filter(({ step }) => timeOf(step) > 0);
    const part = (of: (step: StepTotals) => number) => changesOf(steps.map(({ day, step }) => ({ day, value: of(step) })), now);
    return [name, { total: part(timeOf), thinking: part((step) => step.thinking), turning: part((step) => step.turning), turns: part((step) => step.turns) }];
  })) as Record<StepName, StepChanges>;
}
