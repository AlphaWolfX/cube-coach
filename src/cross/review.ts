import { type Hold, SOLVING_HOLD } from '../cube/hold';
import { type Turn, applyTurn, parseTurns } from '../cube/state';
import { type Route, easiestRoute } from './coach';
import { crossDistance } from './distance';
import {
  CROSS_EDGES, type Cross, type CrossEdge, SOLVED_CROSS, TURNS, codeOf, faceOf, isSide, readCross, turnCross,
} from './edges';
import type { Idea } from './ideas';
import { type MergedTurn, mergeTurns } from './merge';
import { type Reading, isInPlace, isOneTurnAway, readRoute, sideTurnsAlone, targetOf } from './reading';
import { say } from './words';

export type ReasonKind =
  /** It moved no cross edge. */
  | 'idle'
  /** It put an edge in that had to come out again. */
  | 'early'
  /** It took out an edge that could have stayed. */
  | 'lifted'
  /** It left an edge flipped. */
  | 'flipped'
  /** It matched white to the centres when an edge was ready without that. */
  | 'centres'
  /** There was a better idea. */
  | 'missed';

/** Why a turn was wasted, in one sentence. */
export interface Reason { kind: ReasonKind; text: string; edges: CrossEdge[] }

/** One turn of an attempt, counting a half turn as one. */
export interface ReviewedTurn {
  turn: Turn;
  /** The turns from the cube it's made of, counted from 0: the first, and the one after the last. */
  from: number;
  to: number;
  /** The fewest turns that finish the cross after it. */
  left: number;
  /** Turns it cost: 0 on the best line, 1 for standing still, 2 for going backwards. */
  wasted: number;
  /** Only given if the attempt was clearly longer than it had to be. */
  why: Reason | null;
}

/** A better way on from some moment in the attempt. */
export interface Better {
  /** How many turns the cube had reported by then. */
  from: number;
  /** The cube at this moment. */
  state: string;
  route: Route;
}

export interface CrossReview {
  /** The fewest turns possible, and the turns used. */
  best: number;
  used: number;
  solved: boolean;
  /** Turns still left at the end. 0 if solved. */
  left: number;
  turns: ReviewedTurn[];
  /**
   * 'best' if no turn was wasted, 'good' if a slightly longer way was as good,
   * 'longer' if there's something to learn. Only then is anything below filled in.
   */
  verdict: 'best' | 'good' | 'longer';
  /** The turn that first left the best line, as an index into `turns`, and the best way on from just before it. */
  offAt: number | null;
  better: Better | null;
  /** The one thing to remember: what cost the most turns, where, and what to do there instead. */
  takeaway: (Reason & { turn: number; better: Better }) | null;
  /** If the cross isn't done: the best way to finish it. */
  finish: Route | null;
}

/** An extra turn is as good as none if the route is easier to see. */
const FINE = 1;

/**
 * Reviews an attempt at the cross: the cube it started from and every turn
 * since, in cube names. Turns after the cross is done are ignored, so a whole
 * solve can be passed in.
 */
export function reviewCross(start: string, done: string | readonly Turn[], hold: Hold = SOLVING_HOLD): CrossReview {
  const first = readCross(start);
  const raw = untilSolved(first, typeof done === 'string' ? parseTurns(done) : done);
  const merged = mergeTurns(raw);
  const crosses = [first];
  for (const { code } of merged) crosses.push(turnCross(crosses.at(-1)!, code));
  const left = crosses.map(crossDistance);
  const best = left[0];
  const used = merged.length;
  const leftAtEnd = left.at(-1)!;
  const finish = leftAtEnd > 0 ? easiestRoute(crosses.at(-1)!, hold) : null;
  const turns = merged.map(({ code, from, to }, i): ReviewedTurn =>
    ({ turn: TURNS[code], from, to, left: left[i + 1], wasted: 1 + left[i + 1] - left[i], why: null }));

  const review: CrossReview = {
    best, used, solved: leftAtEnd === 0, left: leftAtEnd, turns, verdict: 'best', offAt: null, better: null, takeaway: null, finish,
  };
  const wasted = used + leftAtEnd - best;
  if (wasted === 0) return review;
  review.verdict = 'good';
  if (wasted <= FINE || used + leftAtEnd <= easiestRoute(first, hold).turns.length) return review;

  // Read the attempt as a whole route, finished the best way if it wasn't.
  const reading = readRoute(first, [...merged.map(({ code }) => code), ...(finish?.turns.map(codeOf) ?? [])]);
  turns.forEach((turn, i) => { if (turn.wasted) turn.why = reasonFor(reading, i, easiestRoute(crosses[i], hold)); });
  const offAt = turns.findIndex(({ why }) => why);
  if (offAt < 0) return review;

  const betterFrom = (i: number): Better => ({
    from: turns[i].from,
    state: turns.slice(0, i).map(({ turn }) => turn).reduce(applyTurn, start),
    route: easiestRoute(crosses[i], hold),
  });
  const lesson = costliest(turns);
  review.verdict = 'longer';
  review.offAt = offAt;
  review.better = betterFrom(offAt);
  review.takeaway = { ...turns[lesson].why!, turn: lesson, better: lesson === offAt ? review.better : betterFrom(lesson) };
  return review;
}

function untilSolved(start: Cross, raw: readonly Turn[]): readonly Turn[] {
  let cross = start;
  for (let i = 0; i < raw.length; i++) {
    if (crossDistance(cross) === 0) return raw.slice(0, i);
    cross = turnCross(cross, codeOf(raw[i]));
  }
  return raw;
}

/** The first turn of the kind of mistake that cost the most turns altogether. */
function costliest(turns: readonly ReviewedTurn[]): number {
  const cost = new Map<ReasonKind, number>();
  for (const { why, wasted } of turns) if (why) cost.set(why.kind, (cost.get(why.kind) ?? 0) + wasted);
  const most = Math.max(...cost.values());
  return turns.findIndex(({ why }) => why && cost.get(why.kind) === most);
}

/** Why turn i was wasted, given the best way on from just before it. Null if that starts with the same turn. */
function reasonFor(reading: Reading, i: number, better: Route): Reason | null {
  const { crosses } = reading;
  const step = reading.steps[i];
  const face = faceOf(step.code);
  if (codeOf(better.turns[0]) === step.code) return null;
  const reason = (kind: ReasonKind, text: string, edges: readonly number[]): Reason =>
    ({ kind, text, edges: edges.map((edge) => CROSS_EDGES[edge]) });

  if (!step.moves.length) return reason('idle', say.idle(face), []);
  if (isSide(step.code)) {
    const early = step.moves.find((edge) => isInPlace(reading, edge, i + 1) && step.places !== edge);
    if (early !== undefined) return reason('early', say.early(early), [early]);
    const lifted = step.lifts.find((edge) => !better.order.includes(CROSS_EDGES[edge]));
    if (lifted !== undefined) return reason('lifted', say.lifted(lifted), [lifted]);
    const flipped = step.moves.find((edge) => sideTurnsAlone(crosses[i][edge]) < 2 && sideTurnsAlone(crosses[i + 1][edge]) === 2);
    if (flipped !== undefined) return reason('flipped', say.flipped(face, flipped), [flipped]);
  }
  if (face === 'U') {
    const ready = readyWithoutCentres(crosses[i], crosses[i + 1]);
    // Only worth saying if the better way does just that: puts this edge in first, and leaves the other alone.
    if (ready && better.order[0] === CROSS_EDGES[ready.edge] && !better.order.includes(CROSS_EDGES[ready.by])) {
      return reason('centres', say.centres(ready.edge, ready.by), [ready.edge, ready.by]);
    }
  }
  const idea = missedIdea(reading, i, better);
  if (!idea) return reason('missed', say.detour(), []);
  const edges = idea.edges.map((edge) => CROSS_EDGES.indexOf(edge));
  return reason('missed', idea.kind === 'start' ? say.straightIn(edges[0]) : idea.text, edges);
}

/** An edge that was one turn from dropping in next to another, until white was turned to match that one's centre. */
function readyWithoutCentres(before: Cross, after: Cross): { edge: number; by: number } | null {
  for (const by of [0, 1, 2, 3]) {
    if (after[by] !== SOLVED_CROSS[by] || before[by] === after[by]) continue;
    const offset = by - before[by] / 2 + 4;
    const edge = [1, 3, 2].map((away) => (by + away) % 4).find((other) =>
      isOneTurnAway(before[other], targetOf(other, offset)) && !isOneTurnAway(after[other], SOLVED_CROSS[other]));
    if (edge !== undefined) return { edge, by };
  }
  return null;
}

/** The most useful idea of the better way that the attempt didn't use anyway. */
function missedIdea({ steps }: Reading, i: number, better: Route): Idea | undefined {
  const rest = steps.slice(i);
  const used = (idea: Idea): boolean => {
    const [a, b] = idea.edges.map((edge) => CROSS_EDGES.indexOf(edge));
    if (idea.kind === 'park' || idea.kind === 'double' || idea.kind === 'swap') {
      return rest.some(({ places, readies, tipsOut }) => places === a && (readies.includes(b) || tipsOut.includes(b)));
    }
    if (idea.kind === 'flip') return rest[0].tipsOut.includes(a);
    if (idea.kind === 'two') return rest.some(({ readies }) => readies.includes(a) && readies.includes(b));
    return false;
  };
  return better.ideas.filter((idea) => !used(idea)).sort((a, b) => b.saves - a.saves || a.from - b.from)[0];
}
