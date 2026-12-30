import type { Hold } from '../cube/hold';
import { OPPOSITE, cubeFace, heldFace, rotateHold } from '../cube/hold';
import { CORNER_SLOTS, EDGE_SLOTS, FACES, type Face, SOLVED } from '../cube/state';
import {
  MOVES, SLOTS, type Slot, type Spot, type Spots, type Stickers, TOP, cornerPlace, cornerSlot, cornerStickers,
  crossDone, edgePlace, edgeSlot, edgeStickers, facing, homeSpot, pairName, readSpots, sidesOf, slotIndex,
  together, touching,
} from './pieces';
import { INSERTS } from './search';

/**
 * - `together`: one block on top, matching. It only has to go in.
 * - `ready`: on top, not touching, and one insert away.
 * - `clashing`: on top and touching, but the colours don't match.
 * - `apart`: on top, anywhere else.
 * - `stuck`: one or both are in their own slot, but not solved.
 * - `elsewhere`: one or both are in another pair's slot.
 */
export type PairStatus = 'solved' | 'together' | 'ready' | 'clashing' | 'apart' | 'stuck' | 'elsewhere';

export interface PieceRead {
  /** Which letters of the state are this piece, for lighting it up. */
  facelets: number[];
  at: Slot | 'top';
  /** Which side each of its colours is showing on, all in cube names. */
  colours: Partial<Record<Face, Face>>;
}

export interface PairRead {
  slot: Slot;
  /** "green-orange" */
  name: string;
  status: PairStatus;
  corner: PieceRead;
  edge: PieceRead;
}

function readPiece(stickers: Stickers, slot: number): PieceRead {
  const colours = Object.fromEntries(Object.keys(stickers).map((colour) => [colour, facing(stickers, colour as Face)]));
  return { facelets: Object.values(stickers), at: slot < 0 ? 'top' : SLOTS[slot], colours };
}

const oneInsertAway = (slot: number, spot: Spot): boolean =>
  [spot, ...[0, 1, 2].map((q) => MOVES[TOP * 3 + q][spot])].some((at) =>
    INSERTS.some((insert) => insert.slot === slot && insert.to[at] === homeSpot(slot)));

export function statusOf(slot: number, spot: Spot): PairStatus {
  if (spot === homeSpot(slot)) return 'solved';
  const slots = [cornerSlot(spot), edgeSlot(spot)];
  if (slots.some((at) => at >= 0 && at !== slot)) return 'elsewhere';
  if (slots.includes(slot)) return 'stuck';
  if (together(slot, spot)) return 'together';
  if (touching(slot, spot)) return 'clashing';
  return oneInsertAway(slot, spot) ? 'ready' : 'apart';
}

export function readPair(spots: Spots, slot: number): PairRead {
  const spot = spots[slot];
  return {
    slot: SLOTS[slot],
    name: pairName(SLOTS[slot]),
    status: statusOf(slot, spot),
    corner: readPiece(cornerStickers(slot, spot), cornerSlot(spot)),
    edge: readPiece(edgeStickers(slot, spot), edgeSlot(spot)),
  };
}

/** All four pairs, or null while the white cross isn't done. A white layer one turn off isn't done. */
export function readPairs(state: string): PairRead[] | null {
  if (!crossDone(state)) return null;
  const spots = readSpots(state);
  return SLOTS.map((_, slot) => readPair(spots, slot));
}

/** True when the cross and this pair are both solved. Asked after every turn, so it only looks at their stickers. */
export const pairSolved = (state: string, slot: Slot): boolean => {
  const at = slotIndex(slot);
  return crossDone(state) && [...CORNER_SLOTS[at], ...EDGE_SLOTS[at + 8]].every((i) => state[i] === SOLVED[i]);
};

/**
 * The same hold, tilted back so yellow is up. Pairs are taught that way round, and the cube
 * is often tipped towards the eyes for a look.
 */
export function upright(hold: Hold): Hold {
  switch (heldFace(hold, 'D')) {
    case 'F': return rotateHold(hold, 'x', 1);
    case 'B': return rotateHold(hold, 'x', 3);
    case 'L': return rotateHold(hold, 'z', 1);
    case 'R': return rotateHold(hold, 'z', 3);
    case 'D': return rotateHold(hold, 'z', 2);
    default: return hold;
  }
}

/** Is this slot at the back, away from the solver? */
export const isBack = (slot: Slot, hold: Hold): boolean => sidesOf(slot).includes(OPPOSITE[hold.front]);

const facesAt = (facelets: readonly number[]): Face[] => facelets.map((i) => FACES[Math.floor(i / 9)]);

/** Where a place is while the cube is held with yellow up: "on top, back left". */
function placeWords(facelets: readonly number[], hold: Hold): string {
  const held = facesAt(facelets).map((face) => heldFace(hold, face));
  const words = [held.includes('F') ? 'front' : held.includes('B') ? 'back' : '', held.includes('L') ? 'left' : held.includes('R') ? 'right' : '']
    .filter(Boolean);
  if (!held.includes('U')) return `in the ${words.join(' ')} slot`;
  if (words.length === 2) return `on top, ${words.join(' ')}`;
  return `on top, ${words[0] === 'front' || words[0] === 'back' ? `at the ${words[0]}` : `on the ${words[0]}`}`;
}

export const cornerWords = (spot: Spot, hold: Hold): string => placeWords(CORNER_SLOTS[cornerPlace(spot)], hold);
export const edgeWords = (spot: Spot, hold: Hold): string => placeWords(EDGE_SLOTS[edgePlace(spot)], hold);

/** The hold, with yellow up, that puts this slot at the front right. */
export function facingSlot(slot: Slot): Hold {
  const sides = sidesOf(slot);
  const front = sides.find((side) => cubeFace({ up: 'D', front: side }, 'R') === sides.find((other) => other !== side))!;
  return { up: 'D', front };
}
