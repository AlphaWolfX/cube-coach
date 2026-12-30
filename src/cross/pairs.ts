import { type Hold, SOLVING_HOLD } from '../cube/hold';
import { type Pieces, type Turn, applyTurn, toPieces } from '../cube/state';
import { type Route, crossRoutes } from './coach';

/** A corner and edge that go in together, named by their two sides in cube names. */
export type Pair = 'FR' | 'FL' | 'BL' | 'BR';
/** The corner is this piece in `toPieces`, and the edge is this one plus 8. */
const PAIRS: readonly Pair[] = ['FR', 'FL', 'BL', 'BR'];

/** Solved, free to use on the yellow side, or stuck in a place where it has to come out first. */
export type PieceSpot = 'home' | 'free' | 'stuck';
export interface PairSpots { corner: PieceSpot; edge: PieceSpot }

function spotOf(slots: Pieces['cp'], turned: Pieces['co'], piece: number): PieceSpot {
  const slot = slots.indexOf(piece);
  if (slot === piece && turned[slot] === 0) return 'home';
  return slot >= 4 && slot < 8 ? 'free' : 'stuck';
}

/** Where some turns, such as a cross route, leave a pair. */
export function pairAfter(state: string, turns: readonly Turn[], pair: Pair): PairSpots {
  const { cp, co, ep, eo } = toPieces(turns.reduce(applyTurn, state));
  const piece = PAIRS.indexOf(pair);
  return { corner: spotOf(cp, co, piece), edge: spotOf(ep, eo, piece + 8) };
}

/** The easiest cross routes that leave this pair ready to solve, or as close as they get. */
export function routesForPair(state: string, pair: Pair, limit = 3, hold: Hold = SOLVING_HOLD): (Route & { pair: PairSpots })[] {
  const stuck = ({ corner, edge }: PairSpots) => Number(corner === 'stuck') + Number(edge === 'stuck');
  return crossRoutes(state, 40, hold)
    .map((route) => ({ ...route, pair: pairAfter(state, route.turns, pair) }))
    .sort((a, b) => stuck(a.pair) - stuck(b.pair) || a.effort - b.effort)
    .slice(0, limit);
}
