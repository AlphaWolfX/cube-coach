import { STEP_ORDER } from '../app/steps';
import type { Solve } from '../solve/solve';
import { formatTime, result } from '../solve/stats';
import { type StepGroup, groupOf } from '../ui';

/** How long the solver usually takes for a step, or for all four pairs. */
export const usualFor = (pace: readonly number[], group: StepGroup): number =>
  pace.reduce((sum, time, i) => (groupOf(STEP_ORDER[i]) === group ? sum + time : sum), 0);

/** 4.3 or 1:02.3, cut off like every time, for what's running and for anything short. */
export const tenths = (ms: number): string => formatTime(ms).slice(0, -1);

/** The time that counts, or DNF. */
export const resultText = (solve: Solve): string => formatTime(result(solve));
export const resultSpoken = (solve: Solve): string => `${resultText(solve)}${solve.penalty === '+2' ? ' with a penalty' : ''}`;

const midnight = (daysAgo: number) => { const day = new Date(); return new Date(day.getFullYear(), day.getMonth(), day.getDate() - daysAgo); };
/** Made once each: a list asks for dozens while it scrolls. */
const formats = new Map<string, Intl.DateTimeFormat>();
function written(at: Date, how: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(how);
  let format = formats.get(key);
  if (!format) formats.set(key, format = new Intl.DateTimeFormat(undefined, how));
  return format.format(at);
}

/** No more than it takes to know when: the time for today, otherwise the day. */
export function when(iso: string): string {
  const at = new Date(iso);
  if (at >= midnight(0)) return written(at, { hour: 'numeric', minute: '2-digit' });
  if (at >= midnight(1)) return 'Yesterday';
  const year = at.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return written(at, { day: 'numeric', month: 'short', year });
}

/** The day and the time. */
export const whenExactly = (iso: string): string =>
  written(new Date(iso), { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
