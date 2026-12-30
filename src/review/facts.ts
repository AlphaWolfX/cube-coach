import { COLOUR, type Hold, cubeFace } from '../cube/hold';
import { CORNER_SLOTS, EDGE_SLOTS, SOLVED, type Face, applyTurn, isSolved, toPieces } from '../cube/state';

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

/** Where the stickers of a piece are. */
function placesOf(state: string, faces: readonly Face[]): number[] {
  const slots = faces.length === 3 ? CORNER_SLOTS : EDGE_SLOTS;
  const stickers = slots.find((slot) => faces.every((face) => slot.some((i) => state[i] === face)))!;
  return faces.map((face) => stickers.find((i) => state[i] === face)!);
}

/**
 * Which piece of a pair stayed exactly where it was through all these states while it could be
 * seen: on top, in front or on the right in one of these holds. Null if neither did.
 */
export function plainToSee(states: readonly string[], holds: readonly Hold[], slot: Slot): 'corner' | 'edge' | 'pieces' | null {
  const seen = new Set(holds.flatMap((hold) => (['U', 'F', 'R'] as const).map((side) => cubeFace(hold, side))));
  const plain = (faces: readonly Face[]) => {
    const places = placesOf(states[0], faces);
    return places.some((i) => seen.has(SOLVED[i] as Face)) && states.every((state) => placesOf(state, faces).join() === places.join());
  };
  const [corner, edge] = [plain(['U', ...SLOT_FACES[slot]]), plain(SLOT_FACES[slot])];
  return corner && edge ? 'pieces' : corner ? 'corner' : edge ? 'edge' : null;
}

/** The same for every cube with the same PLL, whichever way its last layer is turned. Only for cubes with nothing else left. */
export function pllCase(state: string): string {
  const { cp, ep } = toPieces(state);
  // The four yellow corners and edges are numbered round the layer, so turning it adds the same to each.
  const layer = [cp, ep].map((pieces) => pieces.slice(4, 8).map((piece) => piece - 4));
  const turned = [0, 1, 2, 3].flatMap((before) => [0, 1, 2, 3].map((after) =>
    layer.map((pieces) => pieces.map((_, i) => (pieces[(i + before) % 4] + after) % 4).join('')).join(' ')));
  return turned.sort()[0];
}

/** How a pair is said in a sentence. */
export const pairName = (slot: Slot): string => `the ${SLOT_FACES[slot].map((face) => COLOUR[face]).join('-')} pair`;
