import type { Solve } from '../solve/solve';
import { DAY_MS, dayOf } from './days';
import { type Reviewed, STEP_NAMES, type Step, type StepName, timeOf } from './steps';
import { quantile } from './usual';

/** How something has been changing lately: milliseconds, or turns. Below zero is going down. */
export interface Change {
  /** The typical value over the whole time. */
  average: number;
  /** Change per 30 days. */
  perMonth: number;
  /** The real change is within this much of `perMonth`, 19 times out of 20. */
  margin: number;
  /** The same, 99 times out of 100: for looking at several things at once. */
  wideMargin: number;
  /** Days from the first solve that counted to the last. */
  span: number;
}

export interface DayValue { /** From `dayOf`. */ day: number; value: number }

const [LAST_DAYS, MIN_DAYS, MIN_VALUES, MIN_SPAN, MAX_AGE] = [90, 8, 60, 21, 14];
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
 * The change per month over the last 90 days: a straight line through the average of each
 * day. Null if there's too little to go on. A line through every single solve would see
 * changes that aren't there, because good and bad days would each count many times over.
 */
export function changeOf(points: readonly DayValue[], now: Date): Change | null {
  const today = dayOf(now);
  const recent = points.filter(({ day }) => day > today - LAST_DAYS && day <= today);
  if (recent.length < MIN_VALUES) return null;

  const days = new Map<number, number[]>();
  const values = calm(recent.map(({ value }) => value));
  recent.forEach(({ day }, i) => {
    const list = days.get(day);
    if (list) list.push(values[i]);
    else days.set(day, [values[i]]);
  });
  const [first, last] = [Math.min(...days.keys()), Math.max(...days.keys())];
  if (days.size < MIN_DAYS || last - first < MIN_SPAN || today - last > MAX_AGE) return null;

  const averages = [...days].map(([x, list]) =>
    ({ x, y: list.reduce((a, b) => a + b, 0) / list.length, weight: list.length / (list.length + DAY_NOISE) }));
  const sum = (of: (point: (typeof averages)[number]) => number) => averages.reduce((all, point) => all + point.weight * of(point), 0);
  const [x, y] = [sum((p) => p.x) / sum(() => 1), sum((p) => p.y) / sum(() => 1)];
  const width = sum((p) => (p.x - x) ** 2);
  const slope = sum((p) => (p.x - x) * (p.y - y)) / width;
  const freedom = days.size - 2;
  const error = 30 * Math.sqrt(sum((p) => (p.y - y - slope * (p.x - x)) ** 2) / freedom / width);
  return {
    average: y, perMonth: 30 * slope, margin: stretch(1.96, freedom) * error, wideMargin: stretch(2.5758, freedom) * error, span: last - first,
  };
}

/** Solves that may be recent enough to count, with their local day. */
function lately<T>(list: readonly T[], solveOf: (item: T) => Solve, now: Date): { item: T; day: number }[] {
  const from = new Date(now.getTime() - (LAST_DAYS + 1) * DAY_MS).toISOString();
  return list.filter((item) => solveOf(item).at >= from && solveOf(item).penalty !== 'DNF')
    .map((item) => ({ item, day: dayOf(new Date(solveOf(item).at)) }));
}

/** Plain solve times, because a +2 says nothing about speed. */
export const timeChange = (solves: readonly Solve[], now: Date): Change | null =>
  changeOf(lately(solves, (solve) => solve, now).map(({ item, day }) => ({ day, value: item.time })), now);

export type StepChange = Record<'total' | 'thinking' | 'turning' | 'turns', Change | null>;
export interface StepChanges extends Record<StepName, StepChange> { /** The four steps together. */ all: StepChange }

/** Skipping OLL or PLL is luck, so those solves don't count for that step. */
export function stepChanges(reviewed: readonly Reviewed[], now: Date): StepChanges {
  const recent = lately(reviewed, ({ solve }) => solve, now);
  const change = (of: (reviewed: Reviewed) => Step): StepChange => {
    const steps = recent.map(({ item, day }) => ({ day, step: of(item) })).filter(({ step }) => timeOf(step) > 0);
    const part = (value: (step: Step) => number) => changeOf(steps.map(({ day, step }) => ({ day, value: value(step) })), now);
    return { total: part(timeOf), thinking: part((step) => step.thinking), turning: part((step) => step.turning), turns: part((step) => step.turns) };
  };
  const whole = ({ steps }: Reviewed): Step => STEP_NAMES.map((name) => steps[name]).reduce((a, b) =>
    ({ thinking: a.thinking + b.thinking, turning: a.turning + b.turning, turns: a.turns + b.turns }));
  return {
    all: change(whole),
    ...(Object.fromEntries(STEP_NAMES.map((name) => [name, change(({ steps }) => steps[name])])) as Record<StepName, StepChange>),
  };
}
