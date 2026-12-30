import { type Hold, cubeFace, heldFace } from '../cube/hold';
import { FACES, type Face } from '../cube/state';
import {
  MOVES, SLOTS, SPOTS, type Spot, type Stickers, TOP, type TurnCode, cornerCode, cornerPlace, cornerSlot,
  cornerStickers, edgeCode, edgePlace, edgeSlot, edgeStickers, facing, homeSpot, mergeTurns, once, sidesOf, turnCode,
  turnOf, undo,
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
  /** The turn of the top just before closing. Null only when there's something inside. */
  top: TurnCode | null;
  close: TurnCode;
  /** Another slot, opened and closed while this one stays open, and the turn of the top before it. */
  inside: { before: TurnCode | null; insert: Insert } | null;
  turns: readonly TurnCode[];
  /** Where a pair's pieces end up, from every spot this can be used from. */
  to: Uint16Array;
}

function ends(turns: readonly TurnCode[], from: readonly Spot[]): Uint16Array {
  const to = new Uint16Array(SPOTS);
  for (const spot of from) to[spot] = turns.reduce((at, turn) => MOVES[turn][at], spot);
  return to;
}

const EVERY_SPOT = Array.from({ length: SPOTS }, (_, spot) => spot);

export const INSERTS: readonly Insert[] = SLOTS.flatMap((name, slot) =>
  sidesOf(name).flatMap((face) => ([1, 3] as const).map((quarters) => turnCode({ face, quarters })))
    // Of a side's two directions, one lifts the slot to the top and the other takes it away.
    .filter((open) => cornerPlace(MOVES[open][homeSpot(slot)]) >= 4)
    .flatMap((open) => [0, 1, 2].map((quarters): Insert => {
      const top = TOP * 3 + quarters;
      const turns = [open, top, undo(open)];
      return { slot, open, top, close: undo(open), inside: null, turns, to: ends(turns, EVERY_SPOT) };
    })));

/** The top left alone, or turned any way. */
const TOPS = [null, TOP * 3, TOP * 3 + 1, TOP * 3 + 2] as const;

/**
 * For a corner and edge in two different slots: one slot stays open while the other piece
 * comes out, instead of being closed only to be opened again. Both end up on top, or both
 * in the slot that was open.
 */
const nestedKnown = new Map<number, readonly Insert[]>();
const nested = (corner: number, edge: number): readonly Insert[] => once(nestedKnown, corner * 4 + edge, () => {
  const from = EVERY_SPOT.filter((spot) => cornerSlot(spot) === corner && edgeSlot(spot) === edge);
  const outers = INSERTS.filter(({ slot, top }) => (slot === corner || slot === edge) && top === TOP * 3);
  return outers.flatMap((outer) => INSERTS
    .filter(({ slot }) => slot === (outer.slot === corner ? edge : corner)
      // The first side has to leave the second slot alone, or its piece has gone somewhere else.
      && !sidesOf(SLOTS[slot]).includes(turnOf(outer.open).face))
    .flatMap((insert) => TOPS.flatMap((before) => TOPS.flatMap((top): Insert[] => {
      const turns = [outer.open, before, ...insert.turns, top, outer.close].filter((turn) => turn !== null);
      const to = ends(turns, from);
      const [cornerIn, edgeIn] = [cornerSlot(to[from[0]]), edgeSlot(to[from[0]])];
      const out = cornerIn === edgeIn && (cornerIn < 0 || cornerIn === outer.slot);
      return out ? [{ ...outer, top, inside: { before, insert }, turns, to }] : [];
    }))));
});

/** Set of slots as bits: 1 << slot. */
export type SlotSet = number;
export const slotSet = (slots: readonly number[]): SlotSet => slots.reduce((set, slot) => set | (1 << slot), 0);

const choices = new Map<number, readonly Insert[]>();
/** What can be done with the pieces here, using only these slots. */
function insertsAt(spot: Spot, open: SlotSet): readonly Insert[] {
  const [corner, edge] = [cornerSlot(spot), edgeSlot(spot)];
  const split = corner >= 0 && edge >= 0 && corner !== edge;
  return once(choices, open * 25 + (split ? corner * 4 + edge + 1 : 0), () =>
    [...INSERTS.filter(({ slot }) => open >> slot & 1), ...(split ? nested(corner, edge) : [])]);
}

/**
 * How much work a turn is, by the held side: easy right-hand turns are cheap, the bottom is
 * awkward, and the back is worse than turning the cube so that side comes to the right.
 * Judgement, to be tuned on real solves.
 */
const EFFORT: Record<Face, number> = { U: 0.7, R: 1, L: 1.15, F: 1.4, D: 2, B: 4 };
const HALF_TURN = 1.35;
/** Each extra opening is one more idea to follow. */
const EXTRA_INSERT = 0.6;
/** From the third on it's a lot to hold in mind, so it has to save more than a turn or two. */
const THIRD_INSERT = 2;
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

const priceOf = ({ slot, turns, inside }: Insert, target: number, prices: readonly number[]): number =>
  turns.reduce((sum, turn) => sum + prices[turn], EXTRA_INSERT) + (slot === target ? 0 : OTHER_SLOT)
  + (inside ? 2 * OTHER_SIDE + EXTRA_INSERT + (inside.insert.slot === target ? 0 : OTHER_SLOT) : 0);

const reachable = (spot: Spot, open: SlotSet): boolean => {
  const corner = cornerSlot(spot);
  const edge = edgeSlot(spot);
  return edgePlace(spot) >= 4 && (corner < 0 || (open >> corner & 1) === 1) && (edge < 0 || (open >> edge & 1) === 1);
};

/** How many slots it opens. */
const openingsIn = ({ inside }: Insert): number => (inside ? 2 : 1);
/** What this many more openings add if there are more than two, when some have been made already. */
const thirdPrice = (made: number, more: number): number =>
  THIRD_INSERT * (Math.max(2, made + more) - Math.max(2, made));

/**
 * The least work from every spot to the goals, after 0, 1, and 2 or more openings. Turns
 * that join up between two inserts can still save a little.
 */
type WorkTable = readonly Float64Array[];

function workTable(goals: readonly Spot[], slot: number, open: SlotSet, prices: readonly number[]): WorkTable {
  const tables = [0, 1, 2].map(() => {
    const work = new Float64Array(SPOTS).fill(Infinity);
    for (const goal of goals) work[goal] = 0;
    return work;
  });
  const costs = new Map<readonly Insert[], Float64Array>();
  const spots = EVERY_SPOT.filter((spot) => reachable(spot, open)).map((spot) => {
    const inserts = insertsAt(spot, open);
    return { spot, inserts, cost: once(costs, inserts, () => Float64Array.from(inserts, (insert) => priceOf(insert, slot, prices))) };
  });
  const inserted = new Float64Array(SPOTS).fill(Infinity);
  /** Looks one insert further. True if that found anything better. */
  const improve = (made: number): boolean => {
    const work = tables[made];
    const [afterOne, afterTwo] = [1, 2].map((more) => tables[Math.min(2, made + more)]);
    const [priceOne, priceTwo] = [1, 2].map((more) => thirdPrice(made, more));
    for (const { spot, inserts, cost } of spots) {
      let best = Infinity;
      for (let i = 0; i < inserts.length; i++) {
        const { inside, to } = inserts[i];
        const sum = cost[i] + (inside ? priceTwo + afterTwo[to[spot]] : priceOne + afterOne[to[spot]]);
        if (sum < best) best = sum;
      }
      inserted[spot] = best;
    }
    let better = false;
    for (const { spot } of spots) {
      let best = inserted[spot];
      for (let top = TOP * 3; top < TOP * 3 + 3; top++) best = Math.min(best, prices[top] + inserted[MOVES[top][spot]]);
      if (best < work[spot] - 1e-9) { work[spot] = best; better = true; }
    }
    return better;
  };
  while (improve(2));
  improve(1);
  improve(0);
  return tables;
}

/** The work that's left from a spot, once this many openings have been made. */
type Left = (made: number, spot: Spot) => number;
const leftIn = (tables: WorkTable, seen: ArrayLike<Spot> = EVERY_SPOT): Left => (made, spot) => tables[Math.min(2, made)][seen[spot]];

/** Tables are made for one way of holding the cube. The others are the same thing turned round. */
const USUAL: Hold = { up: 'D', front: 'F' };
/** The slot that's where this one is, when the cube is held the usual way. */
const seenSlot = (slot: number, hold: Hold): number => {
  const sides = sidesOf(SLOTS[slot]).map((side) => cubeFace(USUAL, heldFace(hold, side)));
  return SLOTS.findIndex((name) => sidesOf(name).every((side) => sides.includes(side)));
};
const seenSpots = new Map<string, Uint16Array>();
/** Where each spot of a pair would be, seen the same way. */
const seenFrom = (slot: number, hold: Hold): Uint16Array => once(seenSpots, `${slot} ${hold.up}${hold.front}`, () => {
  const seen = seenSlot(slot, hold);
  // Where the two pieces' colours face says which spot it is.
  const look = (stickers: Stickers, turn: (face: Face) => Face): string =>
    FACES.filter((colour) => stickers[colour] !== undefined).map((colour) => turn(colour) + turn(facing(stickers, colour))).sort().join();
  const turned = (face: Face): Face => cubeFace(USUAL, heldFace(hold, face));
  const corners = new Map(CODES.map((code) => [look(cornerStickers(seen, code * 24), (face) => face), code]));
  const edges = new Map(CODES.map((code) => [look(edgeStickers(seen, code), (face) => face), code]));
  const corner = CODES.map((code) => corners.get(look(cornerStickers(slot, code * 24), turned))!);
  const edge = CODES.map((code) => edges.get(look(edgeStickers(slot, code), turned))!);
  return Uint16Array.from(EVERY_SPOT, (spot) => corner[cornerCode(spot)] * 24 + edge[edgeCode(spot)]);
});
const CODES = Array.from({ length: 24 }, (_, code) => code);

const homeTables = new Map<string, WorkTable>();
/** The work left to bring a pair home. `hold` has yellow up. */
function leftToHome(slot: number, open: SlotSet, hold: Hold): Left {
  const seen = seenSlot(slot, hold);
  const seenOpen = slotSet(SLOTS.map((_, each) => each).filter((each) => open >> each & 1).map((each) => seenSlot(each, hold)));
  const tables = once(homeTables, `${seen} ${seenOpen}`, () => workTable([homeSpot(seen)], seen, seenOpen, pricesFor(USUAL)));
  return leftIn(tables, seenFrom(slot, hold));
}

/** An insert and the turn of the top before it, or null. */
export interface Part { before: TurnCode | null; insert: Insert }
export interface Path { parts: Part[]; turns: TurnCode[]; work: number }

function search(from: Spot, leftFrom: Left, slot: number, open: SlotSet, hold: Hold, margin: number, most: number): Path[] {
  if (!Number.isFinite(leftFrom(0, from))) return [];
  const prices = pricesFor(hold);
  const found = new Map<string, Path>();
  let limit = most + EXTRA_INSERT;
  const parts: Part[] = [];

  const visit = (spot: Spot, work: number, made: number): void => {
    if (leftFrom(0, spot) === 0 && parts.length) {
      const turns = mergeTurns(parts.flatMap(({ before, insert }) => [...(before === null ? [] : [before]), ...insert.turns]));
      const key = turns.join();
      const total = work - EXTRA_INSERT;
      if (total < (found.get(key)?.work ?? Infinity)) found.set(key, { parts: [...parts], turns, work: total });
      limit = Math.min(limit, work + margin);
      return;
    }
    if (parts.length === 5) return;
    const last = parts.at(-1)?.insert.close;
    const inserts = insertsAt(spot, open);
    // Whatever only turning the top could do isn't worth opening a slot for.
    const topOnly = TOPS.map((top) => (top === null ? spot : MOVES[top][spot]));
    const steps: { insert: Insert; before: TurnCode | null; next: Spot; work: number; least: number }[] = [];
    // Turning the top first does nothing for a pair that's all in slots.
    for (const before of cornerSlot(spot) >= 0 && edgeSlot(spot) >= 0 ? [null] : TOPS) {
      const at = before === null ? spot : MOVES[before][spot];
      for (const insert of inserts) {
        const next = insert.to[at];
        const left = leftFrom(made + openingsIn(insert), next);
        // Closing and opening the same way is just a longer turn of the top.
        if (before === null && last !== undefined && insert.open === undo(last)) continue;
        let price = priceOf(insert, slot, prices) + thirdPrice(made, openingsIn(insert));
        if (before !== null) price += prices[before];
        else if (insert.open === last) price += prices[insert.open] * (HALF_TURN - 2);
        if (last !== undefined && Math.floor(last / 3) !== Math.floor(insert.open / 3)) price += OTHER_SIDE;
        // The table can't see that this closing turn might join up with the next opening.
        const least = work + price + left - (left ? prices[insert.close] * (2 - HALF_TURN) : 0);
        if (least > limit + 1e-9 || topOnly.includes(next)) continue;
        // Lining up the top first is a waste when turning it more while the slot is open does the same.
        if (before !== null && inserts.some(({ open, to }) => open === insert.open && to[spot] === next)) continue;
        steps.push({ insert, before, next, work: work + price, least });
      }
    }
    // Best first, so the limit is tight from the start.
    steps.sort((a, b) => a.least - b.least);
    for (const { insert, before, next, work: sum, least } of steps) {
      if (least > limit + 1e-9) break;
      parts.push({ before, insert });
      visit(next, sum, made + openingsIn(insert));
      parts.pop();
    }
  };
  visit(from, 0, 0);
  return [...found.values()].filter(({ work }) => work <= limit - EXTRA_INSERT + 1e-9)
    .sort((a, b) => a.work - b.work || a.turns.length - b.turns.length);
}

/**
 * Ways to bring a pair home, easiest first: those at most `margin` more work than the
 * easiest, and at most `most` in all. `hold` has yellow up.
 */
export const pathsHome = (slot: number, from: Spot, open: SlotSet, hold: Hold, margin: number, most = Infinity): Path[] =>
  search(from, leftToHome(slot, open, hold), slot, open, hold, margin, most);

/** The same, to any of these spots. */
export const pathsTo = (goals: readonly Spot[], slot: number, from: Spot, open: SlotSet, hold: Hold, margin: number): Path[] =>
  search(from, leftIn(workTable(goals, slot, open, pricesFor(hold))), slot, open, hold, margin, Infinity);
