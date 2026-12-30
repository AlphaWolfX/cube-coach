import { SOLVED, formatTurns } from '../cube/state';
import { type Line, after, everyLine, linesFrom } from './lines';
import { type Route, back, turnCount, turnsOf } from './route';
import type { Coach, Goal, ItemId } from './types';

export interface AlgCases extends Pick<Coach, 'goal' | 'over' | 'twin' | 'angle'> {
  /** The algorithms for one case, the one we teach first. */
  algs(item: ItemId): readonly string[];
}

/** A set-up longer than this isn't worth it if there's a shorter one. */
export const LONG_SETUP = 18;

/** How much a set-up asks of the hands: its turns, with the back side counting twice. */
export const effort = (route: Route): number =>
  turnCount(route) + turnsOf(route).filter(({ face }) => face === 'B').length;

/**
 * A coach for anything with a list of algorithms. A case is set up by undoing one of its
 * algorithms from wherever the cube is, which takes about as many turns as solving it.
 */
export function algCoach({ algs, goal, over, twin, angle }: AlgCases) {
  const setups = (item: ItemId, state: string): string[] => {
    const lines = everyLine(algs(item));
    const undone = (some: readonly Line[]) => some.map(({ route }) => back(route)).filter((route) => {
      const from = after(state, route);
      return goal(item, from)(state) && !goal(item, from)(from);
    });
    // Solving a case the way it was set up leaves the rest of the cube as it was. Another way to
    // solve an OLL leaves a different PLL behind, and then the next PLL takes a long set-up.
    const taught = undone(lines.filter(({ alg }) => alg === 0));
    const ways = taught.some((route) => effort(route) <= LONG_SETUP) ? taught : undone(lines);
    return (ways.length ? ways : fromAnother(item, state, lines)).map((route) => formatTurns(turnsOf(route)));
  };

  /** From another unsolved case, some cases are one algorithm away, such as Ua from Ub. */
  const fromAnother = (item: ItemId, state: string, lines: readonly Line[]): Route[] =>
    lines.filter(({ alg, top }) => alg === 0 && top === 0).flatMap(({ route }) => [back(route), route]).filter((route) => {
      const from = after(state, route);
      const done: Goal = goal(item, from);
      return !done(from) && linesFrom(from, algs(item).slice(0, 1), done).length > 0;
    });

  return {
    goal, over, twin, angle, setups,
    solutions: algs,
    start: (item: ItemId) => after(SOLVED, back(everyLine(algs(item))[0].route)),
  } satisfies Coach;
}
