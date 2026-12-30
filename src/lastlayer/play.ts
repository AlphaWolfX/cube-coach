import { SOLVING_HOLD, algTurns, cubeFace } from '../cube/hold';
import { SOLVED } from '../cube/state';
import { type Written, readChunks } from './algs';
import type { Case } from './cases';
import { follow, readyState } from './effects';
import { type Quarters, SIDES, f2lSolved, oriented, run, sideColours, stickers, topTurn } from './top';

const numbers = [0, 1, 2, 3] as const;

const TOPS = ['', 'U', 'U2', "U'"];
/** With these quarter turns of the top before it, joined to the one it may begin with. */
export function afterTop(alg: Written, top: number): Written {
  if (!top) return alg;
  const [first, ...rest] = alg.chunks.map(({ text }) => text);
  const own = Math.max(0, TOPS.indexOf(first));
  return readChunks([TOPS[(top + own) % 4], ...(own ? rest : [first, ...rest])].filter(Boolean).map((text) => `[${text}]`).join(' '));
}

/** Nobody has said where these fall apart, but no one learns this many turns at once. */
const LONG = 8;
const BITE = 4;
function inBites(alg: Written): Written {
  const chunks = alg.chunks.flatMap((chunk) => {
    const turns = chunk.text.split(' ');
    if (turns.length <= LONG) return [chunk];
    const count = Math.round(turns.length / BITE);
    const cut = (i: number) => Math.round((i * turns.length) / count);
    return Array.from({ length: count }, (_, i) => ({ text: turns.slice(cut(i), cut(i + 1)).join(' '), name: null }));
  });
  return { ...alg, chunks };
}

/** How far the top still has to turn after a case's algorithm. For an OLL that depends on the PLL, so it's nothing. Undefined if it wasn't solved. */
const leftOver = (c: Case, state: string): Quarters | undefined =>
  (c.step === 'oll' ? (f2lSolved(state) && oriented(state) ? 0 : undefined) : numbers.find((top) => run(state, topTurn(top)) === SOLVED));

/** An algorithm as it goes from one cube, with any turn of the top before it. */
export interface Choice extends Written {
  /** What to keep to find it again: the algorithm without the top turn it may begin with here. */
  key: string;
  /** Quarter turns of the top that are left once a PLL is done. */
  after: Quarters;
}

/**
 * The algorithms for a case, `first` before the others, which may be one that isn't listed. They go from `start`, or
 * from the way the case is looked at, so an algorithm that starts from another side begins with a top turn here.
 */
export function algorithms(c: Case, first?: string, start = readyState(c), hold = SOLVING_HOLD): Choice[] {
  const known: readonly Written[] = c.algs.filter(({ sameTurns, text }) => !sameTurns || text === first);
  const list = first ? [known.find(({ text }) => text === first) ?? readChunks(first), ...known.filter(({ text }) => text !== first)] : known;
  return list.flatMap((alg) => {
    const turns = algTurns(alg.text, hold);
    const ways = numbers.flatMap((top) => {
      const after = leftOver(c, run(start, [...topTurn(top), ...turns]));
      return after === undefined ? [] : [{ top, after }];
    });
    const way = ways.find(({ top, after }) => !top || !after) ?? ways[0];
    return way ? [{ ...afterTop(inBites(alg), way.top), key: alg.text, after: way.after }] : [];
  });
}

/** The last layer's pieces in this state by where they lie, numbered as in CORNERS and EDGES. */
function piecesOnTop(state: string): { corners: string[]; edges: string[] } {
  const { top, sides } = stickers(SOLVING_HOLD);
  const named = (...places: number[]) => places.map((place) => state[place]).join('');
  return {
    corners: numbers.map((i) => named(top[[8, 2, 0, 6][i]], sides[i][2], sides[(i + 1) % 4][0])),
    edges: numbers.map((i) => named(top[[7, 5, 1, 3][i]], sides[i][1])),
  };
}

/** The pieces to look at to know a PLL: its headlights, blocks and bars, or all of them when nothing matches. Named by their colours. */
export function telling(state: string): string[] {
  const { corners, edges } = piecesOnTop(state);
  const found = sideColours(state, SOLVING_HOLD).flatMap(([left, middle, right], i) => {
    const [first, last] = [corners[(i + 3) % 4], corners[i]];
    return [...(left === right ? [first, last] : []), ...(left === middle ? [first, edges[i]] : []), ...(middle === right ? [edges[i], last] : [])];
  });
  return ['D', ...new Set(found.length ? found : [...corners, ...edges])];
}

/** The pieces that move while it's done: the last layer, and the pairs that leave their slots. */
export function moving(alg: Written, hold = SOLVING_HOLD): string[] {
  const { corners, edges } = piecesOnTop(SOLVED);
  const out = new Set(follow(alg).flatMap((step) => step.out));
  const pairs = [...out].flatMap((i) => {
    const sides = [SIDES[i], SIDES[(i + 1) % 4]].map((side) => cubeFace(hold, side)).join('');
    return [`U${sides}`, sides];
  });
  return ['D', ...corners, ...edges, ...pairs];
}
