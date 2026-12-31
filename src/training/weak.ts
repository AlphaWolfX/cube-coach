import { crossItem, crossLevel } from './crosses';
import { dayOf } from './days';
import { type Focus, focusOn } from './focus';
import { recordsOf } from './record';
import type { Facts } from './session';
import { isSolid, usualMs } from './skill';
import { type Spot, type WeakSpot, itemTarget, progressText, weakSpots } from './targets';
import { type CatalogueItem, type ItemId, type Kind, kindOf } from './types';

/** An easy cross, then the first pair without stopping. */
export const LOOK_FIRST: ItemId = 'look:first';
/** The cross is done: all four pairs without stopping. */
export const LOOK_PAIRS: ItemId = 'look:pairs';
/** The same slowly, with the eyes on the next pair: see `Ahead`. Goes at `look:quiz`, which it replaced, are still in some logs. */
export const LOOK_AHEAD: ItemId = 'look:ahead';

/** The same few cases stop teaching anything after this many goes. */
const MOST_CASES_GOES = 8;
const MOST_GOES = 10;
const CASES = 2;
/** The same thing every day gets stale, so the next worst spot takes turns with the worst, if it costs at least this much of it. */
const WORTH_TURNS = 1 / 4;
/** A reason is given again after this long, or as soon as there's news. */
const SAID_DAYS = 14;
const LOOK_BACK = 20;

/** What to practise for a weak spot. `items` gives the cases for that many goes, or the one thing they're all about. */
export interface Exercise {
  spot: Spot;
  why: string;
  first: ItemId;
  most: number;
  items: (goes: number) => readonly ItemId[];
  /** The other half of it, if it comes in two. */
  then?: ItemId;
  /** The cases it's about, one after the other, each to its target. */
  focus?: readonly Focus[];
}

/** The step that costs the most, and what to do about it. Null if nothing's over its target. `half`: one half of it was just done, so it's about the other. */
export function weakSpot(facts: Facts, half = false): Exercise | null {
  const { reports, goalMs, spots = [], week } = facts;
  const found = weakSpots(reports, goalMs).filter(({ over }) => over > 0).flatMap((spot) => {
    const exercise = exerciseFor(spot, facts);
    return exercise ? [{ spot, exercise }] : [];
  });
  const last = spots.at(-1)?.spot;
  if (half) {
    const begun = found.find(({ spot, exercise }) => spot.spot === last && exercise.then);
    return begun ? { ...begun.exercise, then: undefined, spot: last!, why: '' } : null;
  }
  // What the week is about, for as long as there's something to do about it.
  if (week?.item) {
    const kind = kindOf(week.item);
    const focus = kind === 'oll' || kind === 'pll' ? casesOf(kind, facts).find(({ item, trouble }) => item === week.item && trouble === 'wrong') : undefined;
    const name = facts.catalogue.find(({ id }) => id === week.item)?.name;
    const why = focus?.figure && name ? `${name} went wrong ${focus.figure.value} of the last ${focus.figure.of} times.` : '';
    if (focus) return { spot: week.spot, why, first: focus.item, most: MOST_CASES_GOES, items: () => [focus.item], focus: [focus] };
  } else if (week) {
    const own = found.find(({ spot }) => spot.spot === week.spot);
    if (own) return { ...own.exercise, spot: week.spot, why: whatToSay(own.spot, facts) };
  }
  const [first, second] = found;
  if (!first) return null;
  // Finding the pairs has two exercises of its own to take turns.
  const isStale = last === first.spot.spot && last !== 'finding' && second && second.spot.over >= WORTH_TURNS * first.spot.over;
  const { spot, exercise } = isStale ? second : first;
  return { ...exercise, spot: spot.spot, why: whatToSay(spot, facts) };
}

function exerciseFor({ spot, over }: WeakSpot, facts: Facts): Omit<Exercise, 'spot' | 'why'> | null {
  const { catalogue, skills, goalMs, attempts } = facts;
  const same = (item: ItemId, most = MOST_GOES) => ({ first: item, most, items: () => [item] });
  const solid = (kind: Kind) => catalogue.filter(({ id }) => kindOf(id) === kind && isSolid(skills.get(id)!));
  /** What a case costs over its target in an average solve. */
  const cost = (info: CatalogueItem) => info.share * Math.max(0, usualMs(skills.get(info.id)!) - itemTarget(info, goalMs));
  /** Those that cost the most. A new one is a part of its own. */
  const cases = (kind: 'f2l' | 'oll' | 'pll') => {
    const focus = casesOf(kind, facts).filter(({ trouble }) => trouble !== 'new' && !(kind === 'f2l' && trouble === 'seeing')).slice(0, CASES);
    return focus.length ? { first: focus[0].item, most: MOST_CASES_GOES * focus.length, items: () => focus.map(({ item }) => item), focus } : null;
  };

  switch (spot) {
    case 'cross': return same(crossItem(crossLevel(attempts).turns));
    // First to see the next pair, then to go on without stopping. Single pairs don't teach either.
    // The one place that says what's practised for the pauses between pairs.
    case 'finding': {
      const wasAhead = attempts.findLast(({ item }) => item === LOOK_AHEAD || item === LOOK_PAIRS)?.item === LOOK_AHEAD;
      return wasAhead ? { ...same(LOOK_PAIRS), then: LOOK_AHEAD } : { ...same(LOOK_AHEAD), then: LOOK_PAIRS };
    }
    case 'pairs': return cases('f2l');
    // Knowing few cases costs more than being slow at them, and drilling the few doesn't change that: a new one does.
    default: return solid(spot).reduce((sum, info) => sum + cost(info), 0) >= over / 2 ? cases(spot) : null;
  }
}

/** The cases of a step that cost time, the costliest first. */
function casesOf(kind: 'f2l' | 'oll' | 'pll', facts: Facts): Focus[] {
  const { catalogue, attempts, skills, goalMs, reports } = facts;
  const knows = facts.knows ?? new Set<ItemId>();
  return focusOn(kind, { catalogue, attempts, reports, skills, records: recordsOf(catalogue, attempts, skills, knows, facts.now), knows, goalMs, ...(facts.held && { held: facts.held }) });
}

/** The reason the first time, and after that only what got better. Works out again what was said at each block before. */
function whatToSay(now: WeakSpot, { reports, spots = [], goalMs, now: today }: Facts): string {
  const same = ({ spot }: { spot: Spot }) => spot === now.spot;
  let said: { name: string; value: number; day: number } | null = null;
  let text = '';
  for (const at of [...spots.filter(same).slice(-LOOK_BACK).map((earlier) => earlier.at), null]) {
    const then = at === null ? now : weakSpots(reports.filter((solve) => solve.at < at), goalMs).find(same);
    if (!then) continue;
    const { name, value } = then.figure;
    const day = dayOf(at ?? today);
    text = !said || said.name !== name || day - said.day >= SAID_DAYS ? then.why : progressText(then, said.value);
    if (text) said = { name, value, day };
  }
  return text;
}
