import { type Turn, parseTurns } from '../cube/state';

export type Penalty = '' | '+2' | 'DNF';

/** What lists and averages need. Kept small, because thousands are loaded at once. */
export interface Solve {
  id: string;
  /** When the first turn happened, as an ISO date. */
  at: string;
  /** Milliseconds from the first turn to the last, before any penalty. */
  time: number;
  penalty: Penalty;
  /** Turns that take a solved cube to the starting position. */
  scramble: string;
  /**
   * Turns used, counting a half turn as one: see `countTurns`. It's what there is for a solve without a recording.
   * Wherever a solve can be taken apart, `Review.turnCount` is shown instead, which counts as the hands do.
   */
  turns: number;
  /** Milliseconds between the end of the scramble and the first turn. */
  thinking: number;
  /** False if some turns never arrived, so the solve can't be replayed exactly. */
  complete: boolean;
  /** The steps in which the app showed what to turn. Left out if it didn't. */
  helped?: readonly ('cross' | 'f2l' | 'oll' | 'pll')[];
  /** Milliseconds since 1970. When two copies of a solve differ, the later one wins. */
  updatedAt: number;
  deletedAt: number | null;
}

/** Everything else, for reviewing the solve. */
export interface Recording {
  id: string;
  /** The cube before the first turn. */
  start: string;
  /** Every quarter turn as it came from the cube. */
  turns: string;
  /** Milliseconds after the first turn, one for each turn. */
  times: number[];
  /** How the cube was held: time, x, y, z, w, repeated. The last four are thousandths. */
  tilt: number[];
  cube: string;
}

/**
 * Anything else worth keeping: practice attempts, what's been learned, goals, settings.
 * `kind` says what `data` holds.
 */
export interface Note<T = unknown> {
  id: string;
  kind: string;
  at: string;
  data: T;
  updatedAt: number;
  deletedAt: number | null;
}

/** One solve as it is backed up. The recording is gone 30 days after a solve is deleted. */
export interface SolveEntry { solve: Solve; recording: Recording | null }
export interface NoteEntry { note: Note }
export type Entry = SolveEntry | NoteEntry;

/** Counts R R, or R2, as one turn. It knows no times, so a slice is two, and a turn taken straight back is none. */
export function countTurns(turns: string | readonly Turn[]): number {
  let count = 0;
  let face = '';
  let quarters = 0;
  for (const turn of typeof turns === 'string' ? parseTurns(turns) : turns) {
    if (turn.face === face) quarters += turn.quarters;
    else {
      if (quarters % 4) count++;
      face = turn.face;
      quarters = turn.quarters;
    }
  }
  return quarters % 4 ? count + 1 : count;
}
