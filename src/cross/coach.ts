import { type Hold, SOLVING_HOLD, heldText } from '../cube/hold';
import type { Turn } from '../cube/state';
import { Choices } from './choose';
import { type Code, type Cross, CROSS_EDGES, type CrossEdge, TURNS, codesText, readCross } from './edges';
import { explain } from './explain';
import type { Idea } from './ideas';
import { type Reading, readRoute } from './reading';
import { say } from './words';

/** What one turn does to the cross. */
export interface TurnJob {
  turn: Turn;
  /** Every cross edge it moves. */
  moves: CrossEdge[];
  /** The edge it drops in for good. */
  places: CrossEdge | null;
  /** Edges it leaves one turn from dropping in. */
  readies: CrossEdge[];
  /** Flipped edges it brings out to the side. */
  tipsOut: CrossEdge[];
  /** Edges it takes out of the right place, to go back later. */
  lifts: CrossEdge[];
  /** An edge it puts on a side, for a later turn to carry along. */
  parks: { edge: CrossEdge; carriedBy: number } | null;
}

/** One way to finish the cross, with what to say about it. */
export interface Route {
  /** In cube names. */
  turns: Turn[];
  text: string;
  /** The same turns as named while holding the cube. */
  held: string;
  /** What each turn does. */
  jobs: TurnJob[];
  /** Edges in the order they drop in. Those already right around each other aren't here. */
  order: CrossEdge[];
  /** Up to three sentences, in order, about different turns. Most turns need none. */
  ideas: Idea[];
  /** The idea that saves most. Null if there's nothing worth saying, or the cross is done. */
  headline: Idea | null;
  /** How to begin: about the first turn if anything can be said about it. Often one of `ideas`. */
  opening: Idea | null;
  /** How hard it is to see and turn, in turns. Only useful for comparing. */
  effort: number;
}

export interface CrossPlan {
  /** The fewest turns that finish the cross. */
  best: number;
  /** The easiest route to see and turn. It can be a turn longer than the best. */
  route: Route;
  /** Up to two others that start with another turn, and with another edge or idea. If `route` isn't the shortest, one of these is. */
  others: Route[];
  /** A hold that makes the cross clearly easier, with another side in front. Null if this one is fine. */
  easierHold: Hold | null;
}

const MOST_OTHERS = 2;
/** Another route is only worth showing if it isn't this much harder. */
const TOO_HARD = 2;
/** How much easier another side in front has to be before it's worth mentioning. */
const CLEARLY_EASIER = 1;

const edgesOf = (edges: readonly number[]): CrossEdge[] => edges.map((edge) => CROSS_EDGES[edge]);

function jobsOf(reading: Reading): TurnJob[] {
  return reading.steps.map(({ code, moves, places, readies, tipsOut, lifts, parks }) => ({
    turn: TURNS[code],
    moves: edgesOf(moves),
    places: places === null ? null : CROSS_EDGES[places],
    readies: edgesOf(readies),
    tipsOut: edgesOf(tipsOut),
    lifts: edgesOf(lifts),
    parks: parks && { edge: CROSS_EDGES[parks.edge], carriedBy: parks.carriedBy },
  }));
}

function describe(cross: Cross, codes: readonly Code[], effort: number, hold: Hold): Route {
  const reading = readRoute(cross, codes);
  const jobs = jobsOf(reading);
  return {
    turns: codes.map((code) => TURNS[code]),
    text: codesText(codes),
    held: heldText(hold, codesText(codes)),
    jobs,
    order: jobs.flatMap(({ places }) => places ?? []),
    ...explain(reading),
    effort,
  };
}

/** Only the easiest route. Empty if the cross is done. */
export function easiestRoute(cross: Cross, hold: Hold): Route {
  const pick = new Choices(cross).ranked(hold.front)[0];
  return describe(cross, pick.route, pick.cost, hold);
}

/** The best way to do this cross, held like this. Takes a few milliseconds once the table is built. */
export function planCross(state: string, hold: Hold = SOLVING_HOLD): CrossPlan {
  const cross = readCross(state);
  const choices = new Choices(cross);
  const ranked = choices.ranked(hold.front);
  const [pick] = ranked;
  const route = describe(cross, pick.route, pick.cost, hold);

  const others: Route[] = [];
  const firstTurn = ({ text }: Route) => text.split(' ')[0];
  const isNew = (other: Route) => other.headline !== null && [route, ...others].every((known) =>
    firstTurn(known) !== firstTurn(other)
    && (known.order[0] !== other.order[0] || known.headline?.kind !== other.headline?.kind));
  if (pick.route.length > choices.best) {
    const shortest = ranked.find((other) => other.route.length === choices.best)!;
    others.push(describe(cross, shortest.route, shortest.cost, hold));
  }
  for (const other of ranked.slice(1)) {
    if (others.length >= MOST_OTHERS || other.cost > pick.cost + TOO_HARD) break;
    const described = describe(cross, other.route, other.cost, hold);
    if (isNew(described)) others.push(described);
  }

  const fronts = CROSS_EDGES.filter((front) => front !== hold.front)
    .map((front) => ({ front, cost: choices.leastCost(front) }))
    .sort((a, b) => a.cost - b.cost);
  const canTurn = hold.up === 'U' || hold.up === 'D';
  const easier = canTurn && fronts[0].cost <= pick.cost - CLEARLY_EASIER;
  return { best: choices.best, route, others, easierHold: easier ? { up: hold.up, front: fronts[0].front } : null };
}

/** Every route worth listing, easiest first: no more than a turn over the best. */
export function crossRoutes(state: string, limit = 10, hold: Hold = SOLVING_HOLD): Route[] {
  const cross = readCross(state);
  return new Choices(cross).ranked(hold.front).slice(0, limit).map(({ route, cost }) => describe(cross, route, cost, hold));
}

/** Help that gives away a little more each time it's asked for. */
export interface Hint {
  /** Null if there's nothing to add to the turns: the cube shows them. */
  text: string | null;
  edges: CrossEdge[];
  /** The turns of the route to show, counted from 0. None yet if they're equal. */
  from: number;
  to: number;
}

/** First which edges to look at, then how to begin, then those turns, then the rest, idea by idea. */
export function crossHints({ turns, ideas, opening }: Route): Hint[] {
  if (!opening) return [];
  const { text, edges, to } = opening;
  const hints: Hint[] = [
    { text: say.look(edges.map((edge) => CROSS_EDGES.indexOf(edge))), edges, from: 0, to: 0 },
    { text, edges, from: 0, to: 0 },
    { text: null, edges, from: 0, to },
  ];
  const later = ideas.filter((idea) => idea.from >= to);
  later.forEach((idea, i) => hints.push({ text: idea.text, edges: idea.edges, from: hints.at(-1)!.to, to: later[i + 1] ? idea.to : turns.length }));
  if (hints.at(-1)!.to < turns.length) hints.push({ text: null, edges: [...CROSS_EDGES], from: to, to: turns.length });
  return hints;
}
