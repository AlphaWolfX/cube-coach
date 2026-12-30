import { COLOUR, type Hold, cubeFace, heldFace, rotateHold, toHeld } from '../cube/hold';
import { formatTurns } from '../cube/state';
import { type Idea, explain } from './explain';
import {
  MOVES, SLOTS, type Slot, type Spots, type TurnCode, cornerSlot, crossDone, edgeSlot, isHome, readSpots,
  slotIndex, turnOf,
} from './pieces';
import { isBack, upright } from './read';
import { type Insert, type Path, type SlotSet, pathsHome, slotSet } from './search';

export const cubeNames = (turns: readonly TurnCode[]): string => formatTurns(turns.map(turnOf));
export const heldNames = (hold: Hold, turns: readonly TurnCode[]): string => formatTurns(toHeld(hold, turns.map(turnOf)));

/** Turning the whole cube, before the first turn. */
export interface Rotation { text: 'y' | 'y2' | "y'"; say: string }

/** A few turns and the one sentence that explains them. */
export interface Step {
  idea: Idea;
  /** In cube names. */
  turns: string;
  /** The same turns as held in the way's hold. */
  held: string;
  /** Fourteen words at most. Sides are named by colour. */
  say: string;
  /** Names the idea, not the case, so a sentence that's been learned can be left out. */
  key: string;
}

/** One way to solve a pair. The cross and every solved pair stay solved. */
export interface Way {
  slot: Slot;
  /** Nearly always null. */
  rotation: Rotation | null;
  /** How the cube is held for the turns, and afterwards. */
  hold: Hold;
  /** What to do, in cube names. */
  turns: string;
  /** What to do, as held in `hold`. */
  held: string;
  /** Turns, counting a half turn as one. */
  count: number;
  /** How hard it is: turns, how they feel, ideas to follow and rotations. Only for comparing. */
  effort: number;
  /**
   * In order. When one step ends with the turn the next begins with, `turns` above joins
   * them and the steps don't: R' U' R2 U2 R' is R' U' R, then R U2 R'.
   */
  steps: Step[];
}

export interface FoundWay { rotation: Rotation | null; hold: Hold; path: Path; effort: number }

const ROTATIONS = [{ quarters: 1, text: 'y' }, { quarters: 3, text: "y'" }, { quarters: 2, text: 'y2' }] as const;
/** Turning the cube hides pieces and stops the hands, so it has to win clearly. */
const ROTATION_EFFORT = { y: 4, "y'": 4, y2: 5 };
/** Putting a piece in the wrong place for a while is hard to follow, so other ways win ties. */
const PARKING_EFFORT = 0.4;

/** Slots a pair may use: every one that isn't solved yet. */
export const openSlots = (spots: Spots): SlotSet =>
  slotSet(SLOTS.map((_, slot) => slot).filter((slot) => !isHome(spots, slot)));

function parkings({ parts }: Path, from: number): number {
  let at = from;
  return parts.slice(0, -1).filter(({ before, insert }) => {
    const next = insert.to[before === null ? at : MOVES[before][at]];
    const parked = (cornerSlot(at) < 0 && cornerSlot(next) >= 0) || (edgeSlot(at) < 0 && edgeSlot(next) >= 0);
    at = next;
    return parked;
  }).length;
}

const endsHalf = ({ path }: FoundWay): boolean => turnOf(path.parts.at(-1)!.insert.top).quarters === 2;

/** Ways to solve a pair that are at most `margin` harder than the easiest, easiest first. `hold` has yellow up. */
export function findWays(spots: Spots, slot: number, hold: Hold, margin: number): FoundWay[] {
  const open = openSlots(spots);
  if (!(open >> slot & 1)) return [];
  const found = new Map<string, FoundWay>();
  let most = Infinity;
  const add = (held: Hold, rotation: Rotation | null, extra: number) => {
    for (const path of pathsHome(slot, spots[slot], open, held, margin + PARKING_EFFORT, most - extra)) {
      const effort = path.work + extra + PARKING_EFFORT * parkings(path, spots[slot]);
      most = Math.min(most, effort + margin);
      const key = path.turns.join();
      if (effort < (found.get(key)?.effort ?? Infinity)) found.set(key, { rotation, hold: held, path, effort });
    }
  };
  add(hold, null, 0);
  for (const { quarters, text } of ROTATIONS) {
    const held = rotateHold(hold, 'y', quarters);
    add(held, { text, say: `Turn the cube so ${COLOUR[cubeFace(held, 'F')]} is in front.` }, ROTATION_EFFORT[text]);
  }
  return [...found.values()].filter(({ effort }) => effort <= most + 1e-9)
    // Ties always fall the same way, however many ways were asked for. It's best to be quick while a slot is open.
    .sort((a, b) => Math.round((a.effort - b.effort) * 1e6) || a.path.turns.length - b.path.turns.length
      || Number(endsHalf(a)) - Number(endsHalf(b)) || (cubeNames(a.path.turns) < cubeNames(b.path.turns) ? -1 : 1));
}

/** Back slots open by pulling a left or right side towards the solver. */
const towardsYou = ({ slot, open }: Insert, hold: Hold): boolean =>
  isBack(SLOTS[slot], hold) && ['L', 'R'].includes(heldFace(hold, turnOf(open).face));

export function describeWay(spots: Spots, slot: number, { rotation, hold, path, effort }: FoundWay): Way {
  const steps = explain(slot, spots[slot], path.parts, (insert) => towardsYou(insert, hold));
  return {
    slot: SLOTS[slot],
    rotation,
    hold,
    turns: cubeNames(path.turns),
    held: heldNames(hold, path.turns),
    count: path.turns.length,
    effort,
    steps: steps.map((step) => ({ ...step, turns: cubeNames(step.turns), held: heldNames(hold, step.turns) })),
  };
}

/** How much harder than the best a way may be and still be worth showing. */
const MARGIN = 2;

/**
 * Good ways to solve a pair from here, best first. Empty when the cross isn't done or the
 * pair already is. If the cube is tipped, `hold` counts as tilted back so yellow is up.
 */
export function waysToSolve(state: string, slot: Slot, hold: Hold, most = 6): Way[] {
  if (!crossDone(state)) return [];
  const spots = readSpots(state);
  const index = slotIndex(slot);
  return findWays(spots, index, upright(hold), MARGIN).slice(0, most).map((way) => describeWay(spots, index, way));
}

