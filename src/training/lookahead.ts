import { type Turn, parseTurns } from '../cube/state';
import { type Route, add } from './route';
import type { Attempt, ItemId } from './types';

/** A gap this many beats long is a stop. Turning the whole cube fits inside it: the cube can't see that. */
const GAP_BEATS = 2.5;
const ALLOWED = 1;
/** Together these settle where about four goes in five are clean. */
const FASTER = 1.025;
const SLOWER = 0.9;
const START = 0.9;
const SLOWEST = 30;
const FASTEST = 240;

const inRange = (bpm: number) => Math.min(FASTEST, Math.max(SLOWEST, bpm));

/** A little slower than the solver's own pace over all pairs, stops included. One beat is one turn. */
export const firstTempo = (turns: number, ms: number): number => inRange((START * turns * 60_000) / ms);

/** Speeds up when a go had no stops worth mentioning, and slows down quickly when it did. */
export const nextTempo = (bpm: number, missed: number): number => inRange(bpm * (missed <= ALLOWED ? FASTER : SLOWER));

/** It couldn't be kept up, so the next go is slower. */
export const wasTooFast = ({ ok, missed = 0 }: Attempt): boolean => !ok || missed > ALLOWED;

/** The tempo to use now for this item, from the goes so far, oldest first. */
export function tempoNow(attempts: readonly Attempt[], start: number, item: ItemId): number {
  const last = attempts.findLast((go) => go.bpm !== undefined && go.item === item);
  return last?.bpm === undefined ? start : nextTempo(last.bpm, last.ok ? last.missed ?? 0 : Infinity);
}

/** When each turn began. Turns of one side, or of two opposite sides, are one turn: R2, M, or R and L together. */
function beats(turns: readonly Turn[], times: readonly number[]): number[] {
  const starts: number[] = [];
  let part: Route = [];
  turns.forEach((turn, i) => {
    const longer = add(part, turn);
    const same = part.length === 1 && longer.length === 1;
    if (!same) starts.push(times[i]);
    part = same ? longer : add([], turn);
  });
  return starts;
}

/** How many times the solver stopped, going by the metronome. */
export function missedBeats(turns: string, times: readonly number[], bpm: number): number {
  const starts = beats(parseTurns(turns), times);
  const limit = (GAP_BEATS * 60_000) / bpm;
  return starts.filter((at, i) => i > 0 && at - starts[i - 1] > limit).length;
}
