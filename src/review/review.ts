import { type Hold, SOLVING_HOLD } from '../cube/hold';
import { type Turn, applyTurn, isSolved, parseTurns } from '../cube/state';
import type { Recording, Solve } from '../solve/solve';
import { type Facts, factsOf } from './facts';
import { type HeldMove, type Holds, readHolds } from './holds';
import { type Miss, findMisses } from './misses';
import { type Move, groupMoves } from './moves';
import { recover } from './recover';
import { type Span, type StepSpan, split } from './split';
import { type Finding, type Takeaway, findTakeaway } from './takeaway';
import { type Against, SHARES, against, median, targetFor } from './targets';
import { readTilt } from './tilt';
import { type Pace, type Timing, paceOf, timeMoves, total } from './timing';

/** Raise this whenever solves would be split or timed differently, so cached results are worked out again. */
export const REVIEW_VERSION = 1;

/** Part of a solve, with all another part of the app needs to look at it more closely. */
export interface Stretch extends Span, Timing {
  /** The cube at its start, and how it was held for its first turn. */
  state: string;
  hold: Hold;
  /** Times the whole cube was turned. Null without a gyro. */
  rotations: number | null;
}

export interface StepReview extends Omit<StepSpan, 'looks' | 'lineUp'>, Stretch {
  looks: Stretch[];
  lineUp: Stretch | null;
  /** Algorithms in this step that didn't help. */
  misses: Miss[];
  /** A fair time for this step at this solver's level, and how it went. Null for an unfinished step. */
  target: number | null;
  against: Against | null;
}

/** A move with how it was held. */
export interface ReviewedMove extends Move, Omit<HeldMove, 'text'> {
  /** Held name, such as `R'`, `f` or `M2`. Null if the hold isn't sure: then go by the colours in `turns`. */
  text: string | null;
}

export interface Review {
  id: string;
  /**
   * Cross, four pairs in the order they were done, OLL, PLL: always seven, or as far as the solve
   * got. Their times add up to the solve's time and their turns to its turns. Empty if turns are
   * missing that couldn't be worked out: then the states are wrong too, so there's nothing to replay.
   */
  steps: StepReview[];
  moves: ReviewedMove[];
  /** Every quarter turn in cube names, when it arrived, and the cube before each one and at the end. */
  turns: Turn[];
  times: number[];
  states: string[];
  /** How many of those turns never arrived, but could be worked out. Their times are guesses. */
  recovered: number;
  /** Milliseconds from the first turn to the last. */
  time: number;
  /** Milliseconds between the end of the scramble and the first turn. */
  inspection: number;
  /** Half turns and slices count as one, so this can be lower than `Solve.turns`. */
  turnCount: number;
  /** Over the whole solve, stops included. */
  turnsPerSecond: number;
  /** Percent of the solve spent turning. */
  fluency: number;
  /** Null without a gyro. */
  rotations: number | null;
  holds: Holds;
  takeaway: Takeaway | null;
  /** What each kind of trouble cost, for comparing with later solves. */
  findings: Finding[];
}

interface Parts {
  turns: Turn[];
  times: number[];
  states: string[];
  facts: Facts[];
  recovered: number;
  spans: StepSpan[];
  moves: Move[];
  pace: Pace;
}

/** Everything that needs only the turns and their times. */
function takeApart(solve: Solve, recording: Recording): Parts | null {
  const parsed = parseTurns(recording.turns);
  if (!parsed.length || recording.times.length !== parsed.length) return null;
  const whole = solve.complete ? null : recover(recording.start, parsed, recording.times);
  const { turns, times, added } = whole ?? { turns: parsed, times: recording.times, added: 0 };
  const states = [recording.start];
  for (const turn of turns) states.push(applyTurn(states[states.length - 1], turn));
  const facts = states.map(factsOf);
  const spans = solve.complete || whole ? split(facts, turns) : [];
  const cuts = spans.flatMap(({ to, looks, lineUp }) => [to, ...looks.map((look) => look.to), ...(lineUp ? [lineUp.from] : [])]);
  const moves = groupMoves(turns, times, cuts);
  return { turns, times, states, facts, recovered: added, spans, moves, pace: paceOf(moves) };
}

const isLastLayer = ({ kind }: StepSpan) => kind === 'oll' || kind === 'pll';
const within = <T extends Span>(list: readonly T[], { from, to }: Span) => list.filter((one) => one.from >= from && one.to <= to);

/** The time of the solver's usual solve, or of this one until there are five to go by. */
function levelOf(steps: readonly Pick<StepReview, 'kind' | 'start' | 'end' | 'done'>[], history: readonly Review[]): number {
  const finished = history.filter((review) => review.steps[6]?.done).slice(0, 12);
  if (finished.length >= 5) return median(finished.map(({ time }) => time));
  const done = steps.filter((step) => step.done);
  const share = done.reduce((sum, { kind }) => sum + (kind === 'pair' ? SHARES.pairs / 4 : SHARES[kind]), 0);
  return share ? done.reduce((sum, { start, end }) => sum + end - start, 0) / share : 0;
}

/**
 * Takes one solve apart. Give the reviews of the solves before it, newest first, to compare it
 * with what's usual for this solver. Null if there's nothing to review.
 */
export function reviewSolve(solve: Solve, recording: Recording, history: readonly Review[] = []): Review | null {
  const parts = takeApart(solve, recording);
  if (!parts) return null;
  const { turns, times, states, facts, spans, moves, pace, recovered } = parts;
  const time = times[times.length - 1];
  const timeAt = (turn: number) => (turn ? times[turn - 1] : 0);

  const tilt = readTilt(recording.tilt, time);
  const crossMoves = spans.length ? within(moves, spans[0]).length : 0;
  const holds = readHolds(moves, tilt, crossMoves);
  const held = moves.map((move, i): ReviewedMove => ({ ...move, ...holds.moves[i], text: holds.sure ? holds.moves[i].text : null }));
  const countRotations = (list: readonly ReviewedMove[]) => (tilt ? list.filter(({ rotation }) => rotation).length : null);

  const stretch = (span: Span, looking: boolean): Stretch => {
    const own = within(held, span);
    return {
      ...span, ...timeMoves(own, timeAt(span.from), timeAt(span.to), pace, looking),
      state: states[span.from],
      hold: (own[0] ?? held.find(({ from }) => from >= span.from))?.before ?? held[held.length - 1]?.after ?? SOLVING_HOLD,
      rotations: countRotations(own),
    };
  };
  /** Two known algorithms done without stopping, like the halves of some OLLs, took only one look. */
  const looksTaken = (spans: readonly Span[]): Stretch[] => {
    const [first, second] = spans.map((look) => stretch(look, true));
    if (!second) return first ? [first] : [];
    return second.thinking > pace.limit - pace.beat ? [first, second] : [stretch({ from: first.from, to: second.to }, true)];
  };
  const timed = spans.map((span) => ({
    ...span, ...stretch(span, isLastLayer(span)),
    looks: looksTaken(span.looks),
    lineUp: span.lineUp && stretch(span.lineUp, true),
    misses: findMisses(span, facts, moves, pace.limit),
  }));
  const level = levelOf(timed, history);
  const workedOn = timed.filter(({ kind, free }) => kind === 'pair' && !free).length;
  const steps = timed.map((step): StepReview => {
    const target = !step.done ? null : step.free ? 0 : targetFor(step.kind, level, step.kind === 'pair' ? workedOn : 1);
    return { ...step, target, against: target === null ? null : against(step.end - step.start, target) };
  });

  const turning = steps.length ? steps.reduce((sum, step) => sum + step.turning, 0) : timeMoves(moves, 0, time, pace).turning;
  const review = {
    id: solve.id, steps, moves: held, turns, times, states, recovered, time, inspection: solve.thinking,
    turnCount: moves.length,
    turnsPerSecond: time ? (moves.length * 1_000) / time : 0,
    fluency: time ? Math.round((100 * turning) / time) : 100,
    rotations: countRotations(held),
    holds,
  };
  return { ...review, ...findTakeaway(review, level, history) };
}

/** Milliseconds not turning, milliseconds turning, and turns. */
export interface StepTotals { thinking: number; turning: number; turns: number }

/** The times of a solve's steps and nothing else, for averages and trends. */
export interface StepSummary {
  id: string;
  version: number;
  cross: StepTotals;
  f2l: StepTotals;
  oll: StepTotals;
  pll: StepTotals;
  /** In the order they were solved. They add up to `f2l`. */
  pairs: StepTotals[];
}

/** Much quicker than a full review, because it leaves out how the cube was held. Null unless every step was finished. */
export function summarise(solve: Solve, recording: Recording): StepSummary | null {
  const parts = takeApart(solve, recording);
  if (!parts || !isSolved(parts.states[parts.states.length - 1])) return null;
  const { spans, moves, times, pace } = parts;
  const timeAt = (turn: number) => (turn ? times[turn - 1] : 0);
  const totals = spans.map((span): StepTotals => {
    const { start, end, thinking, pauses, turns } =
      timeMoves(within(moves, span), timeAt(span.from), timeAt(span.to), pace, isLastLayer(span));
    const still = Math.round(thinking + total(pauses));
    return { thinking: still, turning: end - start - still, turns };
  });
  const add = (list: readonly StepTotals[]): StepTotals => list.reduce(
    (a, b) => ({ thinking: a.thinking + b.thinking, turning: a.turning + b.turning, turns: a.turns + b.turns }),
    { thinking: 0, turning: 0, turns: 0 },
  );
  const [cross, first, second, third, fourth, oll, pll] = totals;
  const pairs = [first, second, third, fourth];
  return { id: solve.id, version: REVIEW_VERSION, cross, f2l: add(pairs), oll, pll, pairs };
}
