import { type Hold, SOLVING_HOLD, cubeFace, readAlg } from '../cube/hold';
import { FACELETS, NORMALS, SOLVED, applyTurn, invertTurn } from '../cube/state';
import { type Alg, type Chunk, turnsOf } from './algs';
import type { Case } from './cases';
import { CORNERS, EDGES, run, sideColours, yellows } from './top';

/** Loops of places, numbered as in CORNERS and EDGES. [a, b, c] means a goes to b, b to c and c to a. */
export interface Swaps { corners: number[][]; edges: number[][] }

function loops(goesTo: readonly number[]): number[][] {
  const seen = new Set<number>();
  return goesTo.flatMap((_, start) => {
    const loop: number[] = [];
    for (let at = start; !seen.has(at); at = goesTo[at]) {
      seen.add(at);
      loop.push(at);
    }
    return loop.length > 1 ? [loop] : [];
  });
}

/** Where a PLL algorithm sends each piece, leaving out a turn of the whole top layer if that says it more simply. For arrows. */
export function swaps(alg: Alg): Swaps {
  const sides = sideColours(run(SOLVED, turnsOf(alg)), SOLVING_HOLD);
  const from = { corners: sides.map((side) => side[2]), edges: sides.map((side) => side[1]) };
  const options = [0, 1, 2, 3].map((turned) => {
    const goesTo = (list: number[]) => list.map((_, piece) => (list.indexOf(piece) + turned) % 4);
    return { corners: loops(goesTo(from.corners)), edges: loops(goesTo(from.edges)) };
  });
  // For G that's what really happens: the headlights stay, the other corners swap, and all the edges go round.
  const size = ({ corners, edges }: Swaps) => [...corners, ...edges].flat().length;
  return options.reduce((best, option) => (size(option) < size(best) ? option : best));
}

/** The state a case has when its first algorithm is ready to go. */
export const readyState = (c: Case, alg: Alg = c.algs[0]): string =>
  run(SOLVED, turnsOf(alg).reverse().map(invertTurn));

/** OLL corners and edges that aren't yellow on top, numbered as in CORNERS and EDGES. */
export function misturned(c: Case): [corners: number[], edges: number[]] {
  const top = yellows(readyState(c), SOLVING_HOLD);
  const missing = (places: number[]) => places.flatMap((sticker, place) => (top[sticker] === 'Y' ? [] : [place]));
  return [missing([8, 2, 0, 6]), missing([7, 5, 1, 3])];
}

const list = (items: readonly string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
/** "Left and right", not "right and left". */
const inOrder = (names: readonly string[]) => ['front', 'back', 'left', 'right'].filter((name) => names.includes(name));

function swapText(loop: readonly number[], names: readonly string[], kind: string): string {
  if (loop.length === 4) return `sends all four ${kind}s round`;
  const [a, b, c] = loop.map((place) => names[place]);
  if (c) return `moves three ${kind}s round: ${a} to ${b} to ${c}`;
  // Two corners next to each other share a word: "the two right corners".
  const shared = kind === 'corner' && a.split('-').find((word) => b.split('-').includes(word));
  return `swaps the ${shared ? `two ${shared}` : list(kind === 'edge' ? inOrder([a, b]) : [a, b])} ${kind}s`;
}

const sentence = (parts: readonly string[]) => {
  const text = parts.filter(Boolean).join(', and ').replaceAll(', and swaps ', ', and ');
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
};

/** What the algorithm does to the pieces, in one sentence. */
export function does(c: Case): string {
  if (c.step === 'oll') {
    const [corners, edges] = misturned(c);
    return sentence([
      edges.length === 4 ? 'flips all four edges' : edges.length ? `flips the ${list(inOrder(edges.map((e) => EDGES[e])))} edges` : '',
      corners.length ? `twists ${['', '', 'two', 'three', 'four'][corners.length]} corners` : '',
    ]);
  }
  const { corners, edges } = swaps(c.algs[0]);
  return sentence([...corners.map((loop) => swapText(loop, CORNERS, 'corner')), ...edges.map((loop) => swapText(loop, EDGES, 'edge'))]);
}

const place = (v: readonly number[], n: readonly number[]) => [...v, ...n].map((x) => x + 0).join();
const FACELET_AT = new Map(FACELETS.map((f, i) => [place(f.position, f.normal), i]));

/** For each held position, in the order of a state, the cube's own facelet there. */
export function heldFacelets(hold: Hold): number[] {
  const [right, up, front] = (['R', 'U', 'F'] as const).map((side) => NORMALS[cubeFace(hold, side)]);
  const turn = ([x, y, z]: readonly number[]) => [0, 1, 2].map((i) => x * right[i] + y * up[i] + z * front[i]);
  return FACELETS.map((f) => FACELET_AT.get(place(turn(f.position), turn(f.normal)))!);
}

/** The pairs of the first two layers, by the corner they sit in, as facelets seen from the usual hold. */
export const PAIRS = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, z]) => FACELETS.flatMap(({ position }, i) =>
  (position[0] === x && position[2] === z && position[1] < 1 ? [heldFacelets(SOLVING_HOLD)[i]] : [])));

export interface Step { chunk: Chunk; /** Pairs that are out of place once this chunk is done, numbered as in CORNERS. */ out: number[] }

/** Follows the first two layers' pairs through an algorithm, chunk by chunk, as the solver sees them move. */
export function follow(alg: Pick<Alg, 'chunks'>): Step[] {
  let state = SOLVED;
  let hold = SOLVING_HOLD;
  // Only turning the whole cube moves the solver's view. After r or M the pairs really have moved.
  let view = SOLVING_HOLD;
  return alg.chunks.map((chunk) => {
    for (const step of readAlg(chunk.text, hold)) {
      state = step.turns.reduce(applyTurn, state);
      hold = step.hold;
      if (/^[xyz]/.test(step.text)) view = readAlg(step.text, view)[0].hold;
    }
    const now = heldFacelets(hold);
    const home = heldFacelets(view);
    const out = PAIRS.flatMap((pair, i) => (pair.every((f) => state[now[home.indexOf(f)]] === SOLVED[f]) ? [] : [i]));
    return { chunk, out };
  });
}
