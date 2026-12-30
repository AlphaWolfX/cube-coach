import type { Hold } from '../cube/hold';
import {
  SLOTS, type Slot, type Spots, cornerSlot, crossDone, edgeSlot, isHome, moveSpots, pairName, readSpots,
} from './pieces';
import { isBack, statusOf, upright } from './read';
import { type FoundWay, MARGIN, type Way, describeWay, findWays } from './ways';

/** Why a pair is the one to do first. The first of these that's true is the one that's said. */
export type Reason =
  | 'only' | 'together' | 'ready' | 'readies-next' | 'fewest-turns' | 'fills-back' | 'no-rotation' | 'frees'
  | 'easiest' | 'easier-next' | 'short';

/** One pair to do now, and how good a choice it is. */
export interface Choice {
  slot: Slot;
  /** "blue-orange" */
  name: string;
  way: Way;
  /** Lower is better: this pair, and what the next one will take. Only for comparing. */
  value: number;
  /** As good as the best, or close enough that it doesn't matter. */
  good: boolean;
}

export interface FirstChoice extends Choice {
  reason: Reason;
  say: string;
  /** The pair to do after this one, the same as asking again then. Null when this is the last one. */
  next: { slot: Slot; name: string; way: Way } | null;
}

/** How much the next pair counts, compared with this one. */
const NEXT_COUNTS = 0.7;
/** Back slots are hard to see into, so it's good to be rid of them early. */
const BACK_BONUS = 0.5;
/** A pair that's already made shouldn't be broken up for one that's about as easy. */
const MADE_BONUS = 1.5;
/** Seeing the easiest pair is worth more than a slightly better plan. */
const CLEAR_WIN = 1.5;
/** How many ways to try for each pair. */
const WAYS_EACH = 3;

interface Option {
  slot: number;
  /** Every way worth showing, easiest first. */
  ways: FoundWay[];
  /** The one that leaves the next pair best off. */
  way: FoundWay;
  /** How hard the easiest way is, less anything that speaks for doing it now. */
  ease: number;
  after: Spots;
  /** How hard the easiest pair is after it, or 0 when it's the last one. */
  nextEffort: number;
  value: number;
}

const unsolved = (spots: Spots): number[] => SLOTS.map((_, slot) => slot).filter((slot) => !isHome(spots, slot));

const easiest = (spots: Spots, hold: Hold): number => {
  const slots = unsolved(spots);
  return slots.length ? Math.min(...slots.map((slot) => findWays(spots, slot, hold, 0)[0].effort)) : 0;
};

/** The best way to do each unsolved pair, keeping an eye on what it leaves. */
const optionsFor = (spots: Spots, hold: Hold): Option[] => unsolved(spots).map((slot) => {
  const ways = findWays(spots, slot, hold, MARGIN);
  const made = statusOf(slot, spots[slot]) === 'together' ? MADE_BONUS : 0;
  const bonus = made + (isBack(SLOTS[slot], hold) ? BACK_BONUS : 0);
  return ways.filter(({ effort }) => effort <= ways[0].effort + CLEAR_WIN).slice(0, WAYS_EACH).map((way): Option => {
    const after = moveSpots(spots, way.path.turns);
    const nextEffort = easiest(after, way.hold);
    return { slot, ways, way, ease: ways[0].effort - made, after, nextEffort, value: way.effort + NEXT_COUNTS * nextEffort - bonus };
  }).reduce((best, option) => (option.value < best.value ? option : best));
});

const leastValue = (options: readonly Option[]): number => Math.min(...options.map(({ value }) => value));

/** Best first. Keeps to the pair with the easiest way unless another is clearly better. */
function rank(options: readonly Option[]): Option[] {
  if (!options.length) return [];
  const simplest = options.reduce((best, option) => (option.ease < best.ease ? option : best));
  const least = leastValue(options);
  const first = simplest.value < least + CLEAR_WIN ? simplest : options.find(({ value }) => value === least)!;
  return [first, ...options.filter((option) => option !== first).sort((a, b) => a.value - b.value)];
}

function reasonFor(spots: Spots, hold: Hold, chosen: Option, others: readonly Option[], next: number | null): [Reason, string] {
  const name = pairName(SLOTS[chosen.slot]);
  const Name = name[0].toUpperCase() + name.slice(1);
  const { way, after } = chosen;
  const count = way.path.turns.length;
  const status = (at: Spots, slot: number) => statusOf(slot, at[slot]);
  const isReady = (at: Spots, slot: number) => ['together', 'ready'].includes(status(at, slot));
  /** Compared with every way the coach would show for the other pairs, not only the one it prefers. */
  const beats = (better: (each: FoundWay) => boolean) => others.every(({ ways }) => ways.every(better));

  if (!others.length) return ['only', `Only ${name} is left.`];
  if (status(spots, chosen.slot) === 'together') return ['together', `${Name} first: it’s already together.`];
  if (status(spots, chosen.slot) === 'ready' && way.path.parts.length === 1) {
    return ['ready', `${Name} first: one opening and it goes in.`];
  }
  if (next !== null && isReady(after, next) && !isReady(spots, next)) {
    return ['readies-next', `${Name} first: it gets ${pairName(SLOTS[next])} ready to go in.`];
  }
  if (beats(({ path }) => path.turns.length > count)) return ['fewest-turns', `${Name} first: it takes the fewest turns.`];
  // Turning the cube changes which slots are at the back.
  if (!way.rotation && isBack(SLOTS[chosen.slot], hold) && others.some(({ slot }) => !isBack(SLOTS[slot], hold))) {
    return ['fills-back', `${Name} first: it fills a back slot, and the front ones stay in view.`];
  }
  if (!way.rotation && beats(({ rotation }) => rotation !== null)) return ['no-rotation', `${Name} first: no need to turn the cube.`];
  for (const { slot } of others) {
    const corner = cornerSlot(spots[slot]) === chosen.slot;
    const edge = edgeSlot(spots[slot]) === chosen.slot;
    const out = (!corner || cornerSlot(after[slot]) < 0) && (!edge || edgeSlot(after[slot]) < 0);
    if ((corner || edge) && out) {
      return ['frees', `${Name} first: it frees the ${pairName(SLOTS[slot])} ${corner && edge ? 'pair' : corner ? 'corner' : 'edge'}.`];
    }
  }
  if (beats(({ effort }) => effort >= way.effort)) return ['easiest', `${Name} first: it’s the easiest from here.`];
  if (others.every(({ nextEffort }) => nextEffort > chosen.nextEffort)) {
    return ['easier-next', `${Name} first: it leaves an easier next pair.`];
  }
  return ['short', `${Name} first: ${count} turns and it’s in.`];
}

const nameAndWay = (spots: Spots, { slot, way }: Option) =>
  ({ slot: SLOTS[slot], name: pairName(SLOTS[slot]), way: describeWay(spots, slot, way) });

function choiceFor(spots: Spots, option: Option, options: readonly Option[]): Choice {
  return { ...nameAndWay(spots, option), value: option.value, good: option.value < leastValue(options) + CLEAR_WIN };
}

/** Every unsolved pair as the one to do next, best first. Empty when the cross isn't done or no pair is left. */
export function rankPairs(state: string, hold: Hold): Choice[] {
  if (!crossDone(state)) return [];
  const spots = readSpots(state);
  const options = rank(optionsFor(spots, upright(hold)));
  return options.map((option) => choiceFor(spots, option, options));
}

/** Which pair to do now, and why. Null when the cross isn't done or no pair is left. */
export function chooseNext(state: string, hold: Hold): FirstChoice | null {
  if (!crossDone(state)) return null;
  const spots = readSpots(state);
  const held = upright(hold);
  const options = rank(optionsFor(spots, held));
  if (!options.length) return null;
  const [chosen, ...others] = options;
  const [next = null] = rank(optionsFor(chosen.after, chosen.way.hold));
  const [reason, say] = reasonFor(spots, held, chosen, others, next && next.slot);
  return { ...choiceFor(spots, chosen, options), reason, say, next: next && nameAndWay(chosen.after, next) };
}
