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

/**
 * Competition average of the latest `size` solves, newest first. Null if there aren't
 * enough solves. For every average of every solve, see `Averages` in src/progress.
 */
export function average(solves: readonly Solve[], size: number): number | null {
  if (solves.length < size) return null;
  const results = solves.slice(0, size).map(hundredths).sort((a, b) => a - b);
  const kept = results.slice(trimmed(size), size - trimmed(size));
  return meanOf(kept.reduce((a, b) => a + b, 0), kept.length);
}

export const best = (solves: readonly Solve[]): number | null =>
  solves.length ? Math.min(...solves.map(result)) : null;

/** 12.34 or 1:02.34, cut off (not rounded) to hundredths, as in competitions. */
export function formatTime(ms: number | null): string {
  if (ms === null) return '–';
  if (ms === Infinity) return 'DNF';
  const hundredths = Math.floor(ms / 10);
  const minutes = Math.floor(hundredths / 6_000);
  const seconds = ((hundredths % 6_000) / 100).toFixed(2);
  return minutes ? `${minutes}:${seconds.padStart(5, '0')}` : seconds;
}

export const formatResult = (solve: Solve): string =>
  solve.penalty === 'DNF' ? `DNF (${formatTime(solve.time)})` : formatTime(result(solve)) + (solve.penalty ? '+' : '');
