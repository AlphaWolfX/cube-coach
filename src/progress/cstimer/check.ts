import { HOLDS, SCRAMBLE_HOLD, cubeFace } from '../../cube/hold';
import { FACES, type Face, SOLVED, applyTurn, applyTurns, isSolved, parseTurn } from '../../cube/state';
import type { Recording } from '../../solve/solve';
import type { Row } from './read';

const PLACES = Array.from({ length: 54 }, (_, i) => i);
const asText = String.fromCharCode(...PLACES.map((i) => 65 + i));

/** For each turn, where every sticker comes from. Quicker than building a state for thousands of scrambles. */
const sources = new Map(FACES.flatMap((face) => ['', '2', "'"].map((kind) =>
  [face + kind, [...applyTurn(asText, parseTurn(face + kind))].map((sticker) => sticker.charCodeAt(0) - 65)])));

const sideOf = (place: number) => Math.floor(place / 9);
const EDGES = PLACES.filter((i) => (i % 9) % 2 === 1);
const CORNERS = PLACES.filter((i) => (i % 9) % 2 === 0 && i % 9 !== 4);
/** Both stickers of the four edges around each side, which are the edges that turning it moves. */
const CROSSES = FACES.map((face) => EDGES.filter((i) => sources.get(face)![i] !== i));

/**
 * Whether these turns scramble a whole 3x3, not a 2x2 or practice of a single step. Such
 * practice leaves a cross or all corners done; a real scramble does so once in about 30,000.
 */
export function isWholeCube(turns: readonly string[]): boolean {
  if (turns.length < 14 || new Set(turns.map(([face]) => face)).size < 4) return false;
  let from = PLACES;
  for (const turn of turns) from = sources.get(turn)!.map((source) => from[source]);
  return ![...CROSSES, CORNERS].some((stickers) => stickers.every((i) => sideOf(from[i]) === sideOf(i)));
}

/** csTimer guesses when a lost turn happened, and can end up a little before the turn before it. Milliseconds. */
const MOST_BACK = 1_000;

/** The recording of a solve done with a smart cube, if its turns really solve the scramble. */
export function readRecording(id: string, { scramble, turns, time }: Row): Recording | null {
  const steps: { turn: string; at: number }[] = [];
  for (const text of turns.split(/\s+/)) {
    const [, face, kind, at] = /^([URFDLB])([2']?)@(-?\d+)$/.exec(text) ?? [];
    const before = steps[steps.length - 1]?.at ?? 0;
    if (!face || Number(at) < before - MOST_BACK) return null;
    const step = { turn: kind === "'" ? `${face}'` : face, at: Math.max(before, Number(at)) };
    steps.push(step, ...(kind === '2' ? [step] : []));
  }
  const last = steps.length - 1;
  if (!scramble || steps[0].at > 100 || Math.abs(steps[last].at - time) > 100) return null;

  const start = applyTurns(SOLVED, scramble);
  // csTimer can be set to name turns by position, so find the way of holding the cube that makes them right.
  for (const hold of [SCRAMBLE_HOLD, ...HOLDS]) {
    const named = steps.map(({ turn }) => cubeFace(hold, turn[0] as Face) + turn.slice(1)).join(' ');
    if (!isSolved(applyTurns(start, named))) continue;
    const times = steps.map(({ at }, i) => (i === 0 ? 0 : i === last ? time : Math.min(at, time)));
    return { id, start, turns: named, times, tilt: [], cube: 'csTimer' };
  }
  return null;
}
