import { STEP_ORDER } from '../app/steps';
import type { Solve } from '../solve/solve';
import { average, formatTime, result } from '../solve/stats';
import { type StepGroup, groupOf } from '../ui';

/** How long the solver usually takes for a step, or for all four pairs. */
export const usualFor = (pace: readonly number[], group: StepGroup): number =>
  pace.reduce((sum, time, i) => (groupOf(STEP_ORDER[i]) === group ? sum + time : sum), 0);

/** Seconds with one decimal, for a step or anything as short. */
export const tenths = (ms: number): string => (ms / 1_000).toFixed(1);

/** Averages of these sizes, for those there are enough solves for. */
export const averages = (solves: readonly Solve[], sizes: readonly number[]): { name: string; value: string }[] => sizes.flatMap((size) => {
  const value = average(solves, size);
  return value === null ? [] : [{ name: `Average of ${size}`, value: formatTime(value) }];
});

/** The time that counts, or DNF. */
export const resultText = (solve: Solve): string => formatTime(result(solve));
export const resultSpoken = (solve: Solve): string => `${resultText(solve)}${solve.penalty === '+2' ? ' with a penalty' : ''}`;

const midnight = (daysAgo: number) => { const day = new Date(); return new Date(day.getFullYear(), day.getMonth(), day.getDate() - daysAgo); };
const clock = (at: Date) => at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** No more than it takes to know when: the time for today, otherwise the day. */
export function when(iso: string): string {
  const at = new Date(iso);
  if (at >= midnight(0)) return clock(at);
  if (at >= midnight(1)) return 'Yesterday';
  const year = at.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year });
}

/** The day and the time. */
export const whenExactly = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
