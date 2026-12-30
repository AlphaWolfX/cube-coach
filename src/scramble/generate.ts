import { SOLVED, applyTurns, fromPieces, invertTurns } from '../cube/state';
import { Cube } from './cubejs/solve.js';

/** A whole number from 0 to n - 1, evenly spread. */
function randomBelow(n: number): number {
  const limit = Math.floor(2 ** 32 / n) * n;
  const draw = new Uint32Array(1);
  do crypto.getRandomValues(draw); while (draw[0] >= limit);
  return draw[0] % n;
}

function shuffled(n: number): number[] {
  const list = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

const isOdd = (perm: number[]) =>
  perm.reduce((swaps, a, i) => swaps + perm.slice(i + 1).filter((b) => b < a).length, 0) % 2 === 1;

/** Twists or flips that can happen on a real cube: they add up to a whole number of turns. */
function twists(count: number, ways: number): number[] {
  const list = Array.from({ length: count - 1 }, () => randomBelow(ways));
  return [...list, (ways - (list.reduce((a, b) => a + b, 0) % ways)) % ways];
}

/** Every reachable cube is equally likely, as in competition scrambles. */
export function randomState(): string {
  const cp = shuffled(8);
  const ep = shuffled(12);
  if (isOdd(cp) !== isOdd(ep)) [ep[0], ep[1]] = [ep[1], ep[0]];
  return fromPieces({ cp, co: twists(8, 3), ep, eo: twists(12, 2) });
}

let started = false;

/** Turns that solve this cube, 22 at most. */
export function solveState(state: string): string {
  if (state === SOLVED) return '';
  if (!started) Cube.initSolver();
  started = true;
  return Cube.fromString(state).solve().trim();
}

/** Turns that take a cube from one state to another. */
export function pathBetween(from: string, to: string): string {
  if (from === to) return '';
  const undoTarget = solveState(to);
  if (from === SOLVED) return invertTurns(undoTarget);
  return solveState(applyTurns(applyTurns(SOLVED, undoTarget), invertTurns(solveState(from))));
}

/** A scramble for a solved cube. */
export function randomScramble(): string {
  for (;;) {
    const scramble = pathBetween(SOLVED, randomState());
    if (scramble) return scramble;
  }
}
