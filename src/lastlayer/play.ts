import { type Hold, SOLVING_HOLD, algTurns, cubeFace, readAlg } from '../cube/hold';
import { SOLVED, type Turn } from '../cube/state';
import { type Written, readChunks } from './algs';
import type { Case } from './cases';
import { follow, readyState } from './effects';
import { SIDES, f2lSolved, oriented, run, sideColours, stickers, topTurn } from './top';

/** One movement of an algorithm as it's written, such as R, U2 or M'. */
export interface Beat {
  text: string;
  /** Which chunk it's in. */
  chunk: number;
  /** What the cube reports, in cube names: two turns for a slice, none for turning the whole cube. */
  turns: Turn[];
  /** How the cube is held before and after it. */
  from: Hold;
  to: Hold;
  /** Quarter turns the cube has reported once it's done. */
  after: number;
}

const numbers = [0, 1, 2, 3];
const quarters = (turns: readonly Turn[]) => turns.reduce((sum, turn) => sum + (turn.quarters === 2 ? 2 : 1), 0);

/** An algorithm movement by movement, for playing it and for marking how far along it is. */
export function beats({ chunks }: Pick<Written, 'chunks'>, hold = SOLVING_HOLD): Beat[] {
  let from = hold;
  let after = 0;
  return chunks.flatMap(({ text }, chunk) => readAlg(text, from).map((step) => {
    const beat = { text: step.text, chunk, turns: step.turns, from, to: step.hold, after: after += quarters(step.turns) };
    from = step.hold;
    return beat;
  }));
}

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

const solves = (c: Case, state: string) =>
  (c.step === 'oll' ? f2lSolved(state) && oriented(state) : numbers.some((top) => run(state, topTurn(top)) === SOLVED));

/** An algorithm as it goes from the way its case is looked at. */
export interface Choice extends Written {
  /** What to keep to find it again: the algorithm without the top turn it may begin with here. */
  key: string;
}

/**
 * The algorithms for a case, `first` before the others, which may be one that isn't listed. A case is always
 * looked at the same way, so an algorithm that starts from another side begins with a top turn here.
 */
export function algorithms(c: Case, first?: string): Choice[] {
  const known: readonly Written[] = c.algs.filter(({ sameTurns, text }) => !sameTurns || text === first);
  const list = first ? [known.find(({ text }) => text === first) ?? readChunks(first), ...known.filter(({ text }) => text !== first)] : known;
  const start = readyState(c);
  return list.flatMap((alg) => {
    const top = numbers.find((turns) => solves(c, run(start, [...topTurn(turns), ...algTurns(alg.text, SOLVING_HOLD)])));
    return top === undefined ? [] : [{ ...afterTop(inBites(alg), top), key: alg.text }];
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
export function telling(c: Case): string[] {
  const { corners, edges } = piecesOnTop(readyState(c));
  const found = sideColours(readyState(c), SOLVING_HOLD).flatMap(([left, middle, right], i) => {
    const [first, last] = [corners[(i + 3) % 4], corners[i]];
    return [...(left === right ? [first, last] : []), ...(left === middle ? [first, edges[i]] : []), ...(middle === right ? [edges[i], last] : [])];
  });
  return ['D', ...new Set(found.length ? found : [...corners, ...edges])];
}

/** The pieces that move while it's done: the last layer, and the pairs that leave their slots. */
export function moving(alg: Written): string[] {
  const { corners, edges } = piecesOnTop(SOLVED);
  const out = new Set(follow(alg).flatMap((step) => step.out));
  const pairs = [...out].flatMap((i) => {
    const sides = [SIDES[i], SIDES[(i + 1) % 4]].map((side) => cubeFace(SOLVING_HOLD, side)).join('');
    return [`U${sides}`, sides];
  });
  return ['D', ...corners, ...edges, ...pairs];
}
