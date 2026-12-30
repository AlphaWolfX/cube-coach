import { OPPOSITE } from '../cube/hold';
import type { Turn } from '../cube/state';
import type { Span } from './split';

/**
 * One thing the hands did: a quarter or half turn of one side, or of two opposite sides at
 * once (a slice). In cube names.
 */
export interface Move extends Span {
  turns: readonly Turn[];
  /** When its first quarter turn arrived, and its last. A turn arrives as it ends. */
  start: number;
  end: number;
}

/** Turning the yellow side changes nothing in the last layer but where it points, so it's a way to look at it. */
export const turnsYellowOnly = ({ turns }: Move): boolean => turns.length === 1 && turns[0].face === 'D';

/** The two halves of a slice arrive this close together. To be checked against real solves. */
const TOGETHER_MS = 120;
/** Two quarter turns further apart than this were two separate turns, not a half turn. */
const HALF_TURN_MS = 500;

/**
 * Groups quarter turns into moves. Nothing is grouped across `cuts`, the places where one
 * step ends and the next starts, so every move belongs to exactly one step.
 */
export function groupMoves(turns: readonly Turn[], times: readonly number[], cuts: readonly number[] = []): Move[] {
  const cut = new Set(cuts);
  const move = (from: number, to: number, grouped: readonly Turn[]): Move =>
    ({ from, to, turns: grouped, start: times[from], end: times[to - 1] });

  const moves: Move[] = [];
  for (let i = 0; i < turns.length;) {
    let run = i + 1;
    while (run < turns.length && !cut.has(run) && times[run] - times[run - 1] <= TOGETHER_MS
      && (turns[run].face === turns[i].face || turns[run].face === OPPOSITE[turns[i].face])) run++;
    // A whole run first (R R L' L'), then just the next two (R L').
    const size = [run - i, 2].find((count) => i + count <= run && slice(turns.slice(i, i + count))) ?? 1;
    moves.push(move(i, i + size, slice(turns.slice(i, i + size)) ?? [turns[i]]));
    i += size;
  }

  const joined: Move[] = [];
  for (const next of moves) {
    const last = joined[joined.length - 1];
    if (last && !cut.has(next.from) && next.start - last.end <= HALF_TURN_MS && sameQuarter(last.turns, next.turns)) {
      joined[joined.length - 1] = move(last.from, next.to, last.turns.map(({ face }) => ({ face, quarters: 2 })));
    } else joined.push(next);
  }
  return joined;
}

/** Opposite sides turned the same way through the air, which is a slice; null if these aren't. */
function slice(turns: readonly Turn[]): Turn[] | null {
  const [{ face }] = turns;
  const quarters = (of: string) => turns.reduce((sum, turn) => sum + (turn.face === of ? turn.quarters : 0), 0) % 4;
  const [near, far] = [quarters(face), quarters(OPPOSITE[face])];
  if (!near || (near + far) % 4) return null;
  return [{ face, quarters: near as Turn['quarters'] }, { face: OPPOSITE[face], quarters: far as Turn['quarters'] }];
}

const sameQuarter = (a: readonly Turn[], b: readonly Turn[]) =>
  a.length === b.length && a.every(({ face, quarters }) => quarters !== 2
    && b.some((turn) => turn.face === face && turn.quarters === quarters));
