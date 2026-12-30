import type { StepKind } from './split';

/**
 * How a solve usually divides, as shares of its time. PLL includes lining up the last layer.
 *
 * This is the average of five published splits for solvers between 60 and 20 seconds:
 * SolveMyCube, CuberPal, one unsigned guide and two Speedsolving forum members. The shares
 * hardly change with level, so one set does for all. They're coaching figures read from search
 * results, not measurements, so treat them as a guide.
 */
export const SHARES = { cross: 0.12, pairs: 0.54, oll: 0.16, pll: 0.18 } as const;

/** What the four pairs, or any other step, would take in a solve of `time`. */
export const targetFor = (kind: StepKind, time: number, pairsWorkedOn = 4): number =>
  Math.round(time * (kind === 'pair' ? SHARES.pairs / Math.max(1, pairsWorkedOn) : SHARES[kind]));

export type Against = 'ahead' | 'even' | 'behind';

/** Half a second, or a tenth of the target, is too little to mean anything. */
export function against(time: number, target: number): Against {
  const close = Math.max(500, target / 10);
  return time < target - close ? 'ahead' : time > target + close ? 'behind' : 'even';
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
