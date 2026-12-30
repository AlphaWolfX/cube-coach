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
/** "Where will this piece be?", answered on screen: see `Quiz`. */
export const LOOK_QUIZ: ItemId = 'look:quiz';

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
  /** The cases it's about, one after the other, each to its target. */
  focus?: readonly Focus[];
}

/** The step that costs the most, and what to do about it. Null if nothing's over its target. */
export function weakSpot(facts: Facts): Exercise | null {
  const { reports, goalMs, spots = [] } = facts;
  const [first, second] = weakSpots(reports, goalMs).filter(({ over }) => over > 0).flatMap((spot) => {
    const exercise = exerciseFor(spot, facts);
    return exercise ? [{ spot, exercise }] : [];
  });
  if (!first) return null;
  const isStale = spots.at(-1)?.spot === first.spot.spot && second && second.spot.over >= WORTH_TURNS * first.spot.over;
  const { spot, exercise } = isStale ? second : first;
  return { ...exercise, spot: spot.spot, why: whatToSay(spot, facts) };
}

function exerciseFor({ spot, pair, over }: WeakSpot, facts: Facts): Omit<Exercise, 'spot' | 'why'> | null {
  const { catalogue, skills, goalMs, attempts, spots = [] } = facts;
  const same = (item: ItemId, most = MOST_GOES) => ({ first: item, most, items: () => [item] });
  const solid = (kind: Kind) => catalogue.filter(({ id }) => kindOf(id) === kind && isSolid(skills.get(id)!));
  /** What a case costs over its target in an average solve. */
  const cost = (info: CatalogueItem) => info.share * Math.max(0, usualMs(skills.get(info.id)!) - itemTarget(info, goalMs));
  /** Those that cost the most. A new one is a part of its own. */
  const cases = (kind: 'f2l' | 'oll' | 'pll') => {
    const knows = facts.knows ?? new Set<ItemId>();
    const records = recordsOf(catalogue, attempts, skills, knows, facts.now);
    const focus = focusOn(kind, { catalogue, attempts, reports: facts.reports, skills, records, knows, goalMs }).filter(({ trouble }) => trouble !== 'new').slice(0, CASES);
    return focus.length ? { first: focus[0].item, most: MOST_CASES_GOES * focus.length, items: () => focus.map(({ item }) => item), focus } : null;
  };

  switch (spot) {
    case 'cross': return same(crossItem(crossLevel(attempts).turns));
    case 'finding': {
      const pairs = cases('f2l');
      const ways = [...(pairs ? [pairs] : []), same(pair === 0 ? LOOK_FIRST : LOOK_PAIRS), same(LOOK_QUIZ)];
      return ways[spots.filter((earlier) => earlier.spot === 'finding').length % ways.length];
    }
    case 'pairs': return cases('f2l');
    // Knowing few cases costs more than being slow at them, and drilling the few doesn't change that: a new one does.
    default: return solid(spot).reduce((sum, info) => sum + cost(info), 0) >= over / 2 ? cases(spot) : null;
  }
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
