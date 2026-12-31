import { COLOUR, type Hold, cubeFace, rotateHold, toHeld } from '../cube/hold';
import { formatTurns } from '../cube/state';
import { topTurned } from './cases';
import { type Idea, type StepPlan, explain, makesSense, parkings } from './explain';
import {
  MOVES, SLOTS, type Slot, type Spot, type Spots, TOP, type TurnCode, cornerSlot, crossDone, edgeSlot, isHome, mergeTurns, once, readSpots, slotIndex, together, turnOf,
} from './pieces';
import { upright } from './read';
import { type Path, type SlotSet, pathsHome, slotSet } from './search';
import { type TurnLine, tellSteps } from './tell';
import { say } from './words';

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
  /** What it does with the pieces, in one short sentence. Sides are named by colour. */
  say: string;
  /** The same for each of its turns. */
  lines: TurnLine[];
  /** Names the idea, not the case, so a sentence that's been learned can be left out. */
  key: string;
}

/** One way to solve a pair. The cross and every solved pair stay solved. */
export interface Way {
  slot: Slot;
  /** Turning the whole cube first, for about one pair in five. Null when it's fine as it's held. */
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
  /** In order. When one ends with the side the next begins with, that's one turn, and it belongs to the next. */
  steps: Step[];
}

export interface FoundWay { rotation: Rotation | null; hold: Hold; path: Path; effort: number }

/** `back` is where the side that was at the back ends up. */
const ROTATIONS = [
  { quarters: 1, text: 'y', back: 'R' }, { quarters: 3, text: "y'", back: 'L' }, { quarters: 2, text: 'y2', back: 'F' },
] as const;
/** Turning the cube hides pieces and stops the hands, so it has to win clearly. */
const ROTATION_EFFORT = { y: 4, "y'": 4, y2: 5 };
/** Putting a piece in the wrong place for a while is hard to follow, so other ways win ties. */
const PARKING_EFFORT = 0.4;

/** Slots a pair may use: every one that isn't solved yet. */
export const openSlots = (spots: Spots): SlotSet =>
  slotSet(SLOTS.map((_, slot) => slot).filter((slot) => !isHome(spots, slot)));

const byEffort = (a: FoundWay, b: FoundWay): number => Math.round((a.effort - b.effort) * 1e6);
const endsHalf = ({ path }: FoundWay): boolean => turnOf(path.turns.at(-2)!).quarters === 2;
/** Ties always fall the same way, however many ways were asked for. It's best to be quick while a slot is open. */
const byTurns = (a: FoundWay, b: FoundWay): number => a.path.turns.length - b.path.turns.length
  || Number(endsHalf(a)) - Number(endsHalf(b)) || (cubeNames(a.path.turns) < cubeNames(b.path.turns) ? -1 : 1);

/** Every way to bring one pair in, with and without turning the cube first, easiest first. */
function search(slot: number, spot: Spot, open: SlotSet, hold: Hold, margin: number, still = false): FoundWay[] {
  const found = new Map<string, FoundWay>();
  let most = Infinity;
  const add = (held: Hold, rotation: Rotation | null, extra: number) => {
    for (const path of pathsHome(slot, spot, open, held, margin + PARKING_EFFORT, most - extra)) {
      if (!makesSense(slot, spot, path.parts)) continue;
      const effort = path.work + extra + PARKING_EFFORT * parkings(spot, path.parts);
      most = Math.min(most, effort + margin);
      const key = path.turns.join();
      if (effort < (found.get(key)?.effort ?? Infinity)) found.set(key, { rotation, hold: held, path, effort });
    }
  };
  add(hold, null, 0);
  const back = COLOUR[cubeFace(hold, 'B')];
  for (const { quarters, text, back: now } of still ? [] : ROTATIONS) {
    add(rotateHold(hold, 'y', quarters), { text, say: say.rotate(back, now) }, ROTATION_EFFORT[text]);
  }
  return [...found.values()].filter(({ effort }) => effort <= most + 1e-9).sort((a, b) => byEffort(a, b) || byTurns(a, b));
}

/** What makes one of two equally easy ways easier to remember: the same few turns again, and the rule for the last opening. */
const toRemember = (slot: number, from: Spot, { parts }: Path): number => {
  const before = parts.slice(0, -1).reduce((at, part) => part.insert.to[part.before === null ? at : MOVES[part.before][at]], from);
  return new Set(parts.map(({ insert }) => insert.turns.join())).size + (together(slot, before) ? 0.5 : 0);
};

/** How much longer than the shortest the one way for a case may be. */
const LONGER = 1;
/** As `search.ts` counts it: a quarter, a half and three quarters. */
const TOP_EFFORT = [0.7, 0.945, 0.7];
const standards = new Map<string, FoundWay & { from: Spot }>();

/**
 * One way for each case and slot, so that hands learn it: the easiest, with nothing before it but a turn of the top.
 * It uses no other slot than those the two pieces are in.
 */
function standardFor(slot: number, spot: Spot, hold: Hold, still = false): FoundWay {
  const places = topTurned(spot);
  const standard = once(standards, `${slot} ${Math.min(...places)} ${hold.up}${hold.front}${still ? ' still' : ''}`, () => {
    const open = slotSet([...new Set([slot, cornerSlot(spot), edgeSlot(spot)])].filter((each) => each >= 0));
    const found = [...new Set(places)].flatMap((from) => search(slot, from, open, hold, MARGIN, still)
      .filter(({ path }) => path.parts[0].before === null).map((way) => ({ ...way, from })));
    const fewest = Math.min(...found.map(({ path }) => path.turns.length));
    return found.filter(({ path }) => path.turns.length <= fewest + LONGER)
      .sort((a, b) => byEffort(a, b) || toRemember(slot, a.from, a.path) - toRemember(slot, b.from, b.path) || byTurns(a, b))[0];
  });
  const { from, ...way } = standard;
  if (from === spot) return way;
  const quarters = [0, 1, 2].find((q) => MOVES[TOP * 3 + q][spot] === from)!;
  const { parts: [first, ...rest], turns, work } = way.path;
  const top = TOP * 3 + quarters;
  return {
    ...way, effort: way.effort + TOP_EFFORT[quarters],
    path: { parts: [{ ...first, before: top }, ...rest], turns: [top, ...turns], work: work + TOP_EFFORT[quarters] },
  };
}

/**
 * First the one way for this case, then others that are at most `margin` harder than the easiest, easiest first. `hold` has yellow up.
 * `still`: only ways that leave the whole cube as it's held.
 */
export function findWays(spots: Spots, slot: number, hold: Hold, margin: number, still = false): FoundWay[] {
  const open = openSlots(spots);
  if (!(open >> slot & 1)) return [];
  // Hands have nothing to learn where the two already match.
  const standard = together(slot, spots[slot]) ? search(slot, spots[slot], slotSet([slot]), hold, 0, still)[0] : standardFor(slot, spots[slot], hold, still);
  if (!margin) return [standard];
  const turns = standard.path.turns.join();
  return [standard, ...search(slot, spots[slot], open, hold, margin, still).filter(({ path }) => path.turns.join() !== turns)];
}

/** Turns of the same side at the end of one step and the start of the next are one turn. */
const joinUp = (steps: readonly StepPlan[]): StepPlan[] => {
  const sideOf = (code?: TurnCode) => (code === undefined ? -1 : Math.floor(code / 3));
  return steps.map((step, i) => {
    const [before, first] = [steps[i - 1]?.turns.at(-1), step.turns[0]];
    const turns = sideOf(before) === sideOf(first) ? [...mergeTurns([before!, first]), ...step.turns.slice(1)] : [...step.turns];
    return { ...step, turns: sideOf(step.turns.at(-1)) === sideOf(steps[i + 1]?.turns[0]) ? turns.slice(0, -1) : turns };
  });
};

export function describeWay(spots: Spots, slot: number, { rotation, hold, path, effort }: FoundWay): Way {
  const steps = joinUp(explain(slot, spots[slot], path.parts)).map((step) => ({ ...step, turns: cubeNames(step.turns), held: heldNames(hold, step.turns) }));
  const told = tellSteps(SLOTS[slot], spots[slot], steps);
  return {
    slot: SLOTS[slot],
    rotation,
    hold,
    turns: cubeNames(path.turns),
    held: heldNames(hold, path.turns),
    count: path.turns.length,
    effort,
    steps: steps.map((step, i) => ({ ...step, ...told[i] })),
  };
}

/** How much harder than the best a way may be and still be worth showing. */
export const MARGIN = 2;

/**
 * Good ways to solve a pair from here, best first. Empty when the cross isn't done or the
 * pair already is. If the cube is tipped, `hold` counts as tilted back so yellow is up.
 * `still`: without turning the whole cube.
 */
export function waysToSolve(state: string, slot: Slot, hold: Hold, most = 6, still = false): Way[] {
  if (!crossDone(state)) return [];
  const spots = readSpots(state);
  const index = slotIndex(slot);
  return findWays(spots, index, upright(hold), MARGIN, still).slice(0, most).map((way) => describeWay(spots, index, way));
}

