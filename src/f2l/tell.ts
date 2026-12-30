import { COLOUR } from '../cube/hold';
import { type Turn, parseTurns } from '../cube/state';
import { motion, onTop } from './explain';
import { MOVES, SLOTS, type Slot, type Spot, TOP, cornerPlace, homeSpot, readSpots, sidesOf, slotIndex, together, touching, turnCode } from './pieces';
import type { Way } from './ways';
import { type Piece, other, telling } from './words';

const PIECES: readonly Piece[] = ['corner', 'edge'];
/** The places in the top layer, straight above the slots. */
const ABOVE = 4;

const isTop = (turn: Turn) => Math.floor(turnCode(turn) / 3) === TOP;
const which = (before: Spot, after: Spot, what: string) => PIECES.filter((piece) => motion(piece, before, after) === what);

/** What every single turn of a way is for, by what the two pieces really do: for each step, a short sentence for each of its turns. */
export function tellTurns(state: string, { slot, steps }: Pick<Way, 'slot' | 'steps'>): string[][] {
  const index = slotIndex(slot);
  let spot = readSpots(state)[index];
  /** How far each side is from where it belongs. */
  const open = new Map<string, number>();
  const all = steps.flatMap(({ turns }) => parseTurns(turns));
  let at = 0;
  return steps.map(({ turns }) => parseTurns(turns).map((turn) => {
    const before = spot;
    spot = MOVES[turnCode(turn)][spot];
    const next = all[++at];
    if (isTop(turn)) return topTurn(index, before, spot, next, [...open.values()].some((quarters) => quarters));
    const now = ((open.get(turn.face) ?? 0) + turn.quarters) % 4;
    open.set(turn.face, now);
    return sideTurn(slot, COLOUR[turn.face], before, spot, now !== 0, sidesOf(slot).includes(turn.face));
  }));
}

function topTurn(index: number, before: Spot, after: Spot, next: Turn | undefined, isOpen: boolean): string {
  const moved = which(before, after, 'swing');
  const matches = touching(index, after) === 'match';
  if (!moved.length) return telling.under();
  const then = next && MOVES[turnCode(next)][after];
  if (then === homeSpot(index)) return telling.overGap();
  if (matches && touching(index, before) !== 'match') return moved.length === 1 ? telling.toPartner(moved[0]) : telling.meet();
  if (isOpen) return moved.length === 1 ? telling.across(moved[0]) : telling.aside();
  if (together(index, after)) return telling.clear();
  const hides = then === undefined ? [] : which(after, then, 'tuck');
  if (hides.length === 1 && moved.includes(hides[0])) return telling.toHide(hides[0], COLOUR[next!.face]);
  if (moved.length === 1) return telling.outOfTheWay(moved[0]);
  return cornerPlace(after) === index + ABOVE ? telling.aboveSlot() : telling.lineUp();
}

function sideTurn(slot: Slot, side: string, before: Spot, after: Spot, opens: boolean, isOwn: boolean): string {
  const index = SLOTS.indexOf(slot);
  const verb = opens ? 'Open' : 'Close';
  if (after === homeSpot(index)) return telling.home(verb, side);
  const [up, down, [swung]] = [which(before, after, 'lift'), which(before, after, 'tuck'), which(before, after, 'swing')];
  const matches = touching(index, after) === 'match';
  const isNew = matches && touching(index, before) !== 'match';
  if (up.length === 2) return telling.bothUp(verb, side, matches);
  if (up.length && down.length) return telling.trade(verb, side, up[0]);
  if (up.length) return telling.up(verb, side, up[0], isNew);
  if (down.length === 2) return telling.bothDown(verb, side);
  if (down.length) return telling.down(verb, side, down[0], onTop(other(down[0]), after) ? other(down[0]) : null);
  return swung ? telling.swings(verb, side, isNew) : telling.gap(verb, side, opens && isOwn);
}
