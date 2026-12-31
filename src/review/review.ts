import { type Hold, SOLVING_HOLD } from '../cube/hold';
import { type Turn, applyTurn, isSolved, parseTurns } from '../cube/state';
import type { Recording, Solve } from '../solve/solve';
import { type MetCase, casesMet } from './cases';
import { type Facts, factsOf } from './facts';
import { type HeldMove, type Holds, readHolds } from './holds';
import { slicesListed } from './listed';
import { type Miss, findMisses } from './misses';
import { type Move, countMoves, groupMoves } from './moves';
import { fillTimes, recover } from './recover';
import { type Span, type StepSpan, split } from './split';
import { type Finding, type Takeaway, findTakeaway } from './takeaway';
import { type Against, SHARES, against, median, pairTarget, targetFor } from './targets';
import { middleWentRound, poseBetween, readTilt } from './tilt';
import { type Pace, type Timing, paceOf, timeMoves, total } from './timing';

/** Raise this whenever solves would be split or timed differently, so cached results are worked out again. */
export const REVIEW_VERSION = 8;

/** Part of a solve, with all another part of the app needs to look at it more closely. */
export interface Stretch extends Span, Timing {
  /** The cube at its start, and how it was held for its first turn. */
  state: string;
  hold: Hold;
  /**
   * Times the whole cube was turned: by about a quarter or more, and turned in that way afterwards. A look at another
   * side and back isn't one, nor is a slice or a wide turn, nor turning the cube over after a cross made with white up.
   * Null without a gyro.
   */
  rotations: number | null;
}

export interface StepReview extends Omit<StepSpan, 'looks' | 'lineUp'>, Stretch {
  looks: Stretch[];
  lineUp: Stretch | null;
  /** Algorithms in this step that didn't help. */
  misses: Miss[];
  /** A fair time for all this step finished at this solver's level, and how it went. Null for an unfinished step, and for a mistake. */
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
   * got. Any mistakes stand among them, where they happened. All their times add up to the solve's
   * time and their turns to its turns. Empty if turns are missing that couldn't be worked out: then
   * the states are wrong too, so there's nothing to replay.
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
  /**
   * The one count of turns that's shown, for the solve and for each step (`countMoves`): a quarter or half turn of a
   * side is one, a slice or wide turn is one, turning the whole cube is none, and a turn taken straight back is the two
   * it was. The steps' `turns` add up to it. `Solve.turns`, kept with the solve, differs in two things only: it has two
   * for a slice, which makes it higher, and none for a turn taken straight back, which makes it lower.
   */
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
  /** The steps in which the app showed the turns, so looking and stopping there says nothing about them. */
  helped?: Solve['helped'];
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
const cutsOf = (spans: readonly StepSpan[]) => new Set(spans.flatMap(({ to, looks, lineUp }) =>
  [to, ...looks.map((look) => look.to), ...(lineUp ? [lineUp.from] : [])]));

/** Everything that needs only the turns and their times. */
function takeApart(solve: Solve, recording: Recording, theirs: readonly string[] = []): Parts | null {
  const parsed = parseTurns(recording.turns);
  if (!parsed.length || recording.times.length !== parsed.length) return null;
  const whole = solve.complete ? null : recover(recording.start, parsed, recording.times);
  const turns = whole?.turns ?? parsed;
  const states = [recording.start];
  for (const turn of turns) states.push(applyTurn(states[states.length - 1], turn));
  const facts = states.map(factsOf);
  const beat = whole && paceOf(groupMoves(parsed, recording.times), new Set()).beat;
  const timesWith = (cuts: ReadonlySet<number>) => (whole ? fillTimes(whole.times, cuts, beat!) : recording.times);
  const spans = solve.complete || whole ? split({ turns, times: timesWith(new Set()), states, facts }, theirs) : [];
  const cuts = cutsOf(spans);
  const times = timesWith(cuts);
  // Two opposite sides, one after the other: a slice where the algorithm that was done has one. Elsewhere, if the gyro
  // saw the middle go with them, or without a gyro, in the last layer, where nothing else is turned that way.
  const tilt = readTilt(recording.tilt, times[times.length - 1]);
  const pose = tilt && poseBetween(tilt);
  const lastLayer = spans.filter(({ kind }) => kind === 'oll' || kind === 'pll');
  const listed = slicesListed(turns, lastLayer.flatMap((span) => (span.looks.length ? span.looks : [span])));
  const moves = groupMoves(turns, times, cuts, (first) => listed.get(first) ?? (pose
    ? middleWentRound(pose, turns[first].face, times[first], times[first + 1])
    : lastLayer.some(({ from, to }) => from <= first && first + 1 < to)));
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
  const share = sum(done.map(({ kind }) => (kind === 'pair' ? SHARES.pairs / 4 : kind === 'mistake' ? 0 : SHARES[kind])));
  return share ? sum(done.filter(({ kind }) => kind !== 'mistake').map(lasted)) / share : 0;
}

/** How the cube was held for every move, and how to count the rotations among some of them: null without a gyro. */
function heldIn({ moves, spans, times }: Parts, recording: Recording, centre: Hold | null) {
  const tilt = readTilt(recording.tilt, times[times.length - 1]);
  const holds = readHolds(moves, tilt, spans.length ? within(moves, spans[0]).length : 0, centre);
  const held = moves.map((move, i): ReviewedMove => ({ ...move, ...holds.moves[i], text: holds.sure ? holds.moves[i].text : null }));
  // A cross made with white up ends with the cube turned over. That's how the cross was held, not a way to do pairs.
  const first = spans.length > 1 ? held.find(({ from }) => from >= spans[0].to) : undefined;
  const turnedOver = first?.rotation && held[held.indexOf(first) - 1].after.up !== first.before.up ? first : null;
  const countRotations = (list: readonly ReviewedMove[]) => (tilt ? list.filter((move) => move.rotation?.stays && move !== turnedOver).length : null);
  return { holds, held, countRotations };
}

/**
 * Takes one solve apart. Give the reviews of the solves before it, newest first, to compare it
 * with what's usual for this solver, and the `Holds.centre` of another solve since the cube
 * connected or was centred. `theirs` are the algorithms they use for the last layer, to say what
 * a wrong turn should have been. Null if there's nothing to review. The result is plain data.
 */
export function reviewSolve(
  solve: Solve, recording: Recording, history: readonly Earlier[] = [], centre: Hold | null = null, theirs: readonly string[] = [],
): Review | null {
  const parts = takeApart(solve, recording, theirs);
  if (!parts) return null;
  const { turns, times, states, facts, spans, moves, pace, recovered, time } = parts;
  const timeAt = (turn: number) => (turn ? times[turn - 1] : 0);

  const { holds, held, countRotations } = heldIn(parts, recording, centre);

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
    const looks = stretches(span.looks);
    // OLL 56 is a known case that's done as two short algorithms, so without a stop that's one look.
    const oneLook = span.kind === 'oll' && looks.length > 1 && looks[1].thinking <= pace.limit - pace.beat;
    return {
      ...span, ...stretch(span, looking, span.done ? undefined : time),
      looks: oneLook ? stretches([{ from: looks[0].from, to: looks[1].to }]) : looks,
      lineUp: span.lineUp && stretch(span.lineUp, looking),
      misses: findMisses(span, facts, moves, pace.limit),
    };
  });
  const level = levelOf(timed, history);
  const steps = timed.map((step): StepReview => {
    if (!step.done || step.kind === 'mistake') return { ...step, target: null, against: null };
    const target = (step.kind === 'pair' ? 0 : targetFor(step.kind, level)) + step.pairs * pairTarget(spans, level);
    return { ...step, target, against: against(lasted(step), target) };
  });

  const turning = steps.length ? sum(steps.map((one) => one.turning)) : timeMoves(moves, 0, time, pace, false).turning;
  // Nothing is one turn across two steps, so the steps add up.
  const turnCount = steps.length ? sum(steps.map((one) => one.turns)) : countMoves(moves);
  const review = {
    id: solve.id, steps, moves: held, turns, times, states, recovered, time, finished: steps.some(({ kind, done }) => kind === 'pll' && done), inspection: solve.thinking,
    turnCount,
    turnsPerSecond: time ? (turnCount * 1_000) / time : 0,
    fluency: time ? Math.round((100 * turning) / time) : 100,
    rotations: countRotations(held),
    holds,
    ...(solve.helped && { helped: solve.helped }),
  };
  return { ...review, ...findTakeaway(review, level, history) };
}

/** Milliseconds not turning, milliseconds turning, and turns. `rotations`: times the whole cube was turned, as `Stretch` counts them; left out without a gyro, which isn't none. */
export interface StepTotals { thinking: number; turning: number; turns: number; rotations?: number }

/** The times of a solve's steps and the cases in it, for averages, trends and choosing what to practise. */
export interface StepSummary {
  id: string;
  version: number;
  cross: StepTotals;
  f2l: StepTotals;
  oll: StepTotals;
  pll: StepTotals;
  /** In the order they were solved. They add up to `f2l`. */
  pairs: StepTotals[];
  /** What went into doing steps again, in the order it happened. It's in none of the steps. */
  mistakes: StepTotals[];
  /** In the order they came up. */
  cases: MetCase[];
}

/** Quicker than a full review, because it leaves out everything about how it went but the numbers. Null unless every step was finished. */
export function summarise(solve: Solve, recording: Recording): StepSummary | null {
  const parts = takeApart(solve, recording);
  if (!parts || !isSolved(parts.states[parts.states.length - 1])) return null;
  const { spans, moves, times, pace } = parts;
  const timeAt = (turn: number) => (turn ? times[turn - 1] : 0);
  const { held, countRotations } = heldIn(parts, recording, null);
  const totals = spans.map((span): StepTotals => {
    const timing = timeMoves(within(moves, span), timeAt(span.from), timeAt(span.to), pace, canLook(span));
    const still = Math.round(timing.thinking + total(timing.pauses));
    const rotations = countRotations(within(held, span));
    return { thinking: still, turning: lasted(timing) - still, turns: timing.turns, ...(rotations !== null && { rotations }) };
  });
  const of = (kind: StepSpan['kind']) => totals.filter((_, i) => spans[i].kind === kind);
  const [[cross], pairs, [oll], [pll], mistakes] = [of('cross'), of('pair'), of('oll'), of('pll'), of('mistake')];
  const f2l: StepTotals = {
    thinking: sum(pairs.map(({ thinking }) => thinking)), turning: sum(pairs.map(({ turning }) => turning)), turns: sum(pairs.map(({ turns }) => turns)),
    ...(pairs.every(({ rotations }) => rotations !== undefined) && pairs.length > 0 && { rotations: sum(pairs.map(({ rotations }) => rotations!)) }),
  };
  return { id: solve.id, version: REVIEW_VERSION, cross, f2l, oll, pll, pairs, mistakes, cases: casesMet(parts, totals.map(({ thinking, turning, turns }) => ({ thinking, turning, turns }))) };
}
