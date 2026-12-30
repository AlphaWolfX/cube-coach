import type { Hold } from '../cube/hold';
import {
  SLOTS, type Slot, type Spots, cornerSlot, crossDone, edgeSlot, isHome, moveSpots, pairName, readSpots,
} from './pieces';
import { isBack, statusOf, upright } from './read';
import { type FoundWay, type Way, describeWay, findWays } from './ways';

/** Why a pair is the one to do first. The first of these that's true is the one that's said. */
export type Reason =
  | 'only' | 'together' | 'ready' | 'readies-next' | 'fewest-turns' | 'fills-back' | 'no-rotation' | 'frees' | 'easier-next' | 'easiest';

/** One pair to do now, and what it leaves. */
export interface Choice {
  slot: Slot;
  /** "blue-orange" */
  name: string;
  way: Way;
  /** The pair that's easiest straight after it. Null when this is the last one. */
  next: { slot: Slot; name: string; way: Way } | null;
  /** Lower is better: this pair, and what the next one will take. Only for comparing. */
  value: number;
  /** As good as the best, or close enough that it doesn't matter. */
  good: boolean;
}

export interface FirstChoice extends Choice { reason: Reason; say: string }

/** How much the next pair counts, compared with this one. */
const NEXT_COUNTS = 0.7;
/** Back slots are hard to see into, so it's good to be rid of them early. */
const BACK_BONUS = 0.5;
/** Seeing the easiest pair is worth more than a slightly better plan. */
const CLEAR_WIN = 1.5;
/** How many ways to try for each pair. */
const WAYS_EACH = 3;

interface Option { slot: number; way: FoundWay; next: { slot: number; way: FoundWay } | null; after: Spots; value: number }

const unsolved = (spots: Spots): number[] => SLOTS.map((_, slot) => slot).filter((slot) => !isHome(spots, slot));

function easiest(spots: Spots, hold: Hold): Option['next'] {
  let best: Option['next'] = null;
  for (const slot of unsolved(spots)) {
    const [way] = findWays(spots, slot, hold, 0);
    if (!best || way.effort < best.way.effort) best = { slot, way };
  }
  return best;
}

/** The best way to do each unsolved pair, keeping an eye on what it leaves. */
const optionsFor = (spots: Spots, hold: Hold): Option[] => unsolved(spots).map((slot) => {
  const options = findWays(spots, slot, hold, CLEAR_WIN).slice(0, WAYS_EACH).map((way): Option => {
    const after = moveSpots(spots, way.path.turns);
    const next = easiest(after, way.hold);
    const value = way.effort + NEXT_COUNTS * (next?.way.effort ?? 0) - (isBack(SLOTS[slot], hold) ? BACK_BONUS : 0);
    return { slot, way, next, after, value };
  });
  return options.reduce((best, option) => (option.value < best.value ? option : best));
});

function reasonFor(spots: Spots, hold: Hold, chosen: Option, options: readonly Option[]): [Reason, string] {
  const name = pairName(SLOTS[chosen.slot]);
  const Name = name[0].toUpperCase() + name.slice(1);
  const others = options.filter((option) => option !== chosen);
  const status = (at: Spots, slot: number) => statusOf(slot, at[slot]);
  const isReady = (at: Spots, slot: number) => ['together', 'ready'].includes(status(at, slot));

  if (!others.length) return ['only', `Only ${name} is left.`];
  if (status(spots, chosen.slot) === 'together') return ['together', `${Name} first: it’s already together.`];
  if (status(spots, chosen.slot) === 'ready') return ['ready', `${Name} first: one opening and it goes in.`];
  const { next } = chosen;
  if (next && isReady(chosen.after, next.slot) && !isReady(spots, next.slot)) {
    return ['readies-next', `${Name} first: it gets ${pairName(SLOTS[next.slot])} ready to go in.`];
  }
  const count = (option: Option) => option.way.path.turns.length;
  if (others.every((option) => count(option) > count(chosen))) return ['fewest-turns', `${Name} first: it takes the fewest turns.`];
  if (isBack(SLOTS[chosen.slot], hold) && others.some(({ slot }) => !isBack(SLOTS[slot], hold))) {
    return ['fills-back', `${Name} first: it fills a back slot, and the front ones stay in view.`];
  }
  if (!chosen.way.rotation && others.every(({ way }) => way.rotation)) return ['no-rotation', `${Name} first: no need to turn the cube.`];
  for (const { slot } of others) {
    const corner = cornerSlot(spots[slot]) === chosen.slot;
    const edge = edgeSlot(spots[slot]) === chosen.slot;
    if (corner || edge) {
      return ['frees', `${Name} first: it frees the ${pairName(SLOTS[slot])} ${corner && edge ? 'pair' : corner ? 'corner' : 'edge'}.`];
    }
  }
  return others.some(({ way }) => way.effort < chosen.way.effort - 1e-9)
    ? ['easier-next', `${Name} first: the next pair is easier after it.`]
    : ['easiest', `${Name} first: it’s the easiest from here.`];
}

/** Every unsolved pair as the one to do next, best first. Empty when the cross isn't done or no pair is left. */
export function rankPairs(state: string, hold: Hold): Choice[] {
  return crossDone(state) ? rank(readSpots(state), upright(hold)).map(({ choice }) => choice) : [];
}

function rank(spots: Spots, hold: Hold): { option: Option; choice: Choice }[] {
  const options = optionsFor(spots, hold);
  if (!options.length) return [];
  const least = Math.min(...options.map(({ value }) => value));
  const simplest = options.reduce((best, option) => (option.way.effort < best.way.effort ? option : best));
  // Keep to the easiest pair unless another is clearly better.
  const first = simplest.value < least + CLEAR_WIN ? simplest : options.find(({ value }) => value === least)!;
  return [first, ...options.filter((option) => option !== first).sort((a, b) => a.value - b.value)].map((option) => ({
    option,
    choice: {
      slot: SLOTS[option.slot],
      name: pairName(SLOTS[option.slot]),
      way: describeWay(spots, option.slot, option.way),
      next: option.next && {
        slot: SLOTS[option.next.slot],
        name: pairName(SLOTS[option.next.slot]),
        way: describeWay(option.after, option.next.slot, option.next.way),
      },
      value: option.value,
      good: option.value < least + CLEAR_WIN,
    },
  }));
}

/** Which pair to do now, and why. Null when the cross isn't done or no pair is left. */
export function chooseNext(state: string, hold: Hold): FirstChoice | null {
  if (!crossDone(state)) return null;
  const spots = readSpots(state);
  const held = upright(hold);
  const ranked = rank(spots, held);
  if (!ranked.length) return null;
  const [reason, say] = reasonFor(spots, held, ranked[0].option, ranked.map(({ option }) => option));
  return { ...ranked[0].choice, reason, say };
}
