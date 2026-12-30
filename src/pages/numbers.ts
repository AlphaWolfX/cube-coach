import type { Solve } from '../solve/solve';
import { average, formatTime } from '../solve/stats';

/** Averages of these sizes, for those there are enough solves for. */
export const averages = (solves: readonly Solve[], sizes: readonly number[]): { name: string; value: string }[] => sizes.flatMap((size) => {
  const value = average(solves, size);
  return value === null ? [] : [{ name: `Average of ${size}`, value: formatTime(value) }];
});

const midnight = (daysAgo: number) => { const day = new Date(); return new Date(day.getFullYear(), day.getMonth(), day.getDate() - daysAgo); };

/** No more than it takes to know when: the time for today, the date for longer ago. */
export function when(iso: string): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (at >= midnight(0)) return time;
  if (at >= midnight(1)) return `Yesterday, ${time}`;
  if (at.getFullYear() === new Date().getFullYear()) return at.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
