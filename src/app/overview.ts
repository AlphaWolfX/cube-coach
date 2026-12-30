import { Averages, type Remark, type Reviewed, type TimeChart, hasDate, timeChart, whatChanged } from '../progress';
import type { Solve } from '../solve/solve';
import { type Pace, pace } from '../training';

export interface OverviewWish {
  /** Every solve that counts. */
  solves: readonly Solve[];
  /** At least those of the last `TREND_DAYS`. */
  reviewed: readonly Reviewed[];
  /** What they average now and what they want to, in milliseconds. */
  average: number;
  goal: number;
  /** How many of the latest solves the chart shows. */
  last: number;
  now: Date;
}

/** What the Progress page takes a while to work out. */
export interface Overview {
  chart: TimeChart | null;
  /** What changed most, if anything really did. */
  changed: Remark | null;
  /** How soon the goal is likely to be reached. */
  pace: Pace;
}

export function overview({ solves, reviewed, average, goal, last, now }: OverviewWish): Overview {
  const averages = new Averages(solves);
  return {
    chart: timeChart(averages, { last, goal }),
    changed: whatChanged(averages, reviewed, now),
    pace: pace(solves.filter((solve) => solve.penalty !== 'DNF' && hasDate(solve)), average, goal, now),
  };
}
