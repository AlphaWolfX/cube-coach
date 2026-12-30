import { heldFace } from '../cube/hold';
import { CORNER_SLOTS, EDGE_SLOTS, FACES, type Face } from '../cube/state';
import {
  MOVES, SLOTS, SPOTS, type Slot, type Spot, TOP, cornerPlace, cornerSlot, cornerStickers, crossDone, edgePlace,
  edgeSlot, edgeStickers, facing, homeSpot, once, readSpots, slotIndex,
} from './pieces';
import { facingSlot, statusOf } from './read';
import { INSERTS } from './search';

/** How many times a slot has to be opened: 1, 2 or 3. */
export type Level = 1 | 2 | 3;

/** One of the 41 ways a pair can lie when neither piece is in another pair's slot. */
export interface PairCase {
  /**
   * The same for all four slots, and safe to store: where the corner is and white faces,
   * then where the edge is and which colour shows on its side, seen with the slot at the
   * front right. "top-right/back-f": corner on top with white to the right, edge at the
   * back showing the front colour.
   */
  id: string;
  level: Level;
}

/** A piece is in another pair's slot. There are many of these, so they share one id. */
export const ELSEWHERE = 'elsewhere';

const DIRECTION: Partial<Record<Face, string>> = { U: 'up', F: 'front', R: 'right', B: 'back', L: 'left' };

/** The same position with the top turned each way. */
export const topTurned = (spot: Spot): Spot[] => [spot, ...[0, 1, 2].map((q) => MOVES[TOP * 3 + q][spot])];

const facesOf = (facelets: readonly number[]): Face[] => facelets.map((i) => FACES[Math.floor(i / 9)]);

function idOf(slot: number, spot: Spot): string {
  const status = statusOf(slot, spot);
  if (status === 'solved' || status === 'elsewhere') return status;
  const view = facingSlot(SLOTS[slot]);
  const cornerOnTop = cornerSlot(spot) < 0;
  const edgeOnTop = edgeSlot(spot) < 0;
  const isAt = (facelets: readonly number[], ...held: Face[]) =>
    held.every((face) => facesOf(facelets).some((side) => heldFace(view, side) === face));
  // Turn the top until the corner is above its slot, or the edge at the front if only it is on top.
  const seen = topTurned(spot).find((at) => (cornerOnTop ? isAt(CORNER_SLOTS[cornerPlace(at)], 'F', 'R')
    : !edgeOnTop || isAt(EDGE_SLOTS[edgePlace(at)], 'F')))!;

  const white = heldFace(view, facing(cornerStickers(slot, seen), 'U'));
  const corner = cornerOnTop ? `top-${DIRECTION[white]}` : white === 'D' ? 'in' : `in-${DIRECTION[white]}`;
  const stickers = edgeStickers(slot, seen);
  const colours = Object.keys(stickers) as Face[];
  if (!edgeOnTop) return `${corner}/${colours.every((colour) => facing(stickers, colour) === colour) ? 'in' : 'in-flipped'}`;
  const side = colours.find((colour) => facing(stickers, colour) !== 'D')!;
  const shows = side === view.front ? 'f' : 'r';
  return `${corner}/${cornerOnTop ? DIRECTION[heldFace(view, facing(stickers, side))] : 'top'}-${shows}`;
}

/** Which case a pair is: one of `pairCases`, "elsewhere" or "solved". Null while the cross isn't done. */
export const caseOf = (state: string, slot: Slot): string | null =>
  (crossDone(state) ? idOf(slotIndex(slot), readSpots(state)[slotIndex(slot)]) : null);

/** Every position of each case for a slot, with the top turned any way. */
const caseSpots = new Map<number, Map<string, Spot[]>>();
export const spotsByCase = (slot: number): Map<string, Spot[]> => once(caseSpots, slot, () => {
  const byCase = new Map<string, Spot[]>();
  for (let spot = 0; spot < SPOTS; spot++) {
    if (edgePlace(spot) >= 4 && spot !== homeSpot(slot)) once(byCase, idOf(slot, spot), () => []).push(spot);
  }
  return byCase;
});

/** Counts openings back from the solved slot, using only that slot. */
function levels(slot: number): Map<Spot, number> {
  const inserts = INSERTS.filter((insert) => insert.slot === slot);
  const level = new Map([[homeSpot(slot), 0]]);
  for (let round = 1; round <= 3; round++) {
    for (let spot = 0; spot < SPOTS; spot++) {
      if (level.has(spot) || edgePlace(spot) < 4) continue;
      if (topTurned(spot).some((at) => inserts.some(({ to }) => level.get(to[at]) === round - 1))) level.set(spot, round);
    }
  }
  return level;
}

let known: readonly PairCase[] | null = null;

/** The 41 cases, easiest first. Worked out the first time they're asked for. */
export function pairCases(): readonly PairCase[] {
  if (known) return known;
  const level = levels(0);
  known = [...spotsByCase(0)].filter(([id]) => id !== ELSEWHERE)
    .map(([id, spots]): PairCase => ({ id, level: level.get(spots[0]) as Level }))
    .sort((a, b) => a.level - b.level || (a.id < b.id ? -1 : 1));
  return known;
}
