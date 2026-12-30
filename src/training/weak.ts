import { crossItem, crossLevel } from './crosses';
import { dayOf } from './days';
import { dice } from './random';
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
const CASES = 5;
/** The same thing every day gets stale, so the next worst spot takes turns with the worst, if it costs at least this much of it. */
const WORTH_TURNS = 1 / 4;
/** A reason is given again after this long, or as soon as there's news. */
const SAID_DAYS = 14;
const LOOK_BACK = 20;

/** What to practise for a weak spot. `items` gives the cases for that many goes, or the one thing they're all about. */
export interface Exercise { spot: Spot; why: string; first: ItemId; most: number; items: (goes: number) => readonly ItemId[] }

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
  const { catalogue, skills, goalMs, attempts, spots = [], today } = facts;
  const same = (item: ItemId, most = MOST_GOES) => ({ first: item, most, items: () => [item] });
  const solid = (kind: Kind) => catalogue.filter(({ id }) => kindOf(id) === kind && isSolid(skills.get(id)!));
  /** What a case costs over its target in an average solve. */
  const cost = (info: CatalogueItem) => info.share * Math.max(0, usualMs(skills.get(info.id)!) - itemTarget(info, goalMs));
  const cases = (kind: Kind, weight: (info: CatalogueItem) => number) => {
    const some = solid(kind).toSorted((a, b) => weight(b) - weight(a)).slice(0, CASES);
    return some.length ? {
      first: some[0].id, most: MOST_CASES_GOES,
      items: (goes: number) => mixed(some.map((info) => [info.id, weight(info)]), goes, dice(today)),
    } : null;
  };

  switch (spot) {
    case 'cross': return same(crossItem(crossLevel(attempts).turns));
    case 'finding': {
      const pairs = cases('f2l', ({ id, share }) => share * (skills.get(id)!.seeMs ?? 0));
      const ways = [same(pair === 0 ? LOOK_FIRST : LOOK_PAIRS), same(LOOK_QUIZ), ...(pairs ? [pairs] : [])];
      return ways[spots.filter((earlier) => earlier.spot === 'finding').length % ways.length];
    }
    case 'pairs': return cases('f2l', cost);
    // Knowing few cases costs more than being slow at them, and drilling the few doesn't change that: a new one does.
    default: return solid(spot).reduce((sum, info) => sum + cost(info), 0) >= over / 2 ? cases(spot, cost) : null;
  }
}

/** The costly ones more often, in no order, and never three times running. */
function mixed(items: readonly (readonly [ItemId, number])[], goes: number, random: () => number): ItemId[] {
  const list: ItemId[] = [];
  while (list.length < goes) {
    const twice = list.length > 1 && list.at(-1) === list.at(-2) ? list.at(-1) : null;
    const pool = items.filter(([item]) => item !== twice);
    if (!pool.length) break;
    let left = random() * pool.reduce((sum, [, weight]) => sum + weight, 0);
    list.push((pool.find(([, weight]) => (left -= weight) < 0) ?? pool[pool.length - 1])[0]);
  }
  return list;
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
