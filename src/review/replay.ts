import type { Hold } from '../cube/hold';
import type { Turn } from '../cube/state';
import type { Quat } from '../solve/tilt';
import { TURN_MS, holdAt, poseOf } from './holds';
import { type Kept, keptSides } from './kept';
import type { Review } from './review';
import type { Span } from './split';
import { type Pose, firstAfter } from './tilt';

/** A solve as a film, in milliseconds after its first turn. Pauses keep their length: they're what there is to learn from. */
export interface Replay {
  review: Review;
  /** Before the first turn, so that it can be seen, and just after the last, or after the solver gave up. */
  start: number;
  end: number;
  /** When each quarter turn starts and ends on screen. */
  from: number[];
  to: number[];
  pose: Pose;
  /** For the picture: the sides a hand kept still in a slice or a wide turn, and the cube's rotation with them standing still. */
  kept: Kept;
}

/** What to show at one moment. */
export interface Frame {
  /** The cube without the turns that are still going on. In cube names, as always. */
  state: string;
  /** Sides on the move, and how far they are in quarter turns: from 0 to 1, or to 2 for both quarters of a half turn at once. Two sides for a slice. */
  turning: { turn: Turn; progress: number }[];
  /** Quarter turns finished. */
  done: number;
  /** How the cube was turned in space, from white up and green in front. */
  orientation: Quat;
  hold: Hold;
  /** Place in `Review.steps`; -1 if the solve couldn't be split. */
  step: number;
  /** Place in `Review.moves` of the move being made, or the next one. After the last, the number of moves. */
  move: number;
}

/** A moment before the first turn, so that it can be seen. */
export const BEFORE_START_MS = -1_000;
const LEAD_OUT_MS = 500;
/** Turns that arrived in one bunch still get this long each, so that all can be seen. */
const SHORTEST_MS = 50;

/** `turnMs` is how long a turn takes on screen, if there's that much time before it ends. */
export function makeReplay(review: Review, turnMs = TURN_MS): Replay {
  const { moves, turns, times } = review;
  const to = [...times];
  const from = new Array<number>(times.length);
  // Room for every turn, made by moving the ones before it earlier. Only the two sides of a slice may overlap.
  for (let m = moves.length - 1; m >= 0; m--) {
    for (let i = moves[m].to - 1; i >= moves[m].from; i--) {
      const again = turns.findIndex((turn, j) => j > i && j < moves[m].to && turn.face === turns[i].face);
      const next = again >= 0 ? again : moves[m].to;
      to[i] = Math.min(to[i], to[i + 1] ?? Infinity, (to[next] ?? Infinity) - SHORTEST_MS);
    }
  }
  for (const move of moves) {
    for (let i = move.from; i < move.to; i++) {
      const last = turns.findLastIndex((turn, j) => j < i && (j < move.from || turn.face === turns[i].face));
      from[i] = Math.max(last < 0 ? -Infinity : to[last], to[i] - turnMs);
    }
  }
  const pose = poseOf(moves, review.holds.tilt);
  return { review, start: Math.min(BEFORE_START_MS, ...from.slice(0, 1)), end: review.time + LEAD_OUT_MS, from, to, pose, kept: keptSides(turns, from, to, pose, !review.holds.tilt) };
}

export function frameAt(replay: Replay, time: number): Frame {
  const { review, from, to, kept } = replay;
  const done = firstAfter(to, time);
  const turning: Frame['turning'] = [];
  // The other side of a slice may be reported after the next turn of the first, and is drawn with its own.
  for (let i = done; i < to.length && (from[i] < time || kept.from[i] < time); i++) {
    if (kept.from[i] >= time) continue;
    const turn = review.turns[i];
    const progress = Math.min(1, (time - kept.from[i]) / (kept.until[i] - kept.from[i]));
    const same = turning.find((one) => one.turn.face === turn.face && one.turn.quarters === turn.quarters);
    if (same) same.progress += progress;
    else turning.push({ turn, progress });
  }
  const { x, y, z, w } = kept.pose(time);
  const move = review.moves.findIndex((one) => one.to > done);
  return {
    state: review.states[done], turning, done, orientation: { x, y, z, w }, hold: holdAt(review.moves, time),
    step: stepAt(replay, done), move: move < 0 ? review.moves.length : move,
  };
}

/** The step the next turn belongs to; after the last turn, the one that wasn't finished or else the last that took any turns. */
function stepAt({ review: { steps } }: Replay, done: number): number {
  const now = steps.findIndex(({ from, to }) => from <= done && done < to);
  if (now >= 0) return now;
  return steps.findLastIndex((step) => !step.done || step.to > step.from);
}

/** Moves the time on by `elapsed` real milliseconds. Half speed is 0.5, and backwards is below zero. */
export const advance = ({ start, end }: Replay, time: number, elapsed: number, speed = 1): number =>
  Math.min(end, Math.max(start, time + elapsed * speed));

/** Where turns or steps end, with the start before them and, if the solver gave up, that moment after them. */
const stops = ({ review, start, to }: Replay, ends: readonly Span[]): number[] => {
  const all = [start, ...ends.map((one) => to[one.to - 1])];
  return review.time > review.times[review.times.length - 1] ? [...all, review.time] : all;
};
const moveStops = (replay: Replay) => stops(replay, replay.review.moves);
const stepStops = (replay: Replay) => stops(replay, replay.review.steps.filter(({ from, to }) => to > from));

const after = (all: readonly number[], time: number) => all.find((stop) => stop > time) ?? time;
// Just after the last stop nothing moves any more, so that counts as being there.
const before = (all: readonly number[], time: number) => all.findLast((stop) => stop < Math.min(time, all[all.length - 1])) ?? all[0];

/** Where to jump for the next or previous turn or step. With nowhere left to go, it stays there. */
export const nextTurn = (replay: Replay, time: number): number => after(moveStops(replay), time);
export const previousTurn = (replay: Replay, time: number): number => before(moveStops(replay), time);
export const nextStep = (replay: Replay, time: number): number => after(stepStops(replay), time);
export const previousStep = (replay: Replay, time: number): number => before(stepStops(replay), time);

/** When to start playing so that a move is seen from its beginning, without the wait before it. */
export const moveStart = ({ from }: Replay, { from: first }: { from: number }): number => from[first];
