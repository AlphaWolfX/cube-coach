import { type Hold, SOLVING_HOLD } from '../cube/hold';
import { type Turn, applyTurn, isSolved, parseTurns } from '../cube/state';
import type { Recording, Solve } from '../solve/solve';
import { type MetCase, casesMet } from './cases';
import { type Facts, factsOf } from './facts';
import { type HeldMove, type Holds, readHolds } from './holds';
import { type Miss, findMisses } from './misses';
import { type Move, groupMoves } from './moves';
import { fillTimes, recover } from './recover';
import { type Span, type StepSpan, split, stretchesOf } from './split';
import { type Finding, type Takeaway, findTakeaway } from './takeaway';
import { type Against, SHARES, against, median, pairTarget, targetFor } from './targets';
import { readTilt } from './tilt';
import { type Pace, type Timing, joinTimings, paceOf, timeMoves, total } from './timing';

/** Raise this whenever solves would be split or timed differently, so cached results are worked out again. */
export const REVIEW_VERSION = 3;

/** Part of a solve, with all another part of the app needs to look at it more closely. */
export interface Stretch extends Span, Timing {
  /** The cube at its start, and how it was held for its first turn. */
  state: string;
  hold: Hold;
  /** Times the whole cube was turned. Null without a gyro. */
  rotations: number | null;
}

export interface StepReview extends Omit<StepSpan, 'goes' | 'looks' | 'lineUp'>, Stretch {
  goes: Stretch[];
  looks: Stretch[];
  lineUp: Stretch | null;
  /** Algorithms in this step that didn't help. */
  misses: Miss[];
  /**
   * A fair time for all this step finished at this solver's level, and how it went, counting
   * every go at a pair. Null for an unfinished step.
   */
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
   * got. Their times add up to the solve's time and their turns to its turns, together with any
   * earlier goes at a pair that lie outside its step (see `goes`). Empty if turns are missing that
   * couldn't be worked out: then the states are wrong too, so there's nothing to replay.
   */
  steps: StepReview[];
  moves: ReviewedMove[];
  /** Every quarter turn in cube names, when it arrived, and the cube before each one and at the end. */
  turns: Turn[];
  times: number[];
  states: string[];
  /** How many of those turns never arrived, but could be worked out. Their times are guesses. */
  recovered: number;
  /** Milliseconds from the first turn to the last, or to the moment the solver gave up. */
  time: number;
  /** All seven steps were done. */
  finished: boolean;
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

/** What a review needs to know of the solves before it. Small enough to keep for every solve. */
export type Earlier = Pick<Review, 'time' | 'finished' | 'takeaway' | 'findings'>;

interface Parts {
  turns: Turn[];
  times: number[];
  states: string[];
  facts: Facts[];
  recovered: number;
  spans: StepSpan[];
  moves: Move[];
  pace: Pace;
  /** When the solve ended. If it was given up, that's some time after the last turn. */
  time: number;
}

/** Where steps, goes and looks end, and new ones start. */
const cutsOf = (spans: readonly StepSpan[]) => new Set(spans.flatMap(({ to, goes, looks, lineUp }) =>
  [to, ...goes.map((go) => go.to), ...looks.map((look) => look.to), ...(lineUp ? [lineUp.from] : [])]));

/** Everything that needs only the turns and their times. */
function takeApart(solve: Solve, recording: Recording): Parts | null {
  const parsed = parseTurns(recording.turns);
  if (!parsed.length || recording.times.length !== parsed.length) return null;
  const whole = solve.complete ? null : recover(recording.start, parsed, recording.times);
  const turns = whole?.turns ?? parsed;
  const states = [recording.start];
  for (const turn of turns) states.push(applyTurn(states[states.length - 1], turn));
  const facts = states.map(factsOf);
  const spans = solve.complete || whole ? split(facts, turns) : [];
  const cuts = cutsOf(spans);
  const times = whole
    ? fillTimes(whole.times, cuts, paceOf(groupMoves(parsed, recording.times), new Set()).beat)
    : recording.times;
  const moves = groupMoves(turns, times, cuts);
  const last = times[times.length - 1];
  return {
    turns, times, states, facts, recovered: turns.length - parsed.length, spans, moves, pace: paceOf(moves, cuts),
    time: isSolved(states[states.length - 1]) ? last : Math.max(last, solve.time),
  };
}

const canLook = ({ kind }: StepSpan) => kind !== 'cross';
const within = <T extends Span>(list: readonly T[], { from, to }: Span) => list.filter((one) => one.from >= from && one.to <= to);

const lasted = ({ start, end }: Timing) => end - start;
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** The time of the solver's usual solve, or of this one until there are five to go by. */
function levelOf(steps: readonly Omit<StepReview, 'target' | 'against'>[], history: readonly Earlier[]): number {
  const finished = history.filter((review) => review.finished).slice(0, 12);
  if (finished.length >= 5) return median(finished.map(({ time }) => time));
  const done = steps.filter((step) => step.done);
  const share = sum(done.map(({ kind }) => (kind === 'pair' ? SHARES.pairs / 4 : SHARES[kind])));
  return share ? sum(done.flatMap(stretchesOf).map(lasted)) / share : 0;
}

/**
 * Takes one solve apart. Give the reviews of the solves before it, newest first, to compare it
 * with what's usual for this solver, and the `Holds.centre` of another solve since the cube
 * connected or was centred. Null if there's nothing to review. The result is plain data.
 */
export function reviewSolve(solve: Solve, recording: Recording, history: readonly Earlier[] = [], centre: Hold | null = null): Review | null {
  const parts = takeApart(solve, recording);
  if (!parts) return null;
  const { turns, times, states, facts, spans, moves, pace, recovered, time } = parts;
  const timeAt = (turn: number) => (turn ? times[turn - 1] : 0);

  const tilt = readTilt(recording.tilt, times[times.length - 1]);
  const holds = readHolds(moves, tilt, spans.length ? within(moves, spans[0]).length : 0, centre);
  const held = moves.map((move, i): ReviewedMove => ({ ...move, ...holds.moves[i], text: holds.sure ? holds.moves[i].text : null }));
  const countRotations = (list: readonly ReviewedMove[]) => (tilt ? list.filter(({ rotation }) => rotation).length : null);

  const stretch = (span: Span, looking: boolean, end = timeAt(span.to)): Stretch => {
    const own = within(held, span);
    return {
      ...span, ...timeMoves(own, timeAt(span.from), end, pace, looking),
      state: states[span.from],
      hold: (own[0] ?? held.find(({ from }) => from >= span.from))?.before ?? held[held.length - 1]?.after ?? SOLVING_HOLD,
      rotations: countRotations(own),
    };
  };
  const timed = spans.map((span) => {
    const looking = canLook(span);
    /** Its last part goes on until the solver gave up, if that's how the solve ended. */
    const stretches = (list: readonly Span[]) => list.map((one, i) =>
      stretch(one, looking, span.done || i < list.length - 1 ? undefined : time));
    const goes = stretches(span.goes);
    // Each go starts with a search of its own.
    const inside = goes.filter(({ from }) => from >= span.from);
    const looks = stretches(span.looks);
    // OLL 56 is a known case that's done as two short algorithms, so without a stop that's one look.
    const oneLook = span.kind === 'oll' && looks.length > 1 && looks[1].thinking <= pace.limit - pace.beat;
    return {
      ...span, ...stretch(span, looking, span.done ? undefined : time), ...(inside.length ? joinTimings(inside) : {}),
      goes, looks: oneLook ? stretches([{ from: looks[0].from, to: looks[1].to }]) : looks,
      lineUp: span.lineUp && stretch(span.lineUp, looking),
      misses: findMisses(span, facts, moves, pace.limit),
    };
  });
  const level = levelOf(timed, history);
  const steps = timed.map((step): StepReview => {
    if (!step.done) return { ...step, target: null, against: null };
    const target = (step.kind === 'pair' ? 0 : targetFor(step.kind, level)) + step.pairs * pairTarget(spans, level);
    return { ...step, target, against: against(sum(stretchesOf(step).map(lasted)), target) };
  });

  const turning = steps.length ? sum(steps.flatMap(stretchesOf).map((one) => one.turning)) : timeMoves(moves, 0, time, pace, false).turning;
  const review = {
    id: solve.id, steps, moves: held, turns, times, states, recovered, time, finished: steps[6]?.done ?? false, inspection: solve.thinking,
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

/** The times of a solve's steps and the cases in it, for averages, trends and choosing what to practise. */
export interface StepSummary {
  id: string;
  version: number;
  cross: StepTotals;
  f2l: StepTotals;
  oll: StepTotals;
  pll: StepTotals;
  /** In the order they were solved, each with every go at it. They add up to `f2l`. */
  pairs: StepTotals[];
  /** In the order they came up. */
  cases: MetCase[];
}

/** Much quicker than a full review, because it leaves out how the cube was held. Null unless every step was finished. */
export function summarise(solve: Solve, recording: Recording): StepSummary | null {
  const parts = takeApart(solve, recording);
  if (!parts || !isSolved(parts.states[parts.states.length - 1])) return null;
  const { spans, moves, times, pace } = parts;
  const timeAt = (turn: number) => (turn ? times[turn - 1] : 0);
  const totals = spans.map((span): StepTotals => {
    const goes = (span.goes.length ? span.goes : [span]).map((one) =>
      timeMoves(within(moves, one), timeAt(one.from), timeAt(one.to), pace, canLook(span)));
    const still = Math.round(sum(goes.map(({ thinking, pauses }) => thinking + total(pauses))));
    return { thinking: still, turning: sum(goes.map(lasted)) - still, turns: sum(goes.map(({ turns }) => turns)) };
  });
  const [cross, first, second, third, fourth, oll, pll] = totals;
  const pairs = [first, second, third, fourth];
  const f2l: StepTotals = {
    thinking: sum(pairs.map(({ thinking }) => thinking)), turning: sum(pairs.map(({ turning }) => turning)), turns: sum(pairs.map(({ turns }) => turns)),
  };
  return { id: solve.id, version: REVIEW_VERSION, cross, f2l, oll, pll, pairs, cases: casesMet(parts, totals) };
}
