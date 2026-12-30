import { type Move, turnsYellowOnly } from './moves';

/** How this solver turns when nothing is in the way, worked out from the solve itself. */
export interface Pace {
  /** The usual time from one move to the next. */
  beat: number;
  /** A gap longer than this is a pause. */
  limit: number;
}

/** For a solve too short to tell. */
const USUAL_BEAT_MS = 400;
/** Even fast hands need this much before it looks like stopping. */
const SHORTEST_PAUSE_MS = 450;

/**
 * `cuts` are the places where a new step or look starts: the wait there says nothing about the
 * hands. Nearly all the other gaps are plain turning, however slow, so the middle one is typical.
 */
export function paceOf(moves: readonly Move[], cuts: ReadonlySet<number>): Pace {
  const gaps = moves.slice(1).flatMap((move, i) => (cuts.has(move.from) ? [] : [move.start - moves[i].end])).sort((a, b) => a - b);
  const beat = gaps.length ? gaps[(gaps.length - 1) >> 1] : USUAL_BEAT_MS;
  return { beat, limit: Math.max(SHORTEST_PAUSE_MS, 2.5 * beat) };
}

export interface Pause { /** When the last move before it ended. */ at: number; length: number }

/** `thinking`, the pauses and `turning` add up to the time from `start` to `end`. Milliseconds. */
export interface Timing {
  start: number;
  end: number;
  /** Before the first turn, and after yellow turns that come before anything else: those are a way to look. */
  thinking: number;
  pauses: Pause[];
  turning: number;
  /** A half turn or a slice counts as one. */
  turns: number;
  /** While turning, so without the thinking and pauses. */
  turnsPerSecond: number;
}

/** `moves` are those between `start` and `end`. `looking` is false for the cross, where a yellow turn is as good as any other. */
export function timeMoves(moves: readonly Move[], start: number, end: number, { beat, limit }: Pace, looking: boolean): Timing {
  const pauses: Pause[] = [];
  let thinking = 0;
  let opening = true;
  let before = start;
  const stopped = (length: number) => {
    if (looking && opening) thinking += length;
    else pauses.push({ at: before, length });
  };
  moves.forEach((move, i) => {
    const gap = move.start - before;
    if (i === 0) thinking = Math.max(0, gap - beat);
    else if (gap > limit) stopped(gap - beat);
    opening &&= turnsYellowOnly(move);
    before = move.end;
  });
  // Only a solve that was given up goes on after its last turn.
  if (!moves.length) thinking = end - start;
  else if (end - before > limit) stopped(end - before);
  return timing(start, end, thinking, pauses, moves.length);
}

/** Stretches that follow straight on from each other, as one. */
export const joinTimings = (parts: readonly Timing[]): Timing => timing(
  parts[0].start, parts[parts.length - 1].end, parts.reduce((sum, { thinking }) => sum + thinking, 0),
  parts.flatMap(({ pauses }) => pauses), parts.reduce((sum, { turns }) => sum + turns, 0),
);

function timing(start: number, end: number, thinking: number, pauses: Pause[], turns: number): Timing {
  const turning = end - start - thinking - total(pauses);
  return { start, end, thinking, pauses, turning, turns, turnsPerSecond: turning > 0 ? (turns * 1_000) / turning : 0 };
}

export const total = (pauses: readonly Pause[]): number => pauses.reduce((sum, { length }) => sum + length, 0);
