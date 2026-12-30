import { COLOUR } from '../cube/hold';
import { applyTurn, parseTurns } from '../cube/state';
import { type Piece, doing, tryThis } from './words';
import { motion, onTop } from './explain';
import {
  MOVES, type Spot, TOP, type TurnCode, crossDone, homeSpot, mergeTurns, readSpots, slotIndex, together, turnCode, turnOf, whiteUp,
} from './pieces';
import type { Way } from './ways';

/** Opening a side, whatever was done meanwhile, and closing it. The top turns before it belong to it. */
interface Part { from: Spot; to: Spot; turns: TurnCode[]; /** The place of its first turn. */ at: number }

const isTop = (code: TurnCode): boolean => Math.floor(code / 3) === TOP;

function partsOf(start: string, codes: readonly TurnCode[], slot: number): Part[] {
  const parts: Part[] = [];
  const spotOf = (state: string) => readSpots(state)[slot];
  let state = start;
  let part: Part = { from: spotOf(start), to: 0, turns: [], at: 0 };
  const make = (code: TurnCode, next: number) => {
    state = applyTurn(state, turnOf(code));
    part.turns.push(code);
    if (part.turns.every(isTop) || !crossDone(state)) return;
    parts.push({ ...part, to: spotOf(state), turns: mergeTurns(part.turns) });
    part = { from: parts.at(-1)!.to, to: 0, turns: [], at: next };
  };
  codes.forEach((code, i) => {
    const { face, quarters } = turnOf(code);
    // A half turn can close a side and open it again.
    const half = quarters === 2 && !isTop(code) && ([1, 3] as const).map((quarter) => ({ face, quarters: quarter })).find((turn) => crossDone(applyTurn(state, turn)));
    if (half) make(turnCode(half), i);
    make(half ? turnCode(half) : code, i + 1);
  });
  // Opened and closed again without anything in between is nothing.
  return parts.filter(({ turns }) => !turns.every(isTop));
}

const openingOf = ({ turns }: Part): TurnCode => turns.find((code) => !isTop(code))!;

/** What was done with the two pieces: "hiding the corner to line up its edge". Null for putting them in. */
function told(slot: number, part: Part): string | null {
  const { from, to, turns } = part;
  if (to === homeSpot(slot)) return null;
  const lined = isTop(turns[0]) ? MOVES[turns[0]][from] : from;
  const opened = MOVES[openingOf(part)][lined];
  const [corner, edge] = (['corner', 'edge'] as const).map((piece: Piece) => motion(piece, lined, opened));
  const both = corner === 'lift' && edge === 'lift';
  const meets = together(slot, to);
  if (together(slot, from)) return meets ? doing.moved() : doing.split();
  if (meets) {
    return both ? doing.lifted() : corner === 'lift' ? doing.met('corner') : edge === 'lift' ? doing.met('edge')
      : corner === 'tuck' ? doing.hidden('corner') : edge === 'tuck' ? doing.hidden('edge') : doing.swung();
  }
  const left = (['corner', 'edge'] as const).filter((piece) => onTop(piece, from) && !onTop(piece, to));
  if (left.length) return left.length === 2 ? doing.wrong() : doing.parked(left[0]);
  if (both) return doing.lifted();
  if (corner === 'lift' || edge === 'lift') return doing.out(corner === 'lift' ? 'corner' : 'edge');
  if (whiteUp(slot, from) && !whiteUp(slot, to)) return doing.tipped();
  return corner === 'tuck' ? doing.apart('corner') : edge === 'tuck' ? doing.apart('edge') : doing.round();
}

/**
 * What they did with a pair, and what to try there: "Instead of hiding the corner to line up its edge, open orange:
 * it lifts the corner straight to its edge." It's about the first thing that went another way than `way`.
 * Null if it's the same idea all along.
 */
export function insteadOf(start: string, codes: readonly TurnCode[], way: Way): string | null {
  const slot = slotIndex(way.slot);
  const theirs = partsOf(start, codes, slot);
  const taught = way.steps.map(({ turns }) => parseTurns(turns).map(turnCode));
  const better = partsOf(start, taught.flat(), slot);
  const off = better.findIndex((part, i) => part.turns.join() !== theirs[i]?.turns.join());
  if (off < 0 || !theirs[off]) return null;

  let at = 0;
  const step = way.steps.find((_, i) => { at += taught[i].length; return at > better[off].at; })!;
  const [side, other] = [better, theirs].map((parts) => COLOUR[turnOf(openingOf(parts[off])).face]);
  const [first, second] = [...new Set(theirs.slice(off).flatMap((part) => told(slot, part) ?? []))];
  if (!first) return null;
  const isSame = told(slot, better[off]) === first;
  if (isSame && side === other) return null;
  const what = isSame ? tryThis.side(side, other) : tryThis.idea(step.key, side);
  if (!what) return null;
  return isSame ? `${what}.` : `Instead of ${first}${second ? `, then ${second}` : ''}, ${way.rotation && !off ? `turn the cube, then ${what}` : what}.`;
}
