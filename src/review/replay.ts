import type { Hold } from '../cube/hold';
import type { Turn } from '../cube/state';
import type { Quat } from '../solve/tilt';
import { TURN_MS } from './holds';
import type { Review } from './review';
import { firstAfter } from './tilt';

/** A solve as a film, in milliseconds after its first turn. Pauses keep their length: they're what there is to learn from. */
export interface Replay {
  review: Review;
  /** Before the first turn, so that it can be seen, and just after the last. */
  start: number;
  end: number;
  /** When each quarter turn starts and ends on screen. */
  from: number[];
  to: number[];
}

/** What to show at one moment. */
export interface Frame {
  /** The cube without the turns that are still going on. In cube names, as always. */
  state: string;
  /** Sides on the move, and how far they are, from 0 to 1. Two for a slice. */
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

const LEAD_IN_MS = 1_000;
const LEAD_OUT_MS = 500;
/** Turns that arrived in one bunch still get this long each, so that all can be seen. */
const SHORTEST_MS = 50;

export function makeReplay(review: Review): Replay {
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
      from[i] = Math.max(last < 0 ? -Infinity : to[last], to[i] - TURN_MS);
    }
  }
  return { review, start: -LEAD_IN_MS, end: (to[to.length - 1] ?? 0) + LEAD_OUT_MS, from, to };
}

export function frameAt(replay: Replay, time: number): Frame {
  const { review, from, to } = replay;
  const done = firstAfter(to, time);
  const turning: Frame['turning'] = [];
  for (let i = done; i < to.length && from[i] < time; i++) {
    turning.push({ turn: review.turns[i], progress: (time - from[i]) / (to[i] - from[i]) });
  }
  const { x, y, z, w } = review.holds.pose(time);
  const move = review.moves.findIndex((one) => one.to > done);
  return {
    state: review.states[done], turning, done, orientation: { x, y, z, w }, hold: review.holds.at(time),
    step: stepAt(replay, done), move: move < 0 ? review.moves.length : move,
  };
}

/** The step the next turn belongs to; once solved, the last one that took any turns. */
function stepAt({ review: { steps } }: Replay, done: number): number {
  const now = steps.findIndex((step) => step.to > done);
  return now >= 0 ? now : steps.findLastIndex((step) => step.to > step.from);
}

/** Moves the time on by `elapsed` real milliseconds. Half speed is 0.5, and backwards is below zero. */
export const advance = ({ start, end }: Replay, time: number, elapsed: number, speed = 1): number =>
  Math.min(end, Math.max(start, time + elapsed * speed));

/** The moments the cube stands still between moves: the start, then the end of each move. */
const moveStops = ({ review, start, to }: Replay): number[] => [start, ...review.moves.map((move) => to[move.to - 1])];
/** The start of each step that took any turns, then the end of the solve. */
const stepStops = ({ review, start, to }: Replay): number[] =>
  [start, ...review.steps.filter((step) => step.to > step.from).map((step) => to[step.to - 1])];

const after = (stops: readonly number[], time: number) => stops.find((stop) => stop > time) ?? stops[stops.length - 1];
const before = (stops: readonly number[], time: number) => stops.findLast((stop) => stop < time) ?? stops[0];

/** Where to jump for the next or previous turn or step. At either end, it stays there. */
export const nextTurn = (replay: Replay, time: number): number => after(moveStops(replay), time);
export const previousTurn = (replay: Replay, time: number): number => before(moveStops(replay), time);
export const nextStep = (replay: Replay, time: number): number => after(stepStops(replay), time);
export const previousStep = (replay: Replay, time: number): number => before(stepStops(replay), time);

/** When to start playing so that a move is seen from its beginning, without the wait before it. */
export const moveStart = ({ from }: Replay, { from: first }: { from: number }): number => from[first];
