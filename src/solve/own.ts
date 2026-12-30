import { crossTurnsLeft } from '../cross';
import { HOLDS, OPPOSITE, cubeFace } from '../cube/hold';
import { type Face, type Turn, parseTurn, toPieces } from '../cube/state';
import type { TimedTurn } from './clock';

/** Which side is up. Until they've shown how they hold it, only turning it over means anything. */
export interface Side { up: Face; sure: boolean }
/** A quarter turn the cube reported, the cube after it, and how it was held. */
export interface Heard extends TimedTurn { turn: string; state: string; side: Side | null }
/** The cube before the first of those turns. */
export interface Before { state: string; side: Side | null }

/** Someone who follows a scramble makes a slip now and then, and may read on for a few turns before seeing red. */
const SLIPS = 2;
/** Turns that fit the scramble, but held another way: whoever does that is still following it. */
const FITS_HELD_WRONG = 0.75;

/**
 * Whether these turns have nothing to do with the ones that were asked for. A few that are left out, wrong or
 * too many still count as following, and so does doing all of them with the cube held another way.
 */
export function goesOwnWay(done: readonly Turn[], asked: readonly Turn[]): boolean {
  if (done.length < 4) return false;
  const [strays, ...heldWrong] = HOLDS.map((hold) => straysIn(done, asked.map(({ face, quarters }) => ({ face: cubeFace(hold, face), quarters }))));
  return strays > Math.max(SLIPS, done.length / 2) && Math.min(...heldWrong) > done.length * (1 - FITS_HELD_WRONG);
}

/** The fewest changes that make `done` the beginning of `asked`. */
function straysIn(done: readonly Turn[], asked: readonly Turn[]): number {
  let row = Array.from({ length: asked.length + 1 }, (_, i) => i);
  for (const turn of done) {
    const next = [row[0] + 1];
    asked.forEach(({ face, quarters }, i) => {
      const same = face === turn.face ? (quarters === turn.quarters ? 0 : 0.5) : 1;
      next.push(Math.min(row[i] + same, row[i + 1] + 1, next[i] + 1));
    });
    row = next;
  }
  return Math.min(...row);
}

/** Pieces that are home, of 20. */
function homeIn(state: string): number {
  const { cp, co, ep, eo } = toPieces(state);
  const home = (places: number[], twists: number[]) => places.filter((piece, i) => piece === i && !twists[i]).length;
  return home(cp, co) + home(ep, eo);
}
const MOST_HOME = 8;
const LEAST_CROSS = 3;
/** Far enough from solved to be the start of a solve. */
export const isScrambled = (state: string): boolean => homeIn(state) <= MOST_HOME && crossTurnsLeft(state) >= LEAST_CROSS;

/**
 * How often a turn brings the cross closer, leaves it as far away, or takes it further away: for someone solving
 * it, and for someone who turns at random, by how many turns it is away.
 */
const SOLVING = [0.65, 0.24, 0.11];
const SCRAMBLING = [
  [0.01, 0.5, 0.5], [0.11, 0.11, 0.78], [0.1, 0.18, 0.72], [0.08, 0.3, 0.62], [0.08, 0.4, 0.51], [0.11, 0.51, 0.38], [0.18, 0.67, 0.15], [0.43, 0.56, 0.01], [0.83, 0.16, 0.01],
];
/** Up to these many milliseconds before a turn it's quick, a moment, a pause, and above that a long one. */
const PAUSES = [800, 1_800, 5_000];
/** The same for how long they wait before a turn: in the middle of a scramble, in a cross, and before a solve. */
const WAITS = { scrambling: [0.94, 0.03, 0.02, 0.01], solving: [0.84, 0.07, 0.07, 0.02], before: [0.04, 0.12, 0.3, 0.54] };
/** All of this is counted in logarithms: above zero it speaks for solving, below for scrambling. */
const odds = (one: readonly number[], other: readonly number[]) => one.map((often, i) => Math.log(often / other[i]));
const TURN = SCRAMBLING.map((row) => odds(SOLVING, row));
const PAUSE = odds(WAITS.solving, WAITS.scrambling);
const PAUSE_BEFORE = odds(WAITS.before, WAITS.scrambling);
/** A solve can begin at any turn, but at most at one. */
const BEGINS_HERE = -3;
/** A scrambled cube that nobody has turned yet is more often solved than scrambled again. */
const BEGINS_AT_ONCE = 3;
/** Some scramble with white up and solve with yellow up. Most never turn it over, so not doing so says nothing. */
const TURNED_OVER = { sure: 2.7, unsure: 1.8 };

export const turnedOver = (before: Side | null, after: Side | null): boolean =>
  !!before && !!after && after.up === OPPOSITE[before.up] && (after.sure ? after.up === 'D' : !before.sure);

/** Where a solve may have begun: before this turn, a number of quarter turns. Its odds are against them only scrambling. */
export interface Chance { from: number; odds: number; crossDone: boolean }

interface Move { from: number; gap: number | null; state: string; side: Side | null }

/** One after another on the same side is one turn. */
function movesOf(turns: readonly Heard[]): Move[] {
  const moves: Move[] = [];
  turns.forEach(({ turn, state, arrived, side }, i) => {
    const gap = i ? arrived - turns[i - 1].arrived : null;
    const last = moves.at(-1);
    if (last && gap! < PAUSES[0] && turns[i - 1].turn[0] === turn[0]) last.state = state;
    else moves.push({ from: i, gap, state, side });
  });
  return moves;
}

const howLong = (gap: number): number => PAUSES.filter((most) => gap >= most).length;

/** Every place where a solve can have begun, for turns that don't follow a scramble. */
export function chancesOf(before: Before, turns: readonly Heard[]): Chance[] {
  const moves = movesOf(turns);
  const states = [before.state, ...moves.map(({ state }) => state)];
  const left = states.map(crossTurnsLeft);
  const chances: Chance[] = [];
  // From the last one back: what comes after a start is the same for all that are earlier.
  let [after, done] = [0, false];
  for (let i = moves.length - 1; i >= 0; i--) {
    const { from, gap, side } = moves[i];
    // What comes after the first cross says nothing about where it began.
    if (left[i + 1] === 0) [after, done] = [0, true];
    after += TURN[left[i]][1 + Math.sign(left[i + 1] - left[i])];
    if (isScrambled(states[i])) {
      const was = i ? moves[i - 1].side : before.side;
      const over = turnedOver(was, side) ? (side!.sure ? TURNED_OVER.sure : TURNED_OVER.unsure) : 0;
      chances.push({ from, crossDone: done, odds: after + over + (gap === null ? BEGINS_AT_ONCE : BEGINS_HERE + PAUSE_BEFORE[howLong(gap)]) });
    }
    if (gap !== null) after += PAUSE[howLong(gap)];
  }
  return chances;
}

/** The odds that a solve is about to begin, after this pause. */
export const aboutToStart = (pause: number, isOver: boolean): number =>
  BEGINS_HERE + PAUSE_BEFORE[howLong(pause)] + (isOver ? TURNED_OVER.sure : 0);

export const likeliest = (chances: readonly Chance[]): Chance | null =>
  chances.reduce<Chance | null>((best, chance) => (!best || chance.odds > best.odds ? chance : best), null);

export const turnsOf = (heard: readonly Pick<Heard, 'turn'>[]): Turn[] => heard.map(({ turn }) => parseTurn(turn));
