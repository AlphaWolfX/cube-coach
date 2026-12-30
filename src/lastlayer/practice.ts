import { type Hold, SOLVING_HOLD } from '../cube/hold';
import { SOLVED, formatTurns, invertTurn } from '../cube/state';
import type { Alg } from './algs';
import { type Case, type CaseId, OLL, PLL, type PllId, caseOf } from './cases';
import { recognise, wayTurns } from './recognise';
import { type Quarters, run, topTurn } from './top';
import { tidy } from './turns';

/** From 0 up to but not including 1, like Math.random. */
export type Random = () => number;

export interface DrillOptions {
  /** Which of the case's algorithms it should be ready for. */
  alg?: Alg;
  /** Top turns needed before and after, as it's held. Random unless given, so cases aren't learned from one angle only. */
  before?: Quarters;
  after?: Quarters;
  /** For OLL: which PLL comes next. Without it, the OLL leaves the cube solved. */
  pll?: PllId | 'random';
  hold?: Hold;
  random?: Random;
}

export interface Drill {
  id: CaseId;
  alg: Alg;
  before: Quarters;
  after: Quarters;
  state: string;
  /** Turns from a solved cube, in cube names. */
  setup: string;
}

const quarter = (random: Random) => Math.floor(random() * 4) as Quarters;

/** A case picked as often as it really comes up, or null for a skip. */
export function randomCase(step: Case['step'], random: Random = Math.random): Case | null {
  const cases = step === 'oll' ? OLL : PLL;
  let left = random() * cases[0].outOf;
  return cases.find((c) => (left -= c.chance) < 0) ?? null;
}

const undoing = (state: string, solution: ReturnType<typeof wayTurns>) => run(state, [...solution].reverse().map(invertTurn));

/** A cube with this case on it, ready to practise. */
export function drill(id: CaseId, options: DrillOptions = {}): Drill {
  const { random = Math.random, hold = SOLVING_HOLD } = options;
  const c = caseOf(id);
  const alg = options.alg ?? c.algs[0];
  const before = options.before ?? quarter(random);
  const after = options.after ?? (c.step === 'pll' ? quarter(random) : 0);
  let solution = wayTurns({ alg, before, after }, hold);
  if (c.step === 'oll' && options.pll) {
    const next = options.pll === 'random' ? randomCase('pll', random) : caseOf(options.pll);
    const top = topTurn(quarter(random));
    solution.push(...(next ? wayTurns({ alg: next.algs[0], before: quarter(random), after: quarter(random) }, hold) : top));
  }
  const state = undoing(SOLVED, solution);
  const reading = recognise(state, hold);
  if (c.step === 'pll' && 'case' in reading) {
    // Any algorithm for the case leads to the same cube, so take the quickest one to set up.
    solution = reading.ways.map((way) => wayTurns(way, hold)).reduce((best, way) => (tidy(way).length < tidy(best).length ? way : best));
  }
  return { id, alg, before, after, state, setup: formatTurns(tidy([...solution].reverse().map(invertTurn))) };
}

/**
 * Turns from the cube as it is now to the drill, in cube names. From a solved cube that's the drill's own setup.
 * Otherwise `path` works it out: pass the scrambler's, so it stays off the main thread.
 */
export async function setupTurns(from: string, { state, setup }: Drill, path: (from: string, to: string) => Promise<string>): Promise<string> {
  if (from === state) return '';
  return from === SOLVED ? setup : path(from, state);
}
