import type { Face, Turn } from '../cube/state';

/**
 * A route is a list of turns with everything that cancels or can swap places sorted out:
 * R R is R2, R R' is nothing, and R L is the same as L R. So two routes are equal exactly
 * when a person would say the same turns were done.
 *
 * Each part holds the clockwise quarters of one side and of the side opposite.
 */
export type Route = readonly RoutePart[];
interface RoutePart { axis: number; quarters: readonly [number, number] }

const AXES: readonly (readonly [Face, Face])[] = [['U', 'D'], ['R', 'L'], ['F', 'B']];

export const axisOf = (face: Face): number => AXES.findIndex((pair) => pair.includes(face));

export function add(route: Route, { face, quarters }: Turn): Route {
  const axis = axisOf(face);
  const side = AXES[axis].indexOf(face);
  const last = route.at(-1);
  const joins = last?.axis === axis;
  const next: [number, number] = joins ? [...last.quarters] : [0, 0];
  next[side] = (next[side] + quarters) % 4;
  const before = joins ? route.slice(0, -1) : route;
  return next[0] || next[1] ? [...before, { axis, quarters: next }] : before;
}

export const routeOf = (turns: readonly Turn[]): Route => turns.reduce(add, [] as Route);

export const turnsOf = (route: Route): Turn[] => route.flatMap(({ axis, quarters }) =>
  AXES[axis].flatMap((face, side) => (quarters[side] ? [{ face, quarters: quarters[side] as Turn['quarters'] }] : [])));

export const join = (a: Route, b: Route): Route => turnsOf(b).reduce(add, a);

export const back = (route: Route): Route => route.toReversed().map(({ axis, quarters: [a, b] }) =>
  ({ axis, quarters: [(4 - a) % 4, (4 - b) % 4] }));

const samePart = (a: RoutePart, b: RoutePart) =>
  a.axis === b.axis && a.quarters[0] === b.quarters[0] && a.quarters[1] === b.quarters[1];

export const sameRoute = (a: Route, b: Route): boolean => a.length === b.length && a.every((part, i) => samePart(part, b[i]));

/** Whether these turns are the beginning of that route. Halfway through a half turn counts, either way round. */
export function begins(done: Route, whole: Route): boolean {
  if (done.length > whole.length) return false;
  return done.every((part, i) => samePart(part, whole[i]) || (i === done.length - 1 && part.axis === whole[i].axis
    && part.quarters.every((q, side) => q === 0 || q === whole[i].quarters[side] || whole[i].quarters[side] === 2)));
}

/** Quarter turns needed, counting anticlockwise ones as one. */
export const quarterCount = (route: Route): number =>
  route.reduce((sum, { quarters }) => sum + quarters.reduce((n, q) => n + (q === 3 ? 1 : q), 0), 0);

/** Turns needed, counting a half turn as one. */
export const turnCount = (route: Route): number => turnsOf(route).length;

/** Without the turns of one side at the end, which only line the last layer up. */
export function withoutLast(route: Route, face: Face): Route {
  const last = route.at(-1);
  const axis = axisOf(face);
  if (!last || last.axis !== axis) return route;
  const quarters = last.quarters.map((q, side) => (AXES[axis][side] === face ? 0 : q)) as [number, number];
  return quarters[0] || quarters[1] ? [...route.slice(0, -1), { axis, quarters }] : route.slice(0, -1);
}
