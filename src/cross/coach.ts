import { type Hold, SOLVING_HOLD, heldText } from '../cube/hold';
import type { Turn } from '../cube/state';
import { Choices } from './choose';
import { type Code, type Cross, CROSS_EDGES, type CrossEdge, TURNS, codeOf, codesText, readCross, turnAll } from './edges';
import { explain } from './explain';
import { type Gap, type Idea, aboutFirst, gapFor } from './ideas';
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
  /** How to begin: always about the first turn. Often one of `ideas`. Null if there's nothing simple to say about it. */
  opening: Idea | null;
  /** How hard it is to see and turn. Only useful for comparing. */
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
  const { opening, ...rest } = explain(reading);
  // What the others go around doesn't move: that's not how to begin.
  const isStill = opening?.kind === 'relative' && reading.placedAt[CROSS_EDGES.indexOf(opening.edges[0])] < 0;
  return {
    turns: codes.map((code) => TURNS[code]),
    text: codesText(codes),
    held: heldText(hold, codesText(codes)),
    jobs,
    order: jobs.flatMap(({ places }) => places ?? []),
    ...rest,
    opening: isStill ? aboutFirst(reading) : opening,
    effort,
  };
}

/** Only the easiest route. Empty if the cross is done. */
export function easiestRoute(cross: Cross, hold: Hold): Route {
  const pick = new Choices(cross).easiest(hold.front);
  return describe(cross, pick.route, pick.cost, hold);
}

/** The best way to do this cross, held like this. Takes a few milliseconds once the table is built. */
export function planCross(state: string, hold: Hold = SOLVING_HOLD): CrossPlan {
  const cross = readCross(state);
  const choices = new Choices(cross);
  const pick = choices.easiest(hold.front);
  const route = describe(cross, pick.route, pick.cost, hold);

  const others: Route[] = [];
  const firstTurn = ({ text }: Route) => text.split(' ')[0];
  const isNew = (other: Route) => other.headline !== null && [route, ...others].every((known) =>
    firstTurn(known) !== firstTurn(other)
    && (known.order[0] !== other.order[0] || known.headline?.kind !== other.headline?.kind));
  if (pick.route.length > choices.best) {
    const shortest = choices.easiest(hold.front, choices.best);
    others.push(describe(cross, shortest.route, shortest.cost, hold));
  }
  for (const other of choices.ranked(hold.front)) {
    if (others.length >= MOST_OTHERS || other.cost > pick.cost + TOO_HARD) break;
    const described = describe(cross, other.route, other.cost, hold);
    if (isNew(described)) others.push(described);
  }

  const fronts = CROSS_EDGES.filter((front) => front !== hold.front)
    .map((front) => ({ front, cost: choices.easiest(front).cost }))
    .sort((a, b) => a.cost - b.cost);
  const canTurn = hold.up === 'U' || hold.up === 'D';
  const easier = canTurn && fronts[0].cost <= pick.cost - CLEARLY_EASIER;
  return { best: choices.best, route, others, easierHold: easier ? { up: hold.up, front: fronts[0].front } : null };
}

/** Every route worth listing, easiest first: no more than a turn over the best. */
export function crossRoutes(state: string, limit = 10, hold: Hold = SOLVING_HOLD): Route[] {
  const cross = readCross(state);
  const routes: Route[] = [];
  for (const { route, cost } of new Choices(cross).ranked(hold.front)) {
    if (routes.length >= limit) break;
    routes.push(describe(cross, route, cost, hold));
  }
  return routes;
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

/** What to say about turns that none of the ideas are about. Empty if they put nothing in. */
export function restText({ turns, jobs }: Route, from: number, to: number): string {
  const placed = jobs.slice(from, to).flatMap(({ places }) => (places ? [CROSS_EDGES.indexOf(places)] : []));
  return say.rest(placed, { isFirst: !from, matches: to === turns.length && turns[to - 1].face === 'U' });
}

/** What to say before one turn of a route. */
export interface TurnHint {
  /** Which edges to look at. */
  look: string;
  /** What the turn does with them. */
  idea: string;
  edges: CrossEdge[];
  /** Where the edge belongs that it's about. Null if it's about several. */
  gap: Gap | null;
}

/** For someone who's being led through a route: before every turn, what it's about. `state` is where the route begins. */
export function turnHints(state: string, { turns, opening }: Route): TurnHint[] {
  const start = readCross(state);
  const codes = turns.map(codeOf);
  return codes.map((_, i) => {
    const reading = readRoute(turnAll(start, codes.slice(0, i)), codes.slice(i));
    // The same sentence as in the hints before it, unless that's about several turns.
    const about = i || !opening || opening.kind === 'chain' ? aboutFirst(reading) : opening;
    const { text, edges } = about;
    return { look: say.look(edges.map((edge) => CROSS_EDGES.indexOf(edge))), idea: text, edges, gap: gapFor(reading, about) };
  });
}

/** First which edges to look at, then how to begin, then those turns, then the rest, one idea at a time. */
export function crossHints({ turns, jobs, ideas, opening }: Route): Hint[] {
  if (!turns.length) return [];
  const moved = (from: number, to: number) =>
    CROSS_EDGES.filter((edge) => jobs.slice(from, to).some(({ moves }) => moves.includes(edge)));
  const edges = opening?.edges ?? moved(0, 1);
  const hints: Hint[] = [{ text: say.look(edges.map((edge) => CROSS_EDGES.indexOf(edge))), edges, from: 0, to: 0 }];
  let shown = 0;
  const show = (to: number, text: string | null = null, about = moved(shown, to)) => {
    if (to > shown) hints.push({ text, edges: about, from: shown, to });
    shown = to;
  };
  if (opening) hints.push({ text: opening.text, edges, from: 0, to: 0 });
  show(opening?.to ?? 1, null, edges);
  for (const idea of ideas) {
    if (idea.from < shown) continue;
    // A sentence is only true for its own turns, so any before them are shown without words.
    show(idea.from);
    show(idea.to, idea.text, idea.edges);
  }
  show(turns.length);
  return hints;
}
