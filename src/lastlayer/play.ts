import { SOLVING_HOLD, algTurns } from '../cube/hold';
import { type Face, SOLVED } from '../cube/state';
import { type Written, readChunks } from './algs';
import type { Case } from './cases';
import { readyState } from './effects';
import { HANDLES } from './handles';
import { recognise } from './recognise';
import { CORNERS, type Quarters, SIDES, type Side, f2lSolved, oriented, run, stickers, topTurn } from './top';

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
/** The pieces an algorithm is learned in: as written by hand for the first one of a case, otherwise its own brackets. */
function bracketsOf(alg: Written, { id, algs }: Case): Written {
  if (alg.text === algs[0].text) return { ...alg, chunks: HANDLES[id].parts.map(([text]) => ({ text, name: null })) };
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
    return way ? [{ ...afterTop(bracketsOf(alg, c), way.top), key: alg.text, after: way.after }] : [];
  });
}

/** The last layer's pieces in this state by where they lie, numbered as in CORNERS and EDGES. */
function piecesOnTop(state: string, hold = SOLVING_HOLD): { corners: string[]; edges: string[] } {
  const { top, sides } = stickers(hold);
  const named = (...places: number[]) => places.map((place) => state[place]).join('');
  return {
    corners: numbers.map((i) => named(top[[8, 2, 0, 6][i]], sides[i][2], sides[(i + 1) % 4][0])),
    edges: numbers.map((i) => named(top[[7, 5, 1, 3][i]], sides[i][1])),
  };
}

/** A sticker by its piece and its colour. */
export interface Mark { piece: string; side: Face }

/** The stickers that decide which case this is, wherever the top is turned. None if its whole top does. */
export function deciding(state: string, held = SOLVING_HOLD): Mark[] {
  const reading = recognise(state, held);
  if (!('case' in reading) || !reading.case.tells) return [];
  const { case: { step, tells }, hold, ways: [{ before }] } = reading;
  const ready = run(state, topTurn(before));
  const { corners, edges } = piecesOnTop(ready, hold);
  const words = tells.split(' ');
  if (step === 'oll') return words.map((place) => ({ piece: corners[CORNERS.indexOf(place as (typeof CORNERS)[number])], side: hold.up }));
  const { sides } = stickers(hold);
  return words.flatMap(([side, ...places]) => {
    const i = SIDES.indexOf(side as Side);
    return places.map((place) => ({ piece: [corners[(i + 3) % 4], edges[i], corners[i]][+place - 1], side: ready[sides[i][+place - 1]] as Face }));
  });
}
