import { type Face, type Turn, applyTurn, formatTurn } from '../cube/state';
import { type Hold, SOLVING_HOLD, cubeFace, readAlg, rotateHold, toHeld } from '../cube/hold';
import { type Route, add, back, join, quarterCount, routeOf, sameRoute, turnsOf, withoutLast } from './route';
import type { Goal } from './types';

/** The cube's side that's on top while solving. */
export const TOP: Face = cubeFace(SOLVING_HOLD, 'U');

/** One way to do an algorithm: from one of four sides, after one of four top turns. */
export interface Line {
  route: Route;
  /** For each part of the route, the side that's written first. */
  firsts: readonly Face[];
  /** Which algorithm in the list. */
  alg: number;
  /** Quarter turns of the whole cube, and of the top, before it starts. */
  angle: number;
  top: number;
  /** The algorithm as written, without turns of the whole cube, and how the cube is held at each step. */
  steps: readonly { text: string; hold: Hold; /** Quarter turns in, once it's done. */ after: number }[];
}

/** White underneath, from each of the four sides. */
export const SIDES: readonly Hold[] = [SOLVING_HOLD, ...([1, 2, 3] as const).map((q) => rotateHold(SOLVING_HOLD, 'y', q))];

/** Without the top turns that only line things up, before and after. */
export const withoutTop = (route: Route): Route => back(withoutLast(back(withoutLast(route, TOP)), TOP));

function lineOf(text: string, alg: number, angle: number, top: number): Line {
  const turns: Turn[] = top ? [{ face: TOP, quarters: top as Turn['quarters'] }] : [];
  let hold = SIDES[angle];
  const steps: Line['steps'][number][] = [];
  for (const step of readAlg(text, hold)) {
    turns.push(...step.turns);
    if (step.turns.length) steps.push({ text: step.text, hold, after: quarterCount(routeOf(turns)) });
    hold = step.hold;
  }
  let route: Route = [];
  const firsts: Face[] = [];
  for (const turn of turns) {
    route = add(route, turn);
    firsts.length = Math.min(firsts.length, route.length);
    if (route.length) firsts[route.length - 1] ??= turn.face;
  }
  return { route, firsts, alg, angle, top, steps };
}

/** What's left of a line, after what has to be taken back. Turns that could change places come as they're written. */
export function left(line: Line, done: Route): Turn[] {
  const parts = join(back(done), line.route);
  const gone = line.route.length - parts.length;
  return parts.flatMap((part, i) => {
    const turns = turnsOf([part]);
    return turns[1]?.face === line.firsts[i + gone] ? turns.reverse() : turns;
  });
}

const known = new Map<string, Line[]>();
/** Enough for every algorithm there is. Crosses each have their own, so those can't pile up. */
const MOST_KNOWN = 300;

/** All sixteen ways to start each algorithm, the one we teach first. Turning the top comes before turning the whole cube. */
export function everyLine(algs: readonly string[]): Line[] {
  return algs.flatMap((text, alg) => {
    let lines = known.get(text);
    if (!lines) {
      lines = [0, 1, 2, 3].flatMap((angle) => [0, 1, 2, 3].map((top) => lineOf(text, 0, angle, top)));
      if (known.size >= MOST_KNOWN) known.clear();
      known.set(text, lines);
    }
    return lines.map((line) => ({ ...line, alg }));
  });
}

export const after = (state: string, route: Route): string => turnsOf(route).reduce(applyTurn, state);

export const works = (line: Line, start: string, goal: Goal): boolean => goal(after(start, line.route));

/** The ways that reach the goal from here. */
export const linesFrom = (start: string, algs: readonly string[], goal: Goal): Line[] =>
  everyLine(algs).filter((line) => works(line, start, goal));

/** The step a solver is in after these turns, and how many came before it. Null at the end. */
export function stepAt(line: Line, done: Route): { step: number; text: string; hold: Hold } | null {
  const progress = quarterCount(done);
  const step = line.steps.findIndex(({ after }) => after > progress);
  return step < 0 ? null : { step, ...line.steps[step] };
}

/** A turn of the cube as someone holding it would say it. */
export const heldName = (turn: Turn, hold: Hold): string => formatTurn(toHeld(hold, [turn])[0]);

/** Whether these turns are one whole algorithm, from any side, whatever the top did before and after. */
export const isWhole = (done: Route, algs: readonly string[]): boolean =>
  everyLine(algs).some(({ route }) => sameRoute(withoutTop(done), withoutTop(route)));
