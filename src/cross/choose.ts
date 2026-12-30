import { OPPOSITE } from '../cube/hold';
import type { Face } from '../cube/state';
import { type Code, type Cross, faceOf, isSide, quartersOf } from './edges';
import { crossDistance } from './distance';
import { explain } from './explain';
import { readRoute } from './reading';
import { routesWithin } from './routes';

/**
 * How hard a route is to see and to turn. A route that costs less is easier, even
 * if it's a turn longer. The numbers are a judgement: they make a longer route
 * win for about one cross in 40.
 */
const COST = {
  /** High enough that a longer route has to be clearly easier to win. */
  turn: 2,
  halfTurn: 0.2,
  /** Turning the side facing you, or the one facing away. */
  front: 0.3,
  back: 1,
  /** A side turn that drops nothing in, unless it helps another edge. */
  sideForNothing: 1.2,
  sideToHelp: 0.4,
  /** A white or yellow turn with no purpose yet. The last one always has one. */
  spinForNothing: 0.6,
  /** Taking an edge out of its place, or making it harder to drop in. */
  lift: 1,
  unready: 0.8,
  /** Each other edge that moves, and has to be followed. */
  follow: 0.5,
  /** Every white turn after the first, and the same for yellow. */
  spinAgain: 0.5,
  /** Dropping one edge in while helping another. */
  twoJobs: -0.4,
  /** A turn that drops nothing in, with nothing said about it. More if it's the first, where help is needed most. */
  unexplained: 0.5,
  opensUnexplained: 1,
};

/** What a route costs whichever side faces you: at first without what can't be explained, which takes longer to work out. */
interface Cost { route: Code[]; base: number; unexplained?: number }

function baseCost(start: Cross, route: readonly Code[]): number {
  const { steps } = readRoute(start, route);
  let cost = 0;
  let white = 0;
  let yellow = 0;
  steps.forEach((step, i) => {
    // Turning white moves every gap at once, so carrying an edge along isn't reason enough.
    const parks = step.parks !== null && faceOf(step.code) !== 'U';
    const helps = step.readies.length > 0 || step.tipsOut.length > 0 || parks;
    cost += COST.turn + (quartersOf(step.code) === 2 ? COST.halfTurn : 0);
    if (faceOf(step.code) === 'U') white++;
    if (faceOf(step.code) === 'D') yellow++;
    if (!isSide(step.code)) cost += helps || i === steps.length - 1 ? 0 : COST.spinForNothing;
    else if (step.places === null) cost += helps ? COST.sideToHelp : COST.sideForNothing;
    else if (step.readies.length || step.tipsOut.length) cost += COST.twoJobs;
    cost += COST.lift * step.lifts.length + COST.unready * step.unreadies.length;
    if (faceOf(step.code) !== 'U') {
      const followed = step.moves.filter((edge) =>
        edge !== step.places && edge !== step.parks?.edge && !step.readies.includes(edge) && !step.lifts.includes(edge));
      cost += COST.follow * followed.length;
    }
  });
  return cost + COST.spinAgain * (Math.max(0, white - 1) + Math.max(0, yellow - 1));
}

const holdCost = (route: readonly Code[], front: Face): number => route.reduce((cost, code) =>
  cost + (faceOf(code) === front ? COST.front : faceOf(code) === OPPOSITE[front] ? COST.back : 0), 0);

function unexplainedCost(start: Cross, route: readonly Code[]): number {
  const reading = readRoute(start, route);
  const { ideas, opening } = explain(reading);
  const silent = reading.steps.slice(0, -1).filter(({ places }, i) =>
    places === null && !ideas.some(({ from, to }) => from <= i && i < to));
  return COST.unexplained * silent.length + (opening || !route.length ? 0 : COST.opensUnexplained);
}

export interface Ranked { route: Code[]; cost: number }

/** Routes worth considering for one cross, which can be ranked for any side in front. */
export class Choices {
  readonly best: number;
  private readonly costs: Cost[];

  constructor(private readonly start: Cross) {
    this.best = crossDistance(start);
    // Two turns longer was easier for fewer than one cross in a thousand, and one longer never was from eight.
    const longest = this.best < 8 ? this.best + 1 : this.best;
    this.costs = routesWithin(start, longest).map((route) => ({ route, base: baseCost(start, route) }));
  }

  /** Easiest first, with this side of the cube in front. */
  *ranked(front: Face): Generator<Ranked, void> {
    const byCost = (a: Ranked, b: Ranked) => a.cost - b.cost || a.route.length - b.route.length;
    const waiting = this.costs.map((of) => ({ of, route: of.route, cost: of.base + holdCost(of.route, front), done: false })).sort(byCost);
    // Whether a route can be explained only adds to its cost, so it can wait until the route comes first.
    for (let next; (next = waiting.shift());) {
      if (next.done) {
        yield { route: next.route, cost: next.cost };
        continue;
      }
      next.of.unexplained ??= unexplainedCost(this.start, next.route);
      next.cost += next.of.unexplained;
      next.done = true;
      const place = waiting.findIndex((other) => byCost(next!, other) <= 0);
      waiting.splice(place < 0 ? waiting.length : place, 0, next);
    }
  }

  /** The easiest route with this side in front, or the easiest of the shortest ones. */
  easiest(front: Face, longest = Infinity): Ranked {
    for (const ranked of this.ranked(front)) if (ranked.route.length <= longest) return ranked;
    throw new Error('Every cross can be finished');
  }
}
