import { type Route, crossHints, planCross, reviewCross } from '../cross';
import type { Hold } from '../cube/hold';
import { applyTurns, formatTurn } from '../cube/state';
import { type Slot, type Way, reviewPair, waysToSolve } from '../f2l';
import type { Made } from '../training';

/**
 * What the cross and pair coaches know, as something to play on the cube: a few turns at a time, each with
 * one sentence and the pieces it's about. All of it is plain data, for the worker. Turns are cube names.
 */
export interface Idea {
  /** Empty for turns that speak for themselves. */
  text: string;
  pieces: readonly string[];
  hold: Hold;
  /** Each turn, and its place in the walk's `turns`. Two quarters can share one: R and R are R2. */
  turns: readonly { turn: string; at: number }[];
  /** A turn that could have been made here. It's only begun. */
  instead?: string;
}

export interface Walk {
  start: string;
  hold: Hold;
  /** Every turn from `start`, as a person counts them. */
  turns: readonly string[];
  /** How many of those come before the first idea. */
  from: number;
  ideas: readonly Idea[];
}

/** A way to do it from here, and what to look at first, if that isn't obvious. */
export interface Plan { walk: Walk; look: Pick<Idea, 'text' | 'pieces'> | null }

/** A finished go, looked back on. */
export interface Story {
  /** The fewest turns it takes, or a good way takes, and how many were used. */
  best: number;
  used: number;
  /** Turns that were still left when a blind cross ended. */
  left: number;
  /** There's nothing in it to learn from. */
  fine: boolean;
  /** Their own turns, as far as the one thing to learn. */
  yours: Walk | null;
  better: Walk | null;
}

const CENTRES = ['U', 'F', 'R', 'B', 'L'];
/** The four white edges and the centres they belong to. */
export const CROSS_PIECES: readonly string[] = [...CENTRES, 'UF', 'UR', 'UB', 'UL'];
const crossPieces = (edges: readonly string[]): readonly string[] =>
  (edges.length ? [...CENTRES, ...edges.map((edge) => `U${edge}`)] : CROSS_PIECES);
/** The two pieces of a pair and the centres they go between. */
export const pairPieces = (slot: Slot): readonly string[] => [...slot, slot, `U${slot}`];

const words = (turns: string): string[] => turns.split(' ').filter(Boolean);
const inPlace = (turns: readonly string[], from: number) => turns.map((turn, i) => ({ turn, at: from + i }));

/** `before` are turns that were already made from `start`. */
function crossWalk(route: Route, hold: Hold, start: string, before: readonly string[] = []): Walk {
  const turns = [...before, ...words(route.text)];
  let opening = '';
  const ideas = crossHints(route).slice(1).flatMap(({ text, edges, from, to }): Idea[] => {
    if (from === to) { opening = text!; return []; }
    const said = text ?? (from ? '' : opening);
    return [{ text: said, pieces: crossPieces(edges), hold, turns: inPlace(turns.slice(before.length + from, before.length + to), before.length + from) }];
  });
  return { start, hold, turns, from: before.length, ideas };
}

/** The easiest of the shortest ways. */
function shortest(state: string, hold: Hold): Route {
  const { best, route, others } = planCross(state, hold);
  return [route, ...others].find(({ turns }) => turns.length === best)!;
}

/** Null if there's nothing left to do. */
export function crossPlan(state: string, hold: Hold): Plan | null {
  const route = shortest(state, hold);
  if (!route.turns.length) return null;
  const [{ text, edges }] = crossHints(route);
  return { walk: crossWalk(route, hold, state), look: { text: text!, pieces: crossPieces(edges) } };
}

export function crossStory({ start, turns: made }: Made, hold: Hold): Story {
  const review = reviewCross(start, made, hold);
  const { best, used, left, takeaway } = review;
  const own = review.turns.map(({ turn }) => formatTurn(turn));
  /** The best way on after this many of their own turns, if those were any good. */
  const wayOn = (after: number, state: string): Walk | null => {
    const route = shortest(state, hold);
    return after + route.turns.length === best ? crossWalk(route, hold, start, own.slice(0, after)) : null;
  };
  const story = { best, used, left, fine: review.solved && review.verdict !== 'longer' };
  if (review.verdict === 'best' && review.solved) return { ...story, yours: null, better: null };

  const turnsBy = (reported: number) => review.turns.filter(({ to }) => to <= reported).length;
  const better = (review.better ? wayOn(turnsBy(review.better.from), review.better.state)
    : review.verdict === 'best' ? wayOn(own.length, applyTurns(start, made)) : null) ?? wayOn(0, start);
  if (!takeaway) return { ...story, yours: null, better };

  const isAboutAnother = takeaway.kind === 'missed' || takeaway.kind === 'centres';
  const at = isAboutAnother ? turnsBy(takeaway.better.from) : takeaway.turn;
  const pieces = crossPieces(takeaway.edges);
  if (isAboutAnother && at + takeaway.better.route.turns.length === best) {
    // It says how the best way goes on, so that says it, once they've seen their own.
    const walk = crossWalk(takeaway.better.route, hold, start, own.slice(0, at));
    const [first, ...rest] = walk.ideas;
    return {
      ...story,
      yours: { start, hold, turns: own, from: 0, ideas: [{ text: '', pieces: CROSS_PIECES, hold, turns: inPlace(own, 0) }] },
      better: { ...walk, ideas: [{ ...first, text: takeaway.text, pieces }, ...rest] },
    };
  }
  return {
    ...story, better,
    yours: {
      start, hold, turns: own, from: 0,
      ideas: [
        ...(at ? [{ text: '', pieces: CROSS_PIECES, hold, turns: inPlace(own.slice(0, at), 0) }] : []),
        isAboutAnother ? { text: takeaway.text, pieces, hold, turns: [], instead: formatTurn(takeaway.better.route.turns[0]) }
          : { text: takeaway.text, pieces, hold, turns: [{ turn: own[at], at }] },
      ],
    },
  };
}

function pairWalk(way: Way, start: string, hold: Hold): Walk {
  const pieces = pairPieces(way.slot);
  let done = 0;
  return {
    start, hold, turns: words(way.turns), from: 0,
    ideas: [
      ...(way.rotation ? [{ text: way.rotation.say, pieces, hold: way.hold, turns: [] }] : []),
      ...way.steps.map(({ say, turns }) => ({ text: say, pieces, hold: way.hold, turns: words(turns).map((turn) => ({ turn, at: done++ })) })),
    ],
  };
}

/** Null while the cross is open, or if this pair is in. */
export function pairPlan(state: string, slot: Slot, hold: Hold): Plan | null {
  const [way] = waysToSolve(state, slot, hold);
  return way ? { walk: pairWalk(way, state, hold), look: null } : null;
}

/** Null if no pair went in. */
export function pairStory({ start, turns: made, times }: Made, hold: Hold): Story | null {
  // They may look for as long as they like first, so the wait before the first turn doesn't count.
  const review = reviewPair({ start, turns: made, times, from: times[0], hold });
  if (!review) return null;
  const { slot, turns: used, costs: [cost] } = review;
  const [best] = waysToSolve(start, slot, hold);
  const way = review.better ?? (used > best.count ? best : null);
  const story = { best: Math.min(best.count, used), used, left: 0, fine: !cost, better: way && pairWalk(way, start, hold) };
  if (!cost) return { ...story, yours: null };

  const quarters = words(made);
  const { turns, at } = counted(quarters);
  const part = (from: number, to: number) => quarters.slice(from, to).map((turn, i) => ({ turn, at: at[from + i] }));
  const pieces = pairPieces(slot);
  // It begins with how many turns it takes and took, and those are above it already.
  const text = cost.kind === 'turns' ? review.say.slice(review.say.indexOf('. ') + 2) : review.say;
  return {
    ...story,
    yours: {
      start, hold, turns, from: 0,
      ideas: [...(cost.from ? [{ text: '', pieces, hold, turns: part(0, cost.from) }] : []), { text, pieces, hold, turns: part(cost.from, cost.to) }],
    },
  };
}

/** Quarter turns, and which of the turns a person counts each is part of. One that was undone counts: it was made. */
function counted(quarters: readonly string[]): { turns: string[]; at: number[] } {
  const turns: string[] = [];
  const at = quarters.map((turn) => {
    if (turns.at(-1) === turn) turns[turns.length - 1] = `${turn[0]}2`;
    else turns.push(turn);
    return turns.length - 1;
  });
  return { turns, at };
}
