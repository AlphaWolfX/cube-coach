/**
 * Cube state as 54 facelets in Kociemba order (U, R, F, D, L, B; nine each).
 *
 * Moves are not hand-typed tables: every facelet has a position and a facing
 * direction, and a turn rotates the ones in that layer. The 3D view uses the
 * same geometry, so the picture and the state cannot disagree.
 */
export type Face = 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
export type Vec = readonly [number, number, number];

export const FACES: readonly Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];
export const SOLVED = FACES.map((f) => f.repeat(9)).join('');

/** x points right (R), y up (U), z towards you (F). */
export const NORMALS: Record<Face, Vec> = {
  U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1],
};

export interface Facelet { position: Vec; normal: Vec }

/** Where each of the 54 facelets sits on the cube. */
export const FACELETS: readonly Facelet[] = FACES.flatMap((face) =>
  Array.from({ length: 9 }, (_, i): Facelet => {
    const row = Math.floor(i / 3) - 1;
    const col = (i % 3) - 1;
    const position: Record<Face, Vec> = {
      U: [col, 1, row], R: [1, -row, -col], F: [col, -row, 1],
      D: [col, -1, -row], L: [-1, -row, col], B: [-col, -row, -1],
    };
    return { position: position[face], normal: NORMALS[face] };
  }),
);

const key = (p: Vec, n: Vec) => [...p, ...n].map((v) => v + 0).join();
const INDEX = new Map(FACELETS.map((f, i) => [key(f.position, f.normal), i]));

/** Quarter turn clockwise as seen looking at `face`. */
function rotate(v: Vec, face: Face): Vec {
  const [x, y, z] = v;
  switch (face) {
    case 'U': return [-z, y, x];
    case 'D': return [z, y, -x];
    case 'R': return [x, z, -y];
    case 'L': return [x, -z, y];
    case 'F': return [y, -x, z];
    case 'B': return [-y, x, z];
  }
}

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** For each face: SOURCE[face][i] is the facelet that lands on i after one clockwise turn. */
const SOURCE = Object.fromEntries(FACES.map((face) => {
  const source = FACELETS.map((_, i) => i);
  FACELETS.forEach((f, i) => {
    if (dot(f.position, NORMALS[face]) !== 1) return;
    source[INDEX.get(key(rotate(f.position, face), rotate(f.normal, face)))!] = i;
  });
  return [face, source];
})) as Record<Face, number[]>;

export interface Turn { face: Face; /** Clockwise quarter turns: 1, 2 or 3. */ quarters: 1 | 2 | 3 }
/** A turn to show. `middle`: it's the layer between this side and the one opposite that turns, the same way as this side would. `wide`: that layer turns along with this side. */
export interface NextTurn extends Turn { middle?: boolean; wide?: boolean }

export function parseTurn(text: string): Turn {
  const match = /^([URFDLB])(2|')?$/.exec(text);
  if (!match) throw new Error(`Not a face turn: "${text}"`);
  return { face: match[1] as Face, quarters: match[2] === '2' ? 2 : match[2] ? 3 : 1 };
}

export const parseTurns = (text: string): Turn[] => text.trim().split(/\s+/).filter(Boolean).map(parseTurn);

export function applyTurn(state: string, { face, quarters }: Turn): string {
  let next = state;
  for (let q = 0; q < quarters; q++) next = SOURCE[face].map((from) => next[from]).join('');
  return next;
}

export const applyTurns = (state: string, text: string): string => parseTurns(text).reduce(applyTurn, state);

/** The sides around each one, clockwise. */
const AROUND: Record<Face, string> = { U: 'FLBR', D: 'FRBL', F: 'URDL', B: 'ULDR', R: 'FUBD', L: 'UFDB' };
/** Where a turn takes a place, such as UF, named by its sides in the same order. It takes none that isn't on that side. */
export const placeAfter = (place: string, { face, quarters }: { face: Face; quarters: number }): string => (!place.includes(face) ? place
  : [...place].map((side) => (side === face ? side : AROUND[face][(AROUND[face].indexOf(side) + quarters) % 4])).join(''));
/** Where a piece is: the side that each of its own shows on, in the order it's named in. */
export function placeOf(state: string, piece: string): string {
  const slot = [...CORNER_SLOTS, ...EDGE_SLOTS].find((places) => places.length === piece.length && places.every((i) => piece.includes(state[i])))!;
  return [...piece].map((side) => FACES[Math.floor(slot.find((i) => state[i] === side)! / 9)]).join('');
}

export const isSolved = (state: string): boolean => state === SOLVED;

/** Piece view of a state: which piece is in each slot, and how it is twisted or flipped. */
export interface Pieces { cp: number[]; co: number[]; ep: number[]; eo: number[] }

/** Facelets of each slot, starting from its U/D (or, for middle-layer edges, F/B) sticker. */
export const CORNER_SLOTS = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
export const EDGE_SLOTS = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];

function readSlots(state: string, slots: number[][]): { perm: number[]; orient: number[] } {
  const perm: number[] = [];
  const orient: number[] = [];
  for (const slot of slots) {
    const colours = slot.map((i) => state[i]);
    let found = false;
    for (let p = 0; p < slots.length && !found; p++) {
      const home = slots[p].map((i) => SOLVED[i]);
      for (let o = 0; o < slot.length && !found; o++) {
        if (home.every((c, k) => colours[(k + o) % slot.length] === c)) {
          perm.push(p);
          orient.push(o);
          found = true;
        }
      }
    }
    if (!found) throw new Error(`No such piece: ${colours.join('')}`);
  }
  return { perm, orient };
}

export function toPieces(state: string): Pieces {
  const corners = readSlots(state, CORNER_SLOTS);
  const edges = readSlots(state, EDGE_SLOTS);
  return { cp: corners.perm, co: corners.orient, ep: edges.perm, eo: edges.orient };
}

export function fromPieces({ cp, co, ep, eo }: Pieces): string {
  const state = [...SOLVED];
  const place = (slots: number[][], perm: number[], orient: number[]) => slots.forEach((slot, s) => {
    slots[perm[s]].forEach((home, k) => { state[slot[(k + orient[s]) % slot.length]] = SOLVED[home]; });
  });
  place(CORNER_SLOTS, cp, co);
  place(EDGE_SLOTS, ep, eo);
  return state.join('');
}

export const formatTurn = ({ face, quarters }: Turn): string => face + ['', '2', "'"][quarters - 1];
export const formatTurns = (turns: readonly Turn[]): string => turns.map(formatTurn).join(' ');

export const invertTurn = ({ face, quarters }: Turn): Turn => ({ face, quarters: (4 - quarters) as Turn['quarters'] });
export const invertTurns = (text: string): string => formatTurns(parseTurns(text).reverse().map(invertTurn));
