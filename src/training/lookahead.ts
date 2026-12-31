import { type Turn, parseTurns } from '../cube/state';
import { type Route, add } from './route';
import type { Attempt, ItemId } from './types';

/** A gap this many beats long is a stop. Turning the whole cube fits inside it: the cube can't see that. */
const GAP_BEATS = 2.5;
/** One stop is a slip, and the pace stays. Only a go without any is too easy. */
const ALLOWED = 1;
const FASTER = 1.025;
const SLOWER = 0.9;
const START = 0.9;
const SLOWEST = 30;
const FASTEST = 240;

const inRange = (bpm: number) => Math.min(FASTEST, Math.max(SLOWEST, bpm));

/** A little slower than the solver's own pace over all pairs, stops included. One beat is one turn. */
export const firstTempo = (turns: number, ms: number): number => inRange((START * turns * 60_000) / ms);

export type PaceNext = 'faster' | 'same' | 'slower';

/** What a go says about its pace: a little faster only after one without a stop, and slower quickly after one with several. */
export const paceAfter = (missed: number): PaceNext => (missed === 0 ? 'faster' : missed <= ALLOWED ? 'same' : 'slower');

export const nextTempo = (bpm: number, missed: number): number => inRange(bpm * { faster: FASTER, same: 1, slower: SLOWER }[paceAfter(missed)]);

/** The same for a go. One that wasn't finished couldn't be kept up. */
export const paceFor = ({ ok, missed = 0 }: Attempt): PaceNext => (ok ? paceAfter(missed) : 'slower');

/** The tempo to use now for this item, from the goes so far, oldest first. */
export function tempoNow(attempts: readonly Attempt[], start: number, item: ItemId): number {
  const last = attempts.findLast((go) => go.bpm !== undefined && go.item === item);
  return last?.bpm === undefined ? start : nextTempo(last.bpm, last.ok ? last.missed ?? 0 : Infinity);
}

/**
 * Which turns begin a beat. Turns of one side, or of two opposite sides, are one turn: R2, M, or R and L together.
 * Unless there's a stop between them: then the second one began something new.
 */
function beats(turns: readonly Turn[], times: readonly number[], limit: number): number[] {
  const starts: number[] = [];
  let part: Route = [];
  turns.forEach((turn, i) => {
    const longer = add(part, turn);
    const same = part.length === 1 && longer.length === 1 && times[i] - times[i - 1] <= limit;
    if (!same) starts.push(i);
    part = same ? longer : add([], turn);
  });
  return starts;
}

/** A stop: how long nothing was turned, and which turn ended it. */
export interface Stop { before: number; ms: number }

/** Every time the solver stopped, going by the pace: `times` are the milliseconds at which each quarter turn was made. */
export function stopsAt(turns: readonly Turn[], times: readonly number[], bpm: number): Stop[] {
  const limit = (GAP_BEATS * 60_000) / bpm;
  const starts = beats(turns, times, limit);
  return starts.flatMap((turn, i) => {
    const ms = i ? times[turn] - times[starts[i - 1]] : 0;
    return ms > limit ? [{ before: turn, ms }] : [];
  });
}

/** How many times the solver stopped, going by the pace. */
export const missedBeats = (turns: string, times: readonly number[], bpm: number): number => stopsAt(parseTurns(turns), times, bpm).length;

/** Where a stop was in a go of several pairs: before the pair with this number began, or in the middle of it. */
export interface PairStop { pair: number; between: boolean; ms: number }

/** The stops of a go by pair. `firsts` are the turns that began each pair after the first one. */
export function pairStops(turns: readonly Turn[], times: readonly number[], bpm: number, firsts: readonly number[]): PairStop[] {
  return stopsAt(turns, times, bpm).map(({ before, ms }) => ({ pair: firsts.filter((first) => first <= before).length, between: firsts.includes(before), ms }));
}
