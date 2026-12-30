import { COLOUR } from '../cube/hold';
import {
  CORNER_SLOTS, EDGE_SLOTS, FACELETS, FACES, type Face, SOLVED, type Turn, applyTurn, toPieces,
} from '../cube/state';

/**
 * A pair is a corner and the edge that goes in with it. White is `U` in cube names, so
 * the four pairs belong in the slots under the white layer, named by their two side
 * faces. The layer the solver turns to line things up, yellow, is `D`.
 */
export type Slot = 'FR' | 'FL' | 'BL' | 'BR';

/** In the order of `CORNER_SLOTS` 0 to 3 and `EDGE_SLOTS` 8 to 11. */
export const SLOTS: readonly Slot[] = ['FR', 'FL', 'BL', 'BR'];

export const sidesOf = (slot: Slot): [Face, Face] => [slot[0] as Face, slot[1] as Face];
/** The pair, and the slot it belongs in: "blue-orange". */
export const pairName = (slot: Slot): string => sidesOf(slot).map((face) => COLOUR[face]).join('-');
export const slotIndex = (slot: Slot): number => SLOTS.indexOf(slot);

/** Works something out the first time it's needed, then remembers it. */
export function once<K, V>(known: Map<K, V>, key: K, make: () => V): V {
  if (!known.has(key)) known.set(key, make());
  return known.get(key)!;
}

/** One of the 18 face turns, as a number: face × 3 + quarters − 1. */
export type TurnCode = number;
export const turnCode = ({ face, quarters }: Turn): TurnCode => FACES.indexOf(face) * 3 + quarters - 1;
export const turnOf = (code: TurnCode): Turn =>
  ({ face: FACES[Math.floor(code / 3)], quarters: ((code % 3) + 1) as Turn['quarters'] });
export const undo = (code: TurnCode): TurnCode => code - (code % 3) + (2 - (code % 3));
export const TOP = FACES.indexOf('D');

/**
 * Where a pair's two pieces are, as one number: corner × 24 + edge. A corner is its place
 * (as in `CORNER_SLOTS`) × 3 + twist, an edge its place (as in `EDGE_SLOTS`) × 2 + flip.
 */
export type Spot = number;
export const SPOTS = 24 * 24;
export const cornerPlace = (spot: Spot): number => Math.floor(spot / 72);
export const edgePlace = (spot: Spot): number => Math.floor((spot % 24) / 2);
export const cornerCode = (spot: Spot): number => Math.floor(spot / 24);
export const edgeCode = (spot: Spot): number => spot % 24;
export const homeSpot = (slot: number): Spot => slot * 72 + 16 + slot * 2;

/** The slot a piece is in, or -1 when it's in the top layer. */
export const cornerSlot = (spot: Spot): number => (cornerPlace(spot) < 4 ? cornerPlace(spot) : -1);
export const edgeSlot = (spot: Spot): number => (edgePlace(spot) >= 8 ? edgePlace(spot) - 8 : -1);

/** MOVES[turn][spot]: where the two pieces are after a turn. */
export const MOVES: readonly Uint16Array[] = Array.from({ length: 18 }, (_, code) => {
  const { cp, co, ep, eo } = toPieces(applyTurn(SOLVED, turnOf(code)));
  const corners: number[] = [];
  const edges: number[] = [];
  cp.forEach((from, to) => { for (let twist = 0; twist < 3; twist++) corners[from * 3 + twist] = to * 3 + ((twist + co[to]) % 3); });
  ep.forEach((from, to) => { for (let flip = 0; flip < 2; flip++) edges[from * 2 + flip] = to * 2 + ((flip + eo[to]) % 2); });
  return Uint16Array.from({ length: SPOTS }, (_, spot) => corners[cornerCode(spot)] * 24 + edges[edgeCode(spot)]);
});

/** Where every pair's pieces are, in the order of `SLOTS`. */
export type Spots = readonly number[];

export function readSpots(state: string): Spots {
  const { cp, co, ep, eo } = toPieces(state);
  return SLOTS.map((_, slot) => {
    const corner = cp.indexOf(slot);
    const edge = ep.indexOf(slot + 8);
    return (corner * 3 + co[corner]) * 24 + edge * 2 + eo[edge];
  });
}

export const moveSpots = (spots: Spots, turns: readonly TurnCode[]): Spots =>
  spots.map((spot) => turns.reduce((at, turn) => MOVES[turn][at], spot));

export const isHome = (spots: Spots, slot: number): boolean => spots[slot] === homeSpot(slot);

const CROSS_STICKERS = EDGE_SLOTS.slice(0, 4).flat();
/** The white edges are next to their own centres. A white layer that's one turn off isn't done. */
export const crossDone = (state: string): boolean => CROSS_STICKERS.every((i) => state[i] === SOLVED[i]);

/** Joins turns of the same side, so R R is R2 and R R' is nothing. */
export function mergeTurns(turns: readonly TurnCode[]): TurnCode[] {
  const merged: TurnCode[] = [];
  for (const turn of turns) {
    const last = merged.at(-1);
    if (last === undefined || Math.floor(last / 3) !== Math.floor(turn / 3)) { merged.push(turn); continue; }
    merged.pop();
    const quarters = ((last % 3) + (turn % 3) + 2) % 4;
    if (quarters) merged.push(last - (last % 3) + quarters - 1);
  }
  return merged;
}

const faceOfFacelet = (facelet: number): Face => FACES[Math.floor(facelet / 9)];

/** Which facelet shows each of a piece's colours. The colour is given as the face it belongs to. */
export type Stickers = Partial<Record<Face, number>>;

const stickers = (slots: number[][], piece: number, place: number, turned: number): Stickers =>
  Object.fromEntries(slots[piece].map((home, k) => [SOLVED[home], slots[place][(k + turned) % slots[place].length]]));

export const cornerStickers = (slot: number, spot: Spot): Stickers =>
  stickers(CORNER_SLOTS, slot, cornerPlace(spot), cornerCode(spot) % 3);
export const edgeStickers = (slot: number, spot: Spot): Stickers =>
  stickers(EDGE_SLOTS, slot + 8, edgePlace(spot), edgeCode(spot) % 2);

/** The side a sticker is showing on. */
export const facing = (from: Stickers, colour: Face): Face => faceOfFacelet(from[colour]!);

/** The corner is on top with white facing up, so it can't go in like that. */
export const whiteUp = (slot: number, spot: Spot): boolean => facing(cornerStickers(slot, spot), 'U') === 'D';

/** The colour an edge on top shows facing up, or null when it's in a slot. */
export function showsOnTop(slot: number, spot: Spot): Face | null {
  const stickers = edgeStickers(slot, spot);
  return sidesOf(SLOTS[slot]).find((colour) => facing(stickers, colour) === 'D') ?? null;
}

/** On how many sides the two pieces show the same colour. Only means something when they touch. */
export function matchingSides(slot: number, spot: Spot): number {
  const [corner, edge] = [cornerStickers(slot, spot), edgeStickers(slot, spot)];
  return sidesOf(SLOTS[slot]).filter((colour) => facing(corner, colour) === facing(edge, colour)).length;
}

/** How the two pieces touch: with matching colours, with clashing ones, or not at all. */
export type Touch = 'match' | 'clash' | null;

function touchAt(slot: number, spot: Spot): Touch {
  const [a, b] = [cornerStickers(slot, spot), edgeStickers(slot, spot)].map((piece) => FACELETS[Object.values(piece)[0]].position);
  if (a.reduce((sum, v, axis) => sum + Math.abs(v - b[axis]), 0) !== 1) return null;
  return matchingSides(slot, spot) === 2 ? 'match' : 'clash';
}

const touches = new Map<number, Touch>();
export const touching = (slot: number, spot: Spot): Touch =>
  once(touches, slot * SPOTS + spot, () => touchAt(slot, spot));

/** Both pieces in the top layer, matching, with white to the side: one block, ready to go in. */
export const together = (slot: number, spot: Spot): boolean =>
  cornerSlot(spot) < 0 && edgeSlot(spot) < 0 && touching(slot, spot) === 'match';
