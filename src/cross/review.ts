import { type Hold, SOLVING_HOLD } from '../cube/hold';
import { type Turn, applyTurn, parseTurns } from '../cube/state';
import { type Route, easiestRoute } from './coach';
import { crossDistance } from './distance';
import {
  CROSS_EDGES, type Cross, type CrossEdge, SOLVED_CROSS, TURNS, axisOf, codeOf, faceOf, isSide, readCross, turnCross,
} from './edges';
import { byWorth } from './explain';
import { carriedBy, edgeNear, findIdeas, helpedBy, landingOf } from './ideas';
import { type MergedTurn, mergeTurns } from './merge';
import { type Reading, isInPlace, isOneTurnAway, readRoute, sideTurnsAlone, targetOf } from './reading';
import { canStay } from './routes';
import { say } from './words';

export type ReasonKind =
  /** It moved no cross edge. */
  | 'idle'
  /** It put an edge in that every shortest way on takes out again. */
  | 'early'
  /** It took out an edge that could have stayed. */
  | 'lifted'
  /** It left an edge flipped. */
  | 'flipped'
  /** It matched white to the centres when an edge was ready without that. */
  | 'centres'
  /** The easiest way from there starts better: this is what its first turn is for. */
  | 'missed';

/**
 * Why a turn was wasted, in one sentence. 'centres' and 'missed' are about what
 * could have been done instead, just before it: they go with the first turn of
 * the better route. The others are about the wasted turn itself.
 */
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
  /** The edge it drops in for good, if it does that. */
  places: CrossEdge | null;
  /** Only given if the attempt was clearly longer than it had to be. */
  why: Reason | null;
}

/** A better way on from some moment in the attempt. */
export interface Better {
  /**
   * How many turns the cube had reported by then. It's just before the turn
   * it's for, unless that one overlapped a turn of the opposite side. Then it's
   * before both.
   */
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
  const raw = typeof done === 'string' ? parseTurns(done) : done;
  const merged = untilSolved(first, mergeTurns(raw.slice(0, turnsUntilSolved(first, raw))));
  const codes = merged.map(({ code }) => code);
  const crosses = [first];
  for (const code of codes) crosses.push(turnCross(crosses.at(-1)!, code));
  const left = crosses.map(crossDistance);
  const best = left[0];
  const used = merged.length;
  const leftAtEnd = left.at(-1)!;
  const finish = leftAtEnd > 0 ? easiestRoute(crosses.at(-1)!, hold) : null;
  // Read as a whole route, finished the best way if it wasn't.
  const reading = readRoute(first, [...codes, ...(finish?.turns.map(codeOf) ?? [])]);
  const turns = merged.map(({ code, from, to }, i): ReviewedTurn => {
    const { places } = reading.steps[i];
    return { turn: TURNS[code], from, to, left: left[i + 1], wasted: 1 + left[i + 1] - left[i], places: places === null ? null : CROSS_EDGES[places], why: null };
  });

  const review: CrossReview = {
    best, used, solved: leftAtEnd === 0, left: leftAtEnd, turns, verdict: 'best', offAt: null, better: null, takeaway: null, finish,
  };
  const wasted = used + leftAtEnd - best;
  if (wasted === 0) return review;
  review.verdict = 'good';
  if (wasted <= FINE || used + leftAtEnd <= easiestRoute(first, hold).turns.length) return review;

  const betters = turns.map((turn, i): Better | null => {
    if (!turn.wasted) return null;
    const { at, from, state } = momentBefore(start, raw, turns, i);
    const route = easiestRoute(crosses[at], hold);
    turn.why = reasonFor(reading, i, at, route);
    return { from, state, route };
  });
  const offAt = turns.findIndex(({ why }) => why);
  if (offAt < 0) return review;

  const lesson = costliest(turns);
  review.verdict = 'longer';
  review.offAt = offAt;
  review.better = betters[offAt];
  review.takeaway = { ...turns[lesson].why!, turn: lesson, better: betters[lesson]! };
  return review;
}

/** How many of these turns there are before the cross is done for the first time, or all of them. */
function turnsUntilSolved(start: Cross, raw: readonly Turn[]): number {
  let cross = start;
  const at = raw.findIndex((turn) => {
    if (crossDistance(cross) === 0) return true;
    cross = turnCross(cross, codeOf(turn));
    return false;
  });
  return at < 0 ? raw.length : at;
}

/**
 * The same for merged turns. The first pair can start with a turn of the
 * opposite side before the last turn of the cross is finished, so the cross on
 * the cube never looks done. Turns of opposite sides count in either order.
 */
function untilSolved(start: Cross, merged: readonly MergedTurn[]): readonly MergedTurn[] {
  let cross = start;
  for (let i = 0; i < merged.length; i++) {
    if (crossDistance(cross) === 0) return merged.slice(0, i);
    const other = merged[i + 1];
    if (other && axisOf(other.code) === axisOf(merged[i].code) && crossDistance(turnCross(cross, other.code)) === 0) {
      return [...merged.slice(0, i), other];
    }
    cross = turnCross(cross, merged[i].code);
  }
  return merged;
}

/** A cube that was there during the attempt, between two whole turns. */
interface Moment {
  /** Turns done by then, as a person counts them, and as the cube reported them. */
  at: number;
  from: number;
  state: string;
}

/** The last such moment before turn i. While two opposite sides turn together, there's none between them. */
function momentBefore(start: string, raw: readonly Turn[], turns: readonly ReviewedTurn[], i: number): Moment {
  const states = [start];
  for (const turn of raw.slice(0, turns[i].from)) states.push(applyTurn(states.at(-1)!, turn));
  for (let at = i; ; at--) {
    const state = turns.slice(0, at).map(({ turn }) => turn).reduce(applyTurn, start);
    const from = states.lastIndexOf(state);
    if (from >= 0) return { at, from, state };
  }
}

/** The first turn of the kind of mistake that cost the most turns altogether, if possible one there's something to say about. */
function costliest(turns: readonly ReviewedTurn[]): number {
  const cost = new Map<ReasonKind, number>();
  for (const { why, wasted } of turns) if (why) cost.set(why.kind, (cost.get(why.kind) ?? 0) + wasted);
  const most = Math.max(...cost.values());
  const worst = turns.flatMap(({ why }, i) => (why && cost.get(why.kind) === most ? i : []));
  return worst.find((i) => turns[i].why!.edges.length) ?? worst[0];
}

const reason = (kind: ReasonKind, text: string, edges: readonly number[]): Reason =>
  ({ kind, text, edges: edges.map((edge) => CROSS_EDGES[edge]) });

/**
 * Why turn i of a route was wasted, given the easiest route from just before
 * it. Null if that starts with the same turn. If turn i overlapped the one
 * before, that's from before both: turn `at`.
 */
function reasonFor(reading: Reading, i: number, at: number, better: Route): Reason | null {
  const { crosses, steps } = reading;
  const step = steps[i];
  const face = faceOf(step.code);
  const instead = codeOf(better.turns[0]);
  if (instead === step.code) return null;

  if (!step.moves.length) return reason('idle', say.idle(face), []);
  if (isSide(step.code)) {
    const early = step.moves.find((edge) => isInPlace(reading, edge, i + 1) && step.places !== edge && !canStay(crosses[i + 1], edge));
    if (early !== undefined) return reason('early', say.early(early), [early]);
    const lifted = step.lifts.find((edge) => !better.order.includes(CROSS_EDGES[edge]));
    if (lifted !== undefined) return reason('lifted', say.lifted(lifted), [lifted]);
    const flipped = step.moves.find((edge) => sideTurnsAlone(crosses[i][edge]) < 2 && sideTurnsAlone(crosses[i + 1][edge]) === 2);
    if (flipped !== undefined) return reason('flipped', say.flipped(face, flipped), [flipped]);
  }
  if (face === 'U') {
    const ready = readyWithoutCentres(crosses[at], turnCross(crosses[at], step.code));
    // Only worth saying if the better way does just that: puts this edge in first, and leaves the other alone.
    if (ready && better.order[0] === CROSS_EDGES[ready.edge] && !better.order.includes(CROSS_EDGES[ready.by])) {
      return reason('centres', say.centres(ready.edge, ready.by), [ready.edge, ready.by]);
    }
  }
  // The other turn at that moment was the right one, so there's nothing to say about it.
  if (at < i && instead === steps[at].code) return reason('missed', say.detour(), []);
  const attempt = readRoute(crosses[at], steps.slice(at).map(({ code }) => code));
  return missed(readRoute(crosses[at], better.turns.map(codeOf)), attempt, TURNS[step.code]);
}

/** An edge that was one turn from dropping in next to another, until white was turned to match that one's centre. */
function readyWithoutCentres(before: Cross, after: Cross): { edge: number; by: number } | null {
  for (const by of [0, 1, 2, 3]) {
    if (after[by] !== SOLVED_CROSS[by] || before[by] === after[by]) continue;
    const offset = by - before[by] / 2;
    const edge = [1, 3, 2].map((away) => (by + away) % 4).find((other) =>
      isOneTurnAway(before[other], targetOf(other, offset)) && !isOneTurnAway(after[other], SOLVED_CROSS[other]));
    if (edge !== undefined) return { edge, by };
  }
  return null;
}

/**
 * What the better way starts with, as something that could have been done. Only
 * its first turn is about the cube at that moment. If there's a choice, it's
 * something the attempt didn't do later either.
 */
function missed(better: Reading, attempt: Reading, done: Turn): Reason {
  const { code, places } = better.steps[0];
  const turn = TURNS[code];
  const landing = places === null ? 'home' : landingOf(better, places, 1);
  /** Whether some turn of the attempt helped all of these edges, maybe while dropping one in. */
  const did = (helped: readonly number[], placed?: number | null): boolean => attempt.steps.some((step) =>
    (placed === undefined || step.places === placed)
    && helped.every((edge) => step.readies.includes(edge) || step.tipsOut.includes(edge)));
  const lesson = (text: string, edges: readonly number[], isNew = true) => ({ isNew, reason: reason('missed', text, edges) });

  const first = findIdeas(better).filter(({ from }) => from === 0).sort(byWorth);
  const lessons = first.flatMap(({ kind, text, edges: names }) => {
    const edges = names.map((edge) => CROSS_EDGES.indexOf(edge));
    switch (kind) {
      case 'chain':
      case 'swap':
      case 'double': {
        const carry = carriedBy(better, 0)!;
        const said = [places!, carry.edge, ...edgeNear(landing)];
        return lesson(say.wouldDouble(turn, done, places!, landing, carry), said, !did([carry.edge], places));
      }
      case 'park': return lesson(text, edges, !did([edges[1]], edges[0]));
      // This one isn't about a single turn, so it's no lesson for someone who did it all along.
      case 'relative': return findIdeas(attempt).some((idea) => idea.kind === kind) ? [] : lesson(text, edges);
      case 'two':
      case 'gap': return lesson(say.wouldReady(turn, done, edges), edges, !did(edges));
      case 'flip': return lesson(text, edges, !did(edges));
      case 'aside': {
        const help = helpedBy(better.steps[0]);
        return help ? lesson(say.couldStepOut(edges[1], help), edges) : [];
      }
      case 'match': return lesson(say.wouldMatch(turn, done, edges), edges);
      case 'fits': return lesson(text, edges);
      case 'start': return [];
    }
  });
  if (places !== null) lessons.push(lesson(say.couldGoIn(places, landing), [places, ...edgeNear(landing)]));
  return (lessons.find(({ isNew }) => isNew) ?? lessons[0] ?? lesson(say.detour(), [])).reason;
}
