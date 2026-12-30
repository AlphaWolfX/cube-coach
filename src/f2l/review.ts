import { COLOUR, type Hold } from '../cube/hold';
import { type Face, applyTurn, parseTurn, parseTurns } from '../cube/state';
import {
  MOVES, SLOTS, type Slot, type Spot, type Spots, TOP, type TurnCode, crossDone, homeSpot, isHome, mergeTurns,
  pairName, readSpots, showsOnTop, sidesOf, together, turnCode, turnOf, undo,
} from './pieces';
import { topTurned } from './cases';
import { insteadOf } from './instead';
import { isBack, statusOf, upright } from './read';
import { type Way, waysToSolve } from './ways';

/** What a solver did for one pair, as recorded. */
export interface PairAttempt {
  /** The cube when the step before this one ended. */
  start: string;
  /** Every quarter turn, in cube names. */
  turns: string;
  /** When each turn happened, in milliseconds, on the same clock as `from`. */
  times: readonly number[];
  /** When the step before this one ended. */
  from: number;
  hold: Hold;
  /** Every change in how it was held, and the hold after it. Leave out if it isn't known. */
  holds?: readonly { at: number; hold: Hold }[];
}

/**
 * - `search`: the wait before the first turn.
 * - `pause`: stops partway through.
 * - `loop`: turns that brought the pair back to where it had been.
 * - `rotation`: turning the whole cube when there was an easy way without.
 * - `turns`: more turns than a good way takes.
 * - `slow`: no one stop to blame, but the pair took much longer than its turns should.
 */
export type CostKind = 'search' | 'pause' | 'loop' | 'rotation' | 'turns' | 'slow';

export interface Cost {
  kind: CostKind;
  /** About how much time it took, in milliseconds. */
  ms: number;
  /** The turns it's about: the first, and the one after the last, counting quarter turns from 0. */
  from: number;
  to: number;
}
/** What happened, and what to do there, if there's more to say than that. */
export interface ToldCost extends Cost { told: readonly [what: string, then?: string] }

export interface PairReview {
  slot: Slot;
  /** "blue-orange" */
  name: string;
  /** Counting a half turn as one, and a turn that was undone as two. */
  turns: number;
  /** How often the whole cube was turned round. Null if it isn't known. */
  rotations: number | null;
  /** Milliseconds from the step before to the last turn. */
  time: number;
  /** Milliseconds each turn usually took in this pair, or 700 if it was slower than that. */
  pace: number;
  /** What cost clearly more than it needed to, biggest first. */
  costs: ToldCost[];
  /** A smoother way from the same start. Null when theirs was about as good. */
  better: Way | null;
  /** One takeaway, about the biggest cost. */
  say: string;
  /** What they did and what to try there, in one sentence. Null if their way was about as short, or the same idea. */
  instead: string | null;
}

/** A stop shorter than this is only a breath. */
const SHORT_PAUSE = 700;
const SLOW = 2.5;
const UNEVEN = 1.5;
/** Turning the whole cube takes about this long before it shows, and it hides the pieces until it's done. */
const ROTATION = 400;
/** A turn or two more than the best way isn't worth mentioning. */
export const EXTRA_TURNS = 3;
/** But this many are, once someone looks at the pair itself. */
const LONGER = 2;
const SMALLEST_LOOP = 3;
/** Below this in total, the pair was fine. */
const WORTH_SAYING = 1000;
const USUAL_PACE = 300;
const SLOWEST_PACE = 700;
/**
 * What a pair should take in a 45-second solve: a short look, then steady turning. Eight
 * turns come to 6.3 seconds. Meant to be the next step up, not a fast solver's pace.
 */
const FAIR_LOOK = 1500;
const FAIR_PACE = 600;
/** This much over that is worth pointing out. */
const TOO_SLOW = 2500;

const isTop = (code: TurnCode): boolean => Math.floor(code / 3) === TOP;

export function reviewPair(attempt: PairAttempt): PairReview | null {
  const codes = parseTurns(attempt.turns).map(turnCode);
  if (!codes.length || !crossDone(attempt.start) || attempt.times.length !== codes.length) return null;
  const hold = upright(attempt.hold);
  /** The cube before each turn, and after the last. */
  const states = [attempt.start];
  for (const code of codes) states.push(applyTurn(states.at(-1)!, turnOf(code)));
  if (!crossDone(states.at(-1)!)) return null;
  const spots = states.map(readSpots);
  const done = SLOTS.map((_, slot) => slot).filter((slot) => !isHome(spots[0], slot) && isHome(spots.at(-1)!, slot));
  if (!done.length) return null;
  const slot = done[0];

  const { times, from } = attempt;
  const gap = (i: number): number => times[i] - (i ? times[i - 1] : from);
  const usual = usualGap(codes, times);
  const pace = Math.min(SLOWEST_PACE, usual);
  const rotations = attempt.holds && turnedRound(hold, attempt.holds);
  const loops = findLoops(codes, states, spots, slot);
  const inLoop = (i: number): boolean => loops.some((loop) => i > loop.from && i < loop.to);
  const ways = waysToSolve(attempt.start, SLOTS[slot], hold);
  const best = ways[0];
  const count = turnsMade(codes);
  /** A way without turning the cube, if that's best and about as short as theirs. */
  const still = best.rotation ? undefined : ways.find((way) => !way.rotation && !usesBack(way) && way.count < count + EXTRA_TURNS);
  const costs: Cost[] = [];

  // When every turn is slow, no single one of them is a stop.
  const limit = Math.max(SHORT_PAUSE, SLOW * pace, UNEVEN * usual);
  codes.forEach((_, i) => {
    if (inLoop(i)) return;
    let over = gap(i) - pace;
    const turnedAt = rotations?.find((at) => at > times[i] - gap(i) && at <= times[i]);
    if (turnedAt !== undefined && still && over > 0) {
      // From there on they had to find the pieces again, so that's part of it.
      const share = Math.min(over, times[i] - turnedAt + ROTATION);
      costs.push({ kind: 'rotation', ms: share, from: i, to: i + 1 });
      over -= share;
    }
    if (over + pace > limit) costs.push({ kind: i ? 'pause' : 'search', ms: over, from: i, to: i + 1 });
  });
  for (const loop of loops) costs.push({ kind: 'loop', ms: times[loop.to - 1] - times[loop.from] + pace, ...loop });

  const inLoops = loops.reduce((sum, loop) => sum + turnsMade(codes.slice(loop.from, loop.to)), 0);
  const time = times.at(-1)! - from;
  const slow = time - costs.reduce((sum, { ms }) => sum + ms, 0) - FAIR_LOOK - FAIR_PACE * (count - inLoops);
  const extra = done.length > 1 ? 0 : count - inLoops - best.count;
  if (extra >= EXTRA_TURNS) costs.push({ kind: 'turns', ms: extra * pace, from: 0, to: codes.length });
  if (slow >= TOO_SLOW) costs.push({ kind: 'slow', ms: slow, from: 0, to: codes.length });

  const sorted = addUp(costs);
  const has = (kind: CostKind) => costs.some((cost) => cost.kind === kind);
  const fine = sorted.reduce((sum, { ms }) => sum + ms, 0) < WORTH_SAYING;
  const better = fine ? null : has('rotation') ? still!
    : (has('loop') || has('turns')) && best.count < count ? best : null;
  return {
    slot: SLOTS[slot],
    name: pairName(SLOTS[slot]),
    turns: count,
    rotations: rotations ? rotations.length : null,
    time,
    pace,
    costs: fine ? [] : sorted.map((cost) => ({ ...cost, told: tell(cost) })),
    better,
    say: fine ? 'Clean.' : tell(sorted[0]).join(' '),
    instead: done.length === 1 && !loops.length && count - (better ?? best).count >= LONGER ? insteadOf(attempt.start, codes, better ?? best) : null,
  };

  function tell(cost: Cost): ToldCost['told'] {
    switch (cost.kind) {
      case 'search': return [`Finding this pair took ${seconds(gap(0))}.`, `Look for it ${
        SLOTS.some((_, other) => isHome(spots[0], other)) ? 'while the last one closes' : 'while you finish the cross'}.`];
      case 'pause': return [`Stopping partway cost ${seconds(cost.ms)}.`, hint(cost.from)];
      case 'loop':
        return [`${turnsMade(codes.slice(cost.from, cost.to))} turns brought the pair back to where it was.`, hint(cost.from, codes.slice(cost.from, cost.to))];
      case 'rotation': return [`No need to turn the cube: ${isBack(SLOTS[slot], hold) ? 'this pair drops in at the back'
        : `this pair goes in by opening ${COLOUR[lastOpening(still!)]}`}.`];
      case 'turns': return [`A good way takes ${best.count} turns, not ${count}.`, hint(0)];
      case 'slow': return [`${count} turns took ${seconds(time)}.`, 'Plan the whole way first, then turn without stopping.'];
    }
  }

  /** What there was to see before turn i. If `tried` is given, a wrong first opening is named. */
  function hint(i: number, tried: readonly TurnCode[] = []): string {
    const spot = spots[i][slot];
    if (!crossDone(states[i])) return whileOpen(states[i], codes.slice(states.slice(0, i).findLastIndex(crossDone), i), slot, spot);
    const status = statusOf(slot, spot);
    if (status === 'solved') return 'It was already in.';
    if (status !== 'together' && status !== 'ready') return waysToSolve(states[i], SLOTS[slot], hold, 1)[0].steps[0].say;
    const side = sideOfEdge(slot, spots[i]);
    const opened = tried.map(turnOf).find(({ face }) => face !== 'D')?.face;
    const not = opened && opened !== side ? `, not ${COLOUR[opened]}` : '';
    return status === 'together' ? `They were already together: just open ${COLOUR[side]}${not}.`
      : `The edge showed ${COLOUR[side]} on its side: open ${COLOUR[side]}${not}.`;
  }
}

/** What there was to see with a side open. `since` is the turns since the cross was last whole. */
function whileOpen(state: string, since: readonly TurnCode[], slot: number, spot: Spot): string {
  const plan = 'Before you open a side, know how you’ll close it.';
  const open = mergeTurns(since.filter((code) => !isTop(code)));
  if (!together(slot, spot) || open.length !== 1) return plan;
  const [close] = open.map(undo);
  if (!crossDone(applyTurn(state, turnOf(close)))) return plan;
  const closed = topTurned(spot).map((at) => MOVES[close][at]);
  if (closed[0] === homeSpot(slot)) return 'They were already together: only closing was left.';
  if (closed.includes(homeSpot(slot))) return 'They were already together: slide them into the gap and close.';
  if (together(slot, closed[0])) return 'They’d just met: closing keeps them together.';
  return closed.some((at) => together(slot, at)) ? 'They’d just met: slide them clear before you close.' : plan;
}

/** When another side came to the front. Tipping the cube for a look doesn't count. */
function turnedRound(start: Hold, holds: readonly { at: number; hold: Hold }[]): number[] {
  let { front } = start;
  return holds.filter(({ hold }) => {
    const before = front;
    front = upright(hold).front;
    return front !== before;
  }).map(({ at }) => at);
}

/** One cost for each kind, biggest first. It adds up, and points to where it was worst. */
function addUp(costs: readonly Cost[]): Cost[] {
  const kinds = [...new Set(costs.map(({ kind }) => kind))];
  return kinds.map((kind) => {
    const same = costs.filter((cost) => cost.kind === kind).sort((a, b) => b.ms - a.ms);
    return { ...same[0], ms: same.reduce((sum, { ms }) => sum + ms, 0) };
  }).sort((a, b) => b.ms - a.ms);
}

const usesBack = (way: Way): boolean => way.held.split(' ').some((turn) => turn.startsWith('B'));
const lastOpening = (way: Way): Face => parseTurn(way.turns.split(' ').at(-1)!).face;

/** The colour an edge on top shows on its side, which is also the side to open for it. */
const sideOfEdge = (slot: number, spots: Spots): Face =>
  sidesOf(SLOTS[slot]).find((colour) => colour !== showsOnTop(slot, spots[slot]))!;

/** Turns a hand made: a half turn is one, but a turn and undoing it are two. */
const turnsMade = (codes: readonly TurnCode[]): number => {
  let made = 0;
  for (let i = 0; i < codes.length; i++, made++) if (codes[i] === codes[i + 1]) i++;
  return made;
};

/** The usual gap between two turns. The one inside a half turn is quicker, so it isn't counted. */
function usualGap(codes: readonly TurnCode[], times: readonly number[]): number {
  const gaps = codes.flatMap((code, i) => (i && code !== codes[i - 1] ? [times[i] - times[i - 1]] : [])).sort((a, b) => a - b);
  return gaps.length ? gaps[(gaps.length - 1) >> 1] : USUAL_PACE;
}

/**
 * Where the pair left a position and came back to it, whichever way the top was turned.
 * Only looked at while the cross is whole, because every opening moves things for a moment.
 */
function findLoops(codes: readonly TurnCode[], states: readonly string[], spots: readonly Spots[], slot: number): { from: number; to: number }[] {
  const loops: { from: number; to: number }[] = [];
  const position = states.map((state, i) => (crossDone(state) ? samePlace(spots[i][slot]) : -1));
  for (let i = 0; i < codes.length; i++) {
    if (position[i] < 0) continue;
    const back = position.lastIndexOf(position[i]);
    let [from, to] = [i, back];
    while (from < to && isTop(codes[from])) from++;
    while (to > from && isTop(codes[to - 1])) to--;
    if (turnsMade(codes.slice(from, to)) >= SMALLEST_LOOP) loops.push({ from, to });
    if (back > i) i = back - 1;
  }
  return loops;
}

/** One number for a pair's position however the top layer is turned. */
const samePlace = (spot: Spot): number => Math.min(...topTurned(spot));

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
