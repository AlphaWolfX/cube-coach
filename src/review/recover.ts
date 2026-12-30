import { CORNER_SLOTS, EDGE_SLOTS, FACES, SOLVED, type Turn, applyTurn, invertTurn, isSolved, toPieces } from '../cube/state';
import { HALF_TURN_MS } from './moves';

export interface Recovered { turns: Turn[]; /** When each arrived. Null for those that were put back. */ times: (number | null)[] }

const QUARTERS: readonly Turn[] = FACES.flatMap((face) => ([1, 3] as const).map((quarters) => ({ face, quarters })));
/** Tried from both sides of the gap, so this finds up to twice as many turns lost in a row. */
const FROM_EACH_SIDE = 2;

/** Turns to put in before the turn that is now `at`. */
interface Missing { at: number; turns: Turn[] }

/**
 * Bluetooth sometimes loses turns. If the cube ended up solved, the start plus the turns that
 * did arrive meet the finish worked backwards, except where some are missing. Finds up to
 * four quarter turns lost in one place, or one in each of two places; null if that doesn't
 * explain it. Of several explanations, it takes the one where the cube was silent longest.
 */
export function recover(start: string, turns: readonly Turn[], times: readonly number[]): Recovered | null {
  const forwards = [start];
  for (const turn of turns) forwards.push(applyTurn(forwards[forwards.length - 1], turn));
  if (isSolved(forwards[turns.length])) return { turns: [...turns], times: [...times] };

  // How long the cube was silent around each place where turns may be missing.
  const silence = forwards.map((_, i) => (times[i] ?? times[i - 1] ?? 0) - (times[i - 1] ?? 0));
  const missing = oneGap(forwards, turns, silence, 1, 2) ?? twoGaps(start, turns, silence)
    ?? oneGap(forwards, turns, silence, 3, 2 * FROM_EACH_SIDE);
  if (!missing) return null;
  const found: Recovered = { turns: [...turns], times: [...times] };
  for (const { at, turns: lost } of [...missing].sort((a, b) => b.at - a.at)) {
    found.turns.splice(at, 0, ...lost);
    found.times.splice(at, 0, ...lost.map(() => null));
  }
  return found;
}

/**
 * Guesses when the turns that were put back were made: a usual `beat` apart. Any longer silence
 * was a stop where a step ended (`cuts`), or else before the next turn that did arrive.
 */
export function fillTimes(times: readonly (number | null)[], cuts: ReadonlySet<number>, beat: number): number[] {
  const usual = Math.min(beat, HALF_TURN_MS);
  const filled: number[] = [];
  for (let i = 0; i < times.length; i++) {
    const arrived = times[i];
    if (arrived !== null) { filled.push(arrived); continue; }
    let next = i;
    while (next < times.length && times[next] === null) next++;
    let now = filled[i - 1] ?? 0;
    // One gap before each lost turn, and one before the turn after them.
    const gaps = Array.from({ length: next - i + 1 }, (_, n) => i + n);
    const silence = Math.max(0, (times[next] ?? now) - now);
    const spare = Math.max(0, silence - usual * gaps.length);
    const stops = gaps.filter((at) => cuts.has(at));
    if (!stops.length) stops.push(next);
    for (const at of gaps.slice(0, -1)) {
      now += (silence - spare) / gaps.length + (stops.includes(at) ? spare / stops.length : 0);
      filled.push(Math.round(now));
    }
    i = next - 1;
  }
  return filled;
}

/** Between `least` and `most` turns lost in a row. */
function oneGap(
  forwards: readonly string[], turns: readonly Turn[], silence: readonly number[], least: number, most: number,
): Missing[] | null {
  const backwards = [SOLVED];
  for (let i = turns.length - 1; i >= 0; i--) backwards.unshift(applyTurn(backwards[0], invertTurn(turns[i])));
  const after = forwards.map((state) => reach(state));
  const before = backwards.map((state) => reach(state));
  for (let count = least; count <= most; count++) {
    let best: Missing | null = null;
    for (let at = 0; at <= turns.length; at++) {
      const missing = join(after[at](Math.ceil(count / 2)), before[at](Math.floor(count / 2)));
      if (missing && (!best || silence[at] > silence[best.at])) best = { at, turns: missing };
    }
    if (best) return [best];
  }
  return null;
}

type Ways = Map<string, Turn[]>;

/** Every state exactly so many quarter turns away, worked out when first needed. */
function reach(state: string): (distance: number) => Ways {
  const rings: Ways[] = [new Map([[state, []]])];
  return (distance) => {
    while (rings.length <= distance) {
      const next: Ways = new Map();
      for (const [from, way] of rings[rings.length - 1]) {
        for (const turn of QUARTERS) {
          const to = applyTurn(from, turn);
          if (!rings.some((ring) => ring.has(to))) next.set(to, [...way, turn]);
        }
      }
      rings.push(next);
    }
    return rings[distance];
  };
}

function join(ahead: Ways, behind: Ways): Turn[] | null {
  for (const [state, back] of behind) {
    const way = ahead.get(state);
    if (way) return [...way, ...[...back].reverse().map(invertTurn)];
  }
  return null;
}

/** Where every sticker belongs, by where it is now. One letter for each, so that turns work on it as on any state. */
type Places = string;
const FIRST = 256;
const placesOf = (state: string): Places => {
  const places = [...SOLVED].map((_, i) => FIRST + i);
  const { cp, co, ep, eo } = toPieces(state);
  const read = (slots: readonly (readonly number[])[], pieces: number[], twists: number[]) => slots.forEach((slot, s) =>
    slots[pieces[s]].forEach((home, i) => { places[slot[(i + twists[s]) % slot.length]] = FIRST + home; }));
  read(CORNER_SLOTS, cp, co);
  read(EDGE_SLOTS, ep, eo);
  return String.fromCharCode(...places);
};
/** First `a`, then `b`. */
const chain = (a: Places, b: Places): Places => Array.from(b, (_, i) => a[b.charCodeAt(i) - FIRST]).join('');
const undo = (a: Places): Places => {
  const back = new Array<string>(a.length);
  for (let i = 0; i < a.length; i++) back[a.charCodeAt(i) - FIRST] = String.fromCharCode(FIRST + i);
  return back.join('');
};

/**
 * One turn lost in each of two places. Putting a turn back partway moves the finish in a way
 * that depends only on that turn and place. So all of those are listed once, and then every
 * one is looked up against what the other would have to be. That's quick however long the solve.
 */
function twoGaps(start: string, turns: readonly Turn[], silence: readonly number[]): Missing[] | null {
  const states = [placesOf(start)];
  for (const turn of turns) states.push(applyTurn(states[states.length - 1], turn));
  const toFinish = undo(states[turns.length]);
  const shifts = states.flatMap((state, at) => QUARTERS.map((turn) => ({ at, turn, shift: chain(applyTurn(state, turn), undo(state)) })));
  const known = new Map<string, typeof shifts>();
  for (const one of shifts) known.set(one.shift, [...(known.get(one.shift) ?? []), one]);
  let best: [typeof shifts[number], typeof shifts[number]] | null = null;
  const waited = (pair: typeof best) => (pair ? silence[pair[0].at] + silence[pair[1].at] : -1);
  for (const first of shifts) {
    for (const second of known.get(chain(undo(first.shift), toFinish)) ?? []) {
      if (second.at > first.at && waited([first, second]) > waited(best)) best = [first, second];
    }
  }
  return best && best.map(({ at, turn }) => ({ at, turns: [turn] }));
}
