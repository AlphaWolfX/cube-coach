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

/**
 * The two halves of a slice arrive this close together: in real solves, more than half of them within 60 ms.
 * Two sides that close are one move whatever the middle did: a slice, or both sides at once.
 */
const TOGETHER_MS = 120;
/**
 * A slice made with two hands, one side after the other: in real solves the second side came up to 470 ms after the
 * first. That far apart they're one move only if `asOne` says so, because D' U in a G perm or R L' in a cross are as fast.
 */
export const SLICE_MS = 480;
/** Two quarter turns further apart than this were two separate turns, not a half turn. */
export const HALF_TURN_MS = 500;

/**
 * Groups quarter turns into moves. Nothing is grouped across `cuts`, the places where one
 * step ends and the next starts, so every move belongs to exactly one step.
 *
 * `asOne` is asked about two opposite sides that came one after the other, the turn at `first` and the next: whether
 * the middle of the cube went round with them, which makes them a slice however slowly it was made. The top and the
 * bottom are never asked about: between those two the whole cube is turned too often.
 */
export function groupMoves(
  turns: readonly Turn[], times: readonly number[], cuts: ReadonlySet<number> = new Set(), asOne: (first: number) => boolean = () => false,
): Move[] {
  const move = (from: number, to: number, grouped: readonly Turn[]): Move =>
    ({ from, to, turns: grouped, start: times[from], end: times[to - 1] });
  /** The turn at `i` and the next could be the two halves of a slice made slowly. */
  const slow = (i: number) => i + 1 < turns.length && !cuts.has(i + 1) && times[i + 1] - times[i] <= SLICE_MS
    && !'UD'.includes(turns[i].face) && slice(turns.slice(i, i + 2)) !== null;
  const fast = (i: number) => slow(i) && times[i + 1] - times[i] <= TOGETHER_MS;

  const moves: Move[] = [];
  for (let i = 0; i < turns.length;) {
    let run = i + 1;
    while (run < turns.length && !cuts.has(run) && times[run] - times[run - 1] <= TOGETHER_MS
      && (turns[run].face === turns[i].face || turns[run].face === OPPOSITE[turns[i].face])) run++;
    // A whole run first (R R L' L'), then just the next two (R L').
    let size = [run - i, 2].find((count) => i + count <= run && slice(turns.slice(i, i + count))) ?? 1;
    // Then two that came apart. If the next two came together, those are the slice, unless a fourth makes it two slices.
    if (size === 1 && slow(i) && (!fast(i + 1) || slow(i + 2)) && asOne(i)) size = 2;
    moves.push(move(i, i + size, slice(turns.slice(i, i + size)) ?? [turns[i]]));
    i += size;
  }

  const joined: Move[] = [];
  for (const next of moves) {
    const last = joined[joined.length - 1];
    if (last && !cuts.has(next.from) && next.start - last.end <= HALF_TURN_MS && sameQuarter(last.turns, next.turns)) {
      joined[joined.length - 1] = move(last.from, next.to, last.turns.map(({ face }) => ({ face, quarters: 2 })));
    } else joined.push(next);
  }
  return joined;
}

/**
 * How many turns these moves are, as they're counted everywhere: a quarter or half turn of a side is one, and so is
 * a slice or a wide turn. A half turn made as two quarter turns is one however long it took, as it is in the count
 * kept with the solve. A turn taken straight back is the two it was.
 */
export function countMoves(moves: readonly Move[]): number {
  let count = 0;
  let open: Move | null = null;
  for (const move of moves) {
    // The second half of a half turn. A third quarter turn the same way is a turn of its own.
    if (open && sameQuarter(open.turns, move.turns)) open = null;
    else {
      count++;
      open = move;
    }
  }
  return count;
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
