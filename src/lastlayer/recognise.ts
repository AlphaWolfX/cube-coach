import { type Hold, SOLVING_HOLD, rotateHold } from '../cube/hold';
import { type Face, SOLVED, type Turn, invertTurn } from '../cube/state';
import { type Alg, turnsOf } from './algs';
import { type Case, OLL, PLL } from './cases';
import { FRONTS, type Quarters, f2lSolved, oriented, run, sideColours, topTurn, yellowUp, yellows } from './top';
import { core } from './turns';

/** One way to do a case: turn the top, do the algorithm, turn the top. All as the cube is held now. */
export interface Way { alg: Alg; before: Quarters; /** 0 for OLL, because it depends on the PLL. */ after: Quarters }

export type Reading =
  /** The first two layers aren't done. */
  | { step: 'f2l' }
  /** Only the top layer is left to turn: 0 when the cube is solved. */
  | { step: 'done'; turn: Quarters }
  | {
    step: 'oll' | 'pll';
    case: Case;
    /** The best way for each of the case's algorithms, in the same order. */
    ways: Way[];
    /** Hold this side in front and the first algorithm needs no top turn before it. */
    front: Face;
    hold: Hold;
  };

const QUARTERS: readonly Quarters[] = [0, 1, 2, 3];
const undo = (turns: readonly Turn[]) => [...turns].reverse().map(invertTurn);
/** Fewer top turns is better, and at the end rather than before the algorithm. */
const bother = ({ before, after }: Way) => (before ? 3 : 0) + (after ? 2 : 0);

type Known = { case: Case; ways: Way[] };
const pllKey = (state: string, hold: Hold) => sideColours(state, hold).flat().join('');

/** Every picture of the top layer that can come up, found by undoing each algorithm from each angle. */
function buildPictures(): Map<string, Known> {
  const pictures = new Map<string, Known>();
  for (const c of [...OLL, ...PLL]) {
    const afters = c.step === 'pll' ? QUARTERS : [0 as const];
    c.algs.forEach((alg, n) => {
      const undone = undo(turnsOf(alg));
      for (const after of afters) {
        const ready = run(run(SOLVED, topTurn(4 - after)), undone);
        for (const before of QUARTERS) {
          const state = run(ready, topTurn(4 - before));
          const key = c.step === 'oll' ? yellows(state, SOLVING_HOLD) : pllKey(state, SOLVING_HOLD);
          const known = pictures.get(key) ?? { case: c, ways: [] };
          pictures.set(key, known);
          const way = { alg, before, after };
          // A symmetric case has several answers: keep the least bother.
          if (!known.ways[n] || bother(way) < bother(known.ways[n])) known.ways[n] = way;
        }
      }
    });
  }
  return pictures;
}

let pictures: Map<string, Known> | undefined;

/** Which case is on the cube, however it's held, with the top turns needed. A lookup, so it's cheap on every turn. */
export function recognise(state: string, held: Hold = SOLVING_HOLD): Reading {
  if (!f2lSolved(state)) return { step: 'f2l' };
  const hold = yellowUp(held);
  const pll = oriented(state);
  const turn = pll && QUARTERS.find((quarters) => run(state, topTurn(quarters)) === SOLVED);
  if (typeof turn === 'number') return { step: 'done', turn };
  pictures ??= buildPictures();
  const known = pictures.get(pll ? pllKey(state, hold) : yellows(state, hold));
  if (!known) throw new Error('This cube can’t be solved: a piece has been twisted or swapped.');
  const { before } = known.ways[0];
  const front = (before ? rotateHold(hold, 'y', before) : hold).front;
  return { step: known.case.step, case: known.case, ways: known.ways, front, hold };
}

/** All the turns for one way, in cube names. */
export const wayTurns = (way: Way, hold: Hold): Turn[] =>
  [...topTurn(way.before), ...turnsOf(way.alg, yellowUp(hold)), ...topTurn(way.after)];

const signature = (turns: readonly Turn[]) => core(turns).map(({ face, quarters }) => face + quarters).join('');

let written: Map<string, { case: Case; alg: Alg }> | undefined;

/** The known algorithm these turns are, whichever side was in front, or null. Slips and top turns at the ends don't matter. */
export function matchAlg(turns: readonly Turn[]): { case: Case; alg: Alg } | null {
  if (!written) {
    written = new Map();
    for (const c of [...OLL, ...PLL]) for (const alg of c.algs) for (const hold of FRONTS) {
      const key = signature(turnsOf(alg, hold));
      if (!written.has(key)) written.set(key, { case: c, alg });
    }
  }
  return written.get(signature(turns)) ?? null;
}
