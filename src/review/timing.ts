import { type Move, turnsYellowOnly } from './moves';

/** How this solver turns when nothing is in the way, worked out from the solve itself. */
export interface Pace {
  /** The usual time from one move to the next. */
  beat: number;
  /** A gap longer than this is a pause. */
  limit: number;
}

/** Gaps this long never say anything about how fast the hands are. */
const NOT_TURNING_MS = 1_000;
/** For a solve too short to tell. */
const USUAL_BEAT_MS = 400;

export function paceOf(moves: readonly Move[]): Pace {
  const gaps = moves.slice(1).map((move, i) => move.start - moves[i].end).filter((gap) => gap <= NOT_TURNING_MS).sort((a, b) => a - b);
  const beat = gaps.length ? gaps[gaps.length >> 1] : USUAL_BEAT_MS;
  return { beat, limit: Math.min(1_000, Math.max(450, 2.5 * beat)) };
}

export interface Pause { /** When the last move before it ended. */ at: number; length: number }

/** `thinking`, the pauses and `turning` add up to the time from `start` to `end`. Milliseconds. */
export interface Timing {
  start: number;
  end: number;
  /** Before the first turn; in OLL and PLL also between the yellow turns that come before the algorithm. */
  thinking: number;
  pauses: Pause[];
  turning: number;
  /** A half turn or a slice counts as one. */
  turns: number;
  /** While turning, so without the thinking and pauses. */
  turnsPerSecond: number;
}

/** `moves` are those between `start` and `end`. Someone `looking` often turns the yellow side to see the rest of it. */
export function timeMoves(moves: readonly Move[], start: number, end: number, { beat, limit }: Pace, looking = false): Timing {
  const pauses: Pause[] = [];
  let thinking = 0;
  let opening = true;
  let before = start;
  moves.forEach((move, i) => {
    const gap = move.start - before;
    const extra = Math.max(0, gap - beat);
    if (i === 0) thinking = extra;
    else if (gap > limit) {
      if (looking && opening) thinking += extra;
      else pauses.push({ at: before, length: extra });
    }
    opening &&= turnsYellowOnly(move);
    before = move.end;
  });
  const turning = end - start - thinking - total(pauses);
  return {
    start, end, thinking, pauses, turning, turns: moves.length,
    turnsPerSecond: turning > 0 ? (moves.length * 1_000) / turning : 0,
  };
}

export const total = (pauses: readonly Pause[]): number => pauses.reduce((sum, { length }) => sum + length, 0);
