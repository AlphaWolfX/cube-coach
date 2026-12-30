import type { SolveReport } from './types';

/** When each step was finished, in the order they were: the cross, each pair, OLL, PLL. */
export interface Run { id: string; time: number; ends: readonly number[] }

export const runOf = ({ id, time, steps }: SolveReport): Run => ({ id, time, ends: steps.map(({ end }) => end) });

const RECENT = 50;

/**
 * Who to race. `fair` is a recent solve that's beaten about one time in four, so there's
 * something to win. The best is often a lucky one, far ahead of everything else.
 */
export function rival(solves: readonly SolveReport[], who: 'fair' | 'best'): Run | null {
  const recent = who === 'best' ? solves : solves.toSorted((a, b) => (a.at < b.at ? 1 : -1)).slice(0, RECENT);
  const byTime = recent.toSorted((a, b) => a.time - b.time);
  const chosen = byTime[who === 'best' ? 0 : Math.floor(byTime.length / 4)];
  return chosen ? runOf(chosen) : null;
}

/** Compares the solve being done now with an earlier one, each time a step is finished. */
export class Race {
  /** Milliseconds ahead (below zero) or behind at each step finished so far. */
  readonly gaps: number[] = [];

  constructor(readonly rival: Run) {}

  /**
   * A step was finished for the first time. Pairs count in the order they were solved, whichever
   * they were. Returns the gap, or null if this step was already finished: inserting a pair breaks
   * the cross for a moment, and that doesn't count.
   */
  reach(step: number, at: number): number | null {
    if (step < this.gaps.length) return null;
    // Two steps can end on one turn, and a step may be skipped.
    while (this.gaps.length <= step) this.gaps.push(at - (this.rival.ends[this.gaps.length] ?? this.rival.time));
    return this.gaps[step];
  }

  finish(time: number): number { return time - this.rival.time; }
}

/** Such as −0.8 or +1.2. */
export function gapText(ms: number): string {
  const tenths = Math.round(ms / 100) / 10;
  return tenths === 0 ? '0.0' : `${tenths < 0 ? '−' : '+'}${Math.abs(tenths).toFixed(1)}`;
}
