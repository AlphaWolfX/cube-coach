import type { Solve } from './solve';

/** The time that counts, in milliseconds. A DNF is worse than any time. */
export const result = ({ time, penalty }: Pick<Solve, 'time' | 'penalty'>): number =>
  penalty === 'DNF' ? Infinity : time + (penalty === '+2' ? 2_000 : 0);

/** Times are cut off to hundredths before anything is worked out from them, as in competitions. */
export const hundredths = (solve: Pick<Solve, 'time' | 'penalty'>): number => Math.floor(result(solve) / 10);

/** How many of the best, and of the worst, an average leaves out: 5%, at least one. */
export const trimmed = (size: number): number => Math.ceil(size / 20);

/** The mean of times in hundredths, rounded to hundredths (.005 goes up), in milliseconds. */
export const meanOf = (sum: number, count: number): number => Math.floor((2 * sum + count) / (2 * count)) * 10;

/** 12.34 or 1:02.34, cut off (not rounded) to hundredths, as in competitions. */
export function formatTime(ms: number | null): string {
  if (ms === null) return '–';
  if (ms === Infinity) return 'DNF';
  const hundredths = Math.floor(ms / 10);
  const minutes = Math.floor(hundredths / 6_000);
  const seconds = ((hundredths % 6_000) / 100).toFixed(2);
  return minutes ? `${minutes}:${seconds.padStart(5, '0')}` : seconds;
}
