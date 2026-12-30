import { COLOUR } from '../cube/hold';
import { CORNER_SLOTS, EDGE_SLOTS, SOLVED, type Face, applyTurn, isSolved } from '../cube/state';

/** The place of a corner and edge that are solved together, named by its two colours. */
export type Slot = 'red-green' | 'green-orange' | 'orange-blue' | 'blue-red';

const SLOT_FACES: Record<Slot, readonly [Face, Face]> = {
  'red-green': ['R', 'F'], 'green-orange': ['F', 'L'], 'orange-blue': ['L', 'B'], 'blue-red': ['B', 'R'],
};
export const SLOTS = Object.keys(SLOT_FACES) as Slot[];
/** The two sides a pair sits between, in cube names. */
export const slotFaces = (slot: Slot): readonly [Face, Face] => SLOT_FACES[slot];

const facesOf = (stickers: readonly number[]) => stickers.map((i) => SOLVED[i] as Face);
const pieceAt = (slots: readonly (readonly number[])[], faces: readonly Face[]) =>
  slots.find((stickers) => faces.length === stickers.length && faces.every((face) => facesOf(stickers).includes(face)))!;

const WHITE_EDGES = EDGE_SLOTS.filter((stickers) => facesOf(stickers).includes('U')).flat();
const PAIRS = SLOTS.map((slot) => [...pieceAt(CORNER_SLOTS, ['U', ...SLOT_FACES[slot]]), ...pieceAt(EDGE_SLOTS, SLOT_FACES[slot])]);
const YELLOW_EDGES = EDGE_SLOTS.flat().filter((i) => SOLVED[i] === 'D');
const YELLOW_CORNERS = CORNER_SLOTS.filter((stickers) => facesOf(stickers).includes('D')).flat();
const YELLOW = [...SOLVED].flatMap((colour, i) => (colour === 'D' ? [i] : []));

const home = (state: string, stickers: readonly number[]) => stickers.every((i) => state[i] === SOLVED[i]);
const isYellow = (state: string) => (i: number) => state[i] === 'D';

/** What is already right on a cube, as far as the steps of a solve go. */
export interface Facts {
  /** All four white edges are home. */
  cross: boolean;
  /** Which pairs are home, whatever the cross looks like. */
  pairs: readonly boolean[];
  /** The cross and all four pairs are home. */
  twoLayers: boolean;
  /** Yellow edges that face the yellow side. */
  yellowEdges: number;
  /** Two layers done and the whole yellow side yellow. */
  yellowDone: boolean;
  /** Yellow done, and its corners in the right order, though the layer may still need a turn. */
  cornersDone: boolean;
  /** Clockwise yellow quarter turns that would solve the cube; null if it takes more than that. */
  yellowTurnsLeft: number | null;
}

export function factsOf(state: string): Facts {
  const cross = home(state, WHITE_EDGES);
  const pairs = PAIRS.map((stickers) => home(state, stickers));
  const twoLayers = cross && pairs.every(Boolean);
  const yellowDone = twoLayers && YELLOW.every(isYellow(state));
  let cornersDone = false;
  let yellowTurnsLeft: number | null = null;
  if (yellowDone) {
    let turned = state;
    for (let quarters = 0; quarters < 4; quarters++) {
      cornersDone ||= home(turned, YELLOW_CORNERS);
      if (isSolved(turned)) yellowTurnsLeft = quarters;
      turned = applyTurn(turned, { face: 'D', quarters: 1 });
    }
  }
  return {
    cross, pairs, twoLayers, yellowEdges: YELLOW_EDGES.filter(isYellow(state)).length, yellowDone, cornersDone, yellowTurnsLeft,
  };
}

/** Where a piece is and how it's turned, as the places of its stickers. */
function placeOf(state: string, faces: readonly Face[]): string {
  const slots = faces.length === 3 ? CORNER_SLOTS : EDGE_SLOTS;
  const stickers = slots.find((slot) => faces.every((face) => slot.some((i) => state[i] === face)))!;
  return faces.map((face) => stickers.find((i) => state[i] === face)).join();
}

/** Which pieces of a pair stayed exactly where they were through all these states. */
export function stillPieces(states: readonly string[], slot: Slot): { corner: boolean; edge: boolean } {
  const still = (faces: readonly Face[]) => states.every((state) => placeOf(state, faces) === placeOf(states[0], faces));
  return { corner: still(['U', ...SLOT_FACES[slot]]), edge: still(SLOT_FACES[slot]) };
}

/** How a pair is said in a sentence. */
export const pairName = (slot: Slot): string => `the ${SLOT_FACES[slot].map((face) => COLOUR[face]).join('-')} pair`;
