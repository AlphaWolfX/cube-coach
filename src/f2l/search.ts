import { type Hold, heldFace } from '../cube/hold';
import type { Face } from '../cube/state';
import {
  MOVES, SLOTS, SPOTS, type Spot, TOP, type TurnCode, cornerPlace, cornerSlot, edgePlace, edgeSlot, homeSpot,
  mergeTurns, once, sidesOf, turnCode, turnOf, undo,
} from './pieces';

/**
 * Everything here is built from one move: open a side of a slot, turn the top, close it.
 * Only that slot and the top layer change, so the cross and the other slots are safe.
 * Between two of those the top can turn freely.
 */
export interface Insert {
  /** The slot it opens, 0 to 3. */
  slot: number;
  open: TurnCode;
  top: TurnCode;
  close: TurnCode;
  /** Where a pair's pieces end up, from wherever they are. */
  to: Uint16Array;
}

export const INSERTS: readonly Insert[] = SLOTS.flatMap((name, slot) =>
  sidesOf(name).flatMap((face) => ([1, 3] as const).map((quarters) => turnCode({ face, quarters })))
    // Of a side's two directions, one lifts the slot to the top and the other takes it away.
    .filter((open) => cornerPlace(MOVES[open][homeSpot(slot)]) >= 4)
    .flatMap((open) => [0, 1, 2].map((quarters): Insert => {
      const top = TOP * 3 + quarters;
      const close = undo(open);
      const to = Uint16Array.from({ length: SPOTS }, (_, spot) => MOVES[close][MOVES[top][MOVES[open][spot]]]);
      return { slot, open, top, close, to };
    })));

/** Set of slots as bits: 1 << slot. */
export type SlotSet = number;
export const slotSet = (slots: readonly number[]): SlotSet => slots.reduce((set, slot) => set | (1 << slot), 0);

/**
 * How much work a turn is, by the held side: easy right-hand turns are cheap, the back
 * and the bottom are awkward. Judgement, to be tuned on real solves.
 */
const EFFORT: Record<Face, number> = { U: 0.7, R: 1, L: 1.15, F: 1.4, D: 2, B: 2.6 };
const HALF_TURN = 1.35;
/** Each extra insert is one more idea to follow. */
const EXTRA_INSERT = 0.6;
/** Moving to another side of the cube shifts the fingers. */
const OTHER_SIDE = 0.3;
/** Borrowing a slot that isn't the pair's own takes more thought. */
const OTHER_SLOT = 0.5;

const prices = new Map<string, readonly number[]>();
const pricesFor = (hold: Hold): readonly number[] => once(prices, hold.up + hold.front, () =>
  Array.from({ length: 18 }, (_, code) => {
    const { face, quarters } = turnOf(code);
    return EFFORT[heldFace(hold, face)] * (quarters === 2 ? HALF_TURN : 1);
  }));

const priceOf = ({ slot, open, top, close }: Insert, target: number, prices: readonly number[]): number =>
  prices[open] + prices[top] + prices[close] + EXTRA_INSERT + (slot === target ? 0 : OTHER_SLOT);

const reachable = (spot: Spot, open: SlotSet): boolean => {
  const corner = cornerSlot(spot);
  const edge = edgeSlot(spot);
  return edgePlace(spot) >= 4 && (corner < 0 || (open >> corner & 1) === 1) && (edge < 0 || (open >> edge & 1) === 1);
};

/** The least work from every spot to the goals. Turns that join up between two inserts can still save a little. */
function workTable(goals: readonly Spot[], slot: number, open: SlotSet, prices: readonly number[]): Float64Array {
  const work = new Float64Array(SPOTS).fill(Infinity);
  for (const goal of goals) work[goal] = 0;
  const spots = Array.from({ length: SPOTS }, (_, spot) => spot).filter((spot) => reachable(spot, open));
  const inserts = INSERTS.filter(({ slot }) => open >> slot & 1);
  const costs = inserts.map((insert) => priceOf(insert, slot, prices));
  const inserted = new Float64Array(SPOTS).fill(Infinity);
  for (let changed = true; changed;) {
    changed = false;
    for (const spot of spots) {
      let best = Infinity;
      for (let i = 0; i < inserts.length; i++) best = Math.min(best, costs[i] + work[inserts[i].to[spot]]);
      inserted[spot] = best;
    }
    for (const spot of spots) {
      let best = inserted[spot];
      for (let top = TOP * 3; top < TOP * 3 + 3; top++) best = Math.min(best, prices[top] + inserted[MOVES[top][spot]]);
      if (best < work[spot] - 1e-9) { work[spot] = best; changed = true; }
    }
  }
  return work;
}

const homeTables = new Map<string, Float64Array>();
const homeTable = (slot: number, open: SlotSet, hold: Hold): Float64Array =>
  once(homeTables, `${slot} ${open} ${hold.up}${hold.front}`, () => workTable([homeSpot(slot)], slot, open, pricesFor(hold)));

/** An insert and the turn of the top before it, or null. */
export interface Part { before: TurnCode | null; insert: Insert }
export interface Path { parts: Part[]; turns: TurnCode[]; work: number }

function search(from: Spot, table: Float64Array, slot: number, open: SlotSet, hold: Hold, margin: number, most: number): Path[] {
  if (!Number.isFinite(table[from])) return [];
  const prices = pricesFor(hold);
  const inserts = INSERTS.filter(({ slot }) => open >> slot & 1);
  const found = new Map<string, Path>();
  let limit = most + EXTRA_INSERT;
  const parts: Part[] = [];

  const visit = (spot: Spot, work: number): void => {
    if (table[spot] === 0 && parts.length) {
      const turns = mergeTurns(parts.flatMap(({ before, insert }) =>
        [...(before === null ? [] : [before]), insert.open, insert.top, insert.close]));
      const key = turns.join();
      const total = work - EXTRA_INSERT;
      if (total < (found.get(key)?.work ?? Infinity)) found.set(key, { parts: [...parts], turns, work: total });
      limit = Math.min(limit, work + margin);
      return;
    }
    const last = parts.at(-1)?.insert.close;
    // Whatever only turning the top could do isn't worth opening a slot for.
    const topOnly = [spot, ...[0, 1, 2].map((q) => MOVES[TOP * 3 + q][spot])];
    const steps: { insert: Insert; before: TurnCode | null; next: Spot; work: number }[] = [];
    for (const before of [null, TOP * 3, TOP * 3 + 1, TOP * 3 + 2]) {
      const at = before === null ? spot : MOVES[before][spot];
      for (const insert of inserts) {
        const next = insert.to[at];
        if (table[next] === Infinity || topOnly.includes(next)) continue;
        // Closing and opening the same way is just a longer turn of the top.
        if (before === null && last !== undefined && insert.open === undo(last)) continue;
        // Nor is lining up the top first, when turning it more while the slot is open does the same.
        if (before !== null && inserts.some(({ open, to }) => open === insert.open && to[spot] === next)) continue;
        let price = priceOf(insert, slot, prices);
        if (before !== null) price += prices[before];
        else if (insert.open === last) price += prices[insert.open] * (HALF_TURN - 2);
        if (last !== undefined && Math.floor(last / 3) !== Math.floor(insert.open / 3)) price += OTHER_SIDE;
        steps.push({ insert, before, next, work: work + price });
      }
    }
    // Best first, so the limit is tight from the start.
    steps.sort((a, b) => a.work + table[a.next] - b.work - table[b.next]);
    for (const { insert, before, next, work: sum } of steps) {
      // The table can't see that this closing turn might join up with the next opening.
      const joining = table[next] ? prices[insert.close] * (2 - HALF_TURN) : 0;
      if (sum + table[next] - joining > limit + 1e-9 || parts.length === 5) continue;
      parts.push({ before, insert });
      visit(next, sum);
      parts.pop();
    }
  };
  visit(from, 0);
  return [...found.values()].filter(({ work }) => work <= limit - EXTRA_INSERT + 1e-9)
    .sort((a, b) => a.work - b.work || a.turns.length - b.turns.length);
}

/**
 * Ways to bring a pair home, easiest first: those at most `margin` more work than the
 * easiest, and at most `most` in all.
 */
export const pathsHome = (slot: number, from: Spot, open: SlotSet, hold: Hold, margin: number, most = Infinity): Path[] =>
  search(from, homeTable(slot, open, hold), slot, open, hold, margin, most);

/** The same, to any of these spots. */
export const pathsTo = (goals: readonly Spot[], slot: number, from: Spot, open: SlotSet, hold: Hold, margin: number): Path[] =>
  search(from, workTable(goals, slot, open, pricesFor(hold)), slot, open, hold, margin, Infinity);
