import { FACELETS, type Face, NORMALS, SOLVED, applyTurn, parseTurn } from '../cube/state';

/**
 * Follows a solve turn by turn and says when each step was finished: cross, four pairs,
 * OLL, PLL. Whatever provides this must agree with the review of the same solve afterwards.
 */
export interface StepTracker {
  /**
   * One quarter turn in cube names, `at` milliseconds after the first. Returns when each finished step was
   * finished. Give the cube's own `state` as well if there is one: then a lost turn doesn't matter.
   */
  turn(turn: string, at: number, state?: string): readonly number[];
}

/** `start` is the cube before the first turn. */
export type StartTracker = (start: string) => StepTracker;

const touches = (i: number, face: Face) => {
  const { position } = FACELETS[i];
  const [x, y, z] = NORMALS[face];
  return position[0] * x + position[1] * y + position[2] * z === 1;
};
const piece = (faces: readonly Face[]) => [...SOLVED].flatMap((_, i) => {
  const at = (['U', 'R', 'F', 'D', 'L', 'B'] as const).filter((face) => touches(i, face));
  return at.length === faces.length && faces.every((face) => at.includes(face)) ? [i] : [];
});
const SIDES: readonly (readonly [Face, Face])[] = [['F', 'R'], ['R', 'B'], ['B', 'L'], ['L', 'F']];
const CROSS = SIDES.flatMap(([side]) => piece(['U', side]));
const PAIRS = SIDES.map((sides) => [...piece(['U', ...sides]), ...piece(sides)]);
const YELLOW = [...SOLVED].flatMap((face, i) => (face === 'D' ? [i] : []));

/** How many of the seven steps are finished in this state. */
export function stepsDone(state: string): number {
  const home = (i: number) => state[i] === SOLVED[i];
  if (state === SOLVED) return 7;
  if (!CROSS.every(home)) return 0;
  const pairs = PAIRS.filter((pair) => pair.every(home)).length;
  return 1 + pairs + (pairs === 4 && YELLOW.every(home) ? 1 : 0);
}

/** A step counts from the first moment it was finished. Putting in a pair breaks the cross for a moment; that's not going back. */
export const startTracker: StartTracker = (start) => {
  let state = start;
  const ends: number[] = Array.from({ length: stepsDone(start) }, () => 0);
  return {
    turn(turn, at, now) {
      state = now ?? applyTurn(state, parseTurn(turn));
      const done = stepsDone(state);
      while (ends.length < done) ends.push(at);
      return ends;
    },
  };
};
