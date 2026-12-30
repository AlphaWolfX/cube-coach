import { type Hold, heldFace } from '../cube/hold';
import { SOLVED, applyTurns } from '../cube/state';
import { ELSEWHERE, type Level, caseOf, pairCases, spotsByCase, topTurned } from './cases';
import {
  SLOTS, type Slot, type Spot, type Spots, TOP, type TurnCode, cornerSlot, crossDone, edgeSlot, mergeTurns, moveSpots,
  pairName, readSpots, slotIndex, turnOf, undo,
} from './pieces';
import { statusOf, upright } from './read';
import { INSERTS, pathsTo, slotSet } from './search';
import { cubeNames, findWays, heldNames, openSlots } from './ways';

/** What to practise. Anything left out is picked at random. */
export interface PairWish {
  slot?: Slot;
  /** An id from `pairCases`, or "elsewhere" for a piece trapped in another slot. */
  case?: string;
  /** Used when no case is given. */
  level?: Level;
  /** Exactly as it lies in this cube, instead of any of those. Needs its cross done. */
  like?: string;
}

/** A cube to practise on, with the cross done. */
export interface PairPractice {
  state: string;
  /**
   * Turns that lead there from the cube as it is, usually 7 to 12. Null when its cross isn't done:
   * then ask the scrambler for a path to `state`, which takes about 20.
   */
  setup: { turns: string; held: string; count: number } | null;
}

export interface OnePair extends PairPractice { slot: Slot; name: string; case: string }

/**
 * How much harder than the easiest a setup may be: enough for some variety, or more if
 * the easy ones all give the answer away.
 */
const SETUP_MARGINS = [1, 8];
const SETUP_CHOICES = 4;

const pick = <T>(list: readonly T[], random: () => number): T => list[Math.floor(random() * list.length)];

/** With the cross done, pairs can be moved around it. Otherwise start from a solved cube. */
const startFrom = (state: string): string => (crossDone(state) ? state : SOLVED);

function finish(state: string, turns: readonly TurnCode[], hold: Hold): PairPractice {
  const merged = mergeTurns(turns);
  return {
    state: applyTurns(startFrom(state), cubeNames(merged)),
    setup: crossDone(state) ? { turns: cubeNames(merged), held: heldNames(hold, merged), count: merged.length } : null,
  };
}

/** Turns of the top before the first opening don't change what a way is. */
const withoutLeadingTop = (turns: readonly TurnCode[]): string =>
  turns.slice(turns.findIndex((turn) => Math.floor(turn / 3) !== TOP)).join();

/** Where the pair may lie: any of these will do. */
function goalsFor(slot: number, { like, case: asked, level: wanted }: PairWish, random: () => number): readonly Spot[] {
  if (like) return [readSpots(like)[slot]];
  const id = asked ?? pick(pairCases().filter(({ level }) => !wanted || level === wanted), random).id;
  const targets = spotsByCase(slot).get(id);
  if (!targets) throw new Error(`Not a pair case: "${id}"`);
  // A case is one position with the top turned four ways. Trapped pieces have many, so choose one.
  return id === ELSEWHERE ? topTurned(pick(targets, random)) : targets;
}

/**
 * Sets up one pair. The cross stays done, and so does every other solved pair, unless the
 * case needs a piece trapped in one. `random` gives numbers from 0 up to 1.
 */
export function practicePair(state: string, hold: Hold, wish: PairWish, random: () => number): OnePair {
  const held = upright(hold);
  const slot = wish.slot ? slotIndex(wish.slot) : Math.floor(random() * SLOTS.length);
  const goals = goalsFor(slot, wish, random);
  const trapped = [cornerSlot(goals[0]), edgeSlot(goals[0])].filter((at) => at >= 0);

  const spots = readSpots(startFrom(state));
  const open = openSlots(spots) | slotSet([slot, ...trapped]);
  const top = wish.like ? 0 : Math.floor(random() * 4);
  // Undoing the setup shouldn't be the answer. For a pair that's one opening from solved, it can't be helped.
  const givesAway = (turns: readonly TurnCode[]): boolean => {
    const [best] = findWays(moveSpots(spots, turns), slot, held, 0);
    return withoutLeadingTop([...turns].reverse().map(undo)) === withoutLeadingTop(best.path.turns);
  };
  let setups: TurnCode[][] = [];
  for (const margin of SETUP_MARGINS) {
    setups = pathsTo(goals, slot, spots[slot], open, held, margin).map(({ turns }) => (top ? [...turns, TOP * 3 + top - 1] : turns));
    const fresh = setups.filter((turns) => !givesAway(turns));
    if (fresh.length) { setups = fresh.slice(0, SETUP_CHOICES); break; }
  }
  const practice = finish(state, pick(setups, random), held);
  return { ...practice, slot: SLOTS[slot], name: pairName(SLOTS[slot]), case: caseOf(practice.state, SLOTS[slot])! };
}

/** Mixes are made until this many are as asked, and the shortest is used. */
const ENOUGH = 6;
const TRIES = 200;

/**
 * Mixes up all four pairs, to practise choosing and looking ahead. Easy ones have a pair
 * that's one opening away; hard ones don't.
 */
export function practiceAll(state: string, hold: Hold, easy: boolean, random: () => number): PairPractice {
  const held = upright(hold);
  const spots = readSpots(startFrom(state));
  let best: { turns: TurnCode[]; misses: number } | null = null;
  let good = 0;
  for (let i = 0; i < TRIES && good < ENOUGH; i++) {
    const slots = shuffled([0, 1, 2, 3], random);
    // The pair that's taken out last always comes out together, so a hard one needs another opening to split it.
    if (!easy) slots.push(pick(slots, random));
    const turns = mergeTurns(slots.flatMap((slot) => {
      const insert = pick(INSERTS.filter((each) => each.slot === slot && heldFace(held, turnOf(each.open).face) !== 'B'), random);
      const top = Math.floor(random() * 4);
      return [...(top ? [TOP * 3 + top - 1] : []), ...insert.turns];
    }));
    const misses = missesFor(moveSpots(spots, turns), easy);
    if (!misses) good++;
    if (!best || misses < best.misses || (misses === best.misses && turns.length < best.turns.length)) best = { turns, misses };
  }
  return finish(state, best!.turns, held);
}

/** How far a cube is from what was asked for: four unsolved pairs, with an easy one or without. */
function missesFor(spots: Spots, easy: boolean): number {
  const statuses = spots.map((spot, slot) => statusOf(slot, spot));
  const near = statuses.filter((status) => status === 'together' || status === 'ready').length;
  return statuses.filter((status) => status === 'solved').length * 4 + (easy ? (near ? 0 : 1) : near);
}

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const left = [...list];
  return list.map(() => left.splice(Math.floor(random() * left.length), 1)[0]);
}

