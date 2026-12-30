import { EDGE_SLOTS, FACES, type Face, SOLVED, type Turn, applyTurn, formatTurns } from '../cube/state';

/**
 * A cross is only four edges, so the coach works on where those four are.
 * Everything in this folder uses cube names: white is U, however the cube is held.
 */

/**
 * A white edge, named by its other colour: R is white-red. In this order they
 * are pieces 0 to 3 in `toPieces`, and go clockwise around the white side.
 */
export type CrossEdge = 'R' | 'F' | 'L' | 'B';
export const CROSS_EDGES: readonly CrossEdge[] = ['R', 'F', 'L', 'B'];

/** Where an edge is: its slot in `EDGE_SLOTS` times 2, plus 1 if it's flipped. */
export type Spot = number;
/** The spots of white-red, white-green, white-orange and white-blue. */
export type Cross = readonly [Spot, Spot, Spot, Spot];
export const SPOTS = 24;
export const SOLVED_CROSS: Cross = [0, 2, 4, 6];

/** A turn as a small number: three for each face, in the order of `FACES`. */
export type Code = number;
export const TURNS: readonly Turn[] = FACES.flatMap((face) =>
  ([1, 2, 3] as const).map((quarters): Turn => ({ face, quarters })));
export const codeOf = ({ face, quarters }: Turn): Code => FACES.indexOf(face) * 3 + quarters - 1;
export const faceOf = (code: Code): Face => TURNS[code].face;
export const quartersOf = (code: Code): number => TURNS[code].quarters;
export const isSide = (code: Code): boolean => faceOf(code) !== 'U' && faceOf(code) !== 'D';
/** R and L are on one axis, and so on. Turns on one axis can be done in either order. */
export const axisOf = (code: Code): number => Math.floor(code / 3) % 3;
export const codesText = (codes: readonly Code[]): string => formatTurns(codes.map((code) => TURNS[code]));

/** The cross on a cube. */
export function readCross(state: string): Cross {
  const cross = [-1, -1, -1, -1];
  EDGE_SLOTS.forEach(([first, second], slot) => {
    const flipped = state[second] === 'U';
    if (!flipped && state[first] !== 'U') return;
    const edge = CROSS_EDGES.indexOf(state[flipped ? first : second] as CrossEdge);
    if (edge >= 0) cross[edge] = slot * 2 + (flipped ? 1 : 0);
  });
  if (cross.includes(-1)) throw new Error('This cube has no complete set of white edges');
  return cross as unknown as Cross;
}

/** MOVES[code][spot]: where each turn takes an edge. Worked out by turning a marked cube. */
export const MOVES: readonly Uint8Array[] = TURNS.map((turn) => {
  const to = new Uint8Array(SPOTS);
  for (let spot = 0; spot < SPOTS; spot++) {
    const [first, second] = EDGE_SLOTS[spot >> 1];
    const marked = [...'.'.repeat(SOLVED.length)];
    marked[spot % 2 ? second : first] = 'U';
    marked[spot % 2 ? first : second] = 'x';
    const after = applyTurn(marked.join(''), turn);
    const slot = EDGE_SLOTS.findIndex(([a]) => after[a] !== '.');
    to[spot] = slot * 2 + (after[EDGE_SLOTS[slot][1]] === 'U' ? 1 : 0);
  }
  return to;
});

export const turnCross = (cross: Cross, code: Code): Cross => {
  const to = MOVES[code];
  return [to[cross[0]], to[cross[1]], to[cross[2]], to[cross[3]]];
};
export const turnAll = (cross: Cross, codes: readonly Code[]): Cross => codes.reduce(turnCross, cross);
export const sameCross = (a: Cross, b: Cross): boolean => a.every((spot, edge) => spot === b[edge]);
