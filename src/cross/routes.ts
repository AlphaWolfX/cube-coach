import { type Code, type Cross, TURNS, axisOf, sameCross, turnCross } from './edges';
import { crossDistance } from './distance';

/** One order for two sides that don't affect each other, so R L and L R aren't both listed. */
export const canFollow = (last: Code | undefined, code: Code): boolean =>
  last === undefined || axisOf(last) !== axisOf(code) || code > last - (last % 3) + 2;

/**
 * Every way to finish the cross in at most `max` turns. A route stops as soon
 * as the cross is done, and each of its turns moves at least one cross edge.
 */
export function routesWithin(start: Cross, max: number): Code[][] {
  const routes: Code[][] = [];
  const route: Code[] = [];
  const search = (cross: Cross, left: number): void => {
    if (crossDistance(cross) === 0) {
      routes.push([...route]);
      return;
    }
    for (let code = 0; code < TURNS.length; code++) {
      if (!canFollow(route.at(-1), code)) continue;
      const next = turnCross(cross, code);
      if (crossDistance(next) > left - 1 || sameCross(next, cross)) continue;
      route.push(code);
      search(next, left - 1);
      route.pop();
    }
  };
  search(start, max);
  return routes;
}
