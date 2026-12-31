import { dayOf } from './days';
import { recall } from './fsrs';
import { dice, shuffled } from './random';
import type { Facts } from './session';
import { type Skill, isSolid } from './skill';
import { type CatalogueItem, type ItemId, type Kind, kindOf } from './types';

const MOST_REVIEWS = 6;
/** With fewer than this, a sentence about one of them would give away what's coming. */
const NOT_ALONE = 3;
/** After this many days away, start with something that goes well. */
const AWAY_DAYS = 7;
/** Only a longer gap than this is worth mentioning. */
const WORTH_SAYING_DAYS = 7;

/**
 * Pairs before the last layer, because they mix it up. PLLs last, because an OLL can leave any PLL
 * behind, and then the next PLL takes a long set-up. The new case usually comes after them.
 */
const ORDER: readonly Kind[] = ['f2l', 'oll', 'pll'];

/**
 * What to go over today: first what isn't solid yet, then what's about to be forgotten, most likely
 * and most common first, for as long as there's time. What went wrong earlier today is among them, and comes back another
 * day after that, at gaps that grow for as long as it goes right. The order has nothing to do with that, so it says nothing about what
 * comes next. A case that's remembered but slow comes twice, instead of sooner next time. With `onlyShaky`, only those that
 * aren't solid yet: they can't wait for a day with more time.
 */
export function dueItems(facts: Facts, seconds: number, not?: ItemId, onlyShaky = false): { items: ItemId[]; why: string } {
  const { catalogue, knows, attempts, skills, today, perGo } = facts;
  const skill = ({ id }: CatalogueItem): Skill => skills.get(id)!;
  const isClaimed = (info: CatalogueItem) => !!knows?.has(info.id) && skill(info).goes === 0;
  // A pair that only ever came up in solves was found, not learned: there's nothing to forget.
  const practised = new Set(attempts.filter(({ source }) => source === 'drill').map(({ item }) => item));
  const isLearned = ({ id }: CatalogueItem) => kindOf(id) !== 'f2l' || practised.has(id);
  // What went wrong today comes back today, a little later.
  const missedToday = (info: CatalogueItem) => skill(info).slipped && skill(info).lastDay === today && skill(info).goes > 0;
  const isDue = (info: CatalogueItem) => info.id !== not && isLearned(info) && (isClaimed(info) || (skill(info).due ?? Infinity) <= today || missedToday(info));
  const loss = (info: CatalogueItem) => {
    const { memory, lastDay } = skill(info);
    return info.share * (memory && lastDay !== null ? 1 - recall(memory, Math.max(0, today - lastDay)) : 1);
  };
  // Another day is a long time for a case that isn't solid yet, and nothing for the others.
  const isShaky = (info: CatalogueItem) => Number(skill(info).state === 'learning');
  const byLoss = catalogue.toSorted((a, b) => isShaky(b) - isShaky(a) || loss(b) - loss(a));

  let left = seconds;
  const due: CatalogueItem[] = [];
  const twice = new Set<ItemId>();
  for (const info of byLoss.filter((one) => isDue(one) && (!onlyShaky || isShaky(one)))) {
    const isSlow = skill(info).state === 'slow';
    const cost = perGo(info.id) * (isSlow ? 2 : 1);
    if (due.length === MOST_REVIEWS || cost > left) continue;
    due.push(info);
    if (isSlow) twice.add(info.id);
    left -= cost;
  }
  if (!due.length) return { items: [], why: '' };

  const isBack = attempts.length > 0 && today - Math.max(...attempts.map(({ day, at }) => day ?? dayOf(at))) >= AWAY_DAYS;
  const shaky = due.find((info) => skill(info).check || skill(info).slipped);
  const others = isBack || !shaky ? [] : catalogue
    .filter((info) => kindOf(info.id) === kindOf(shaky.id) && isSolid(skill(info)) && !isDue(info) && info.id !== not)
    .toSorted((a, b) => skill(a).lastDay! - skill(b).lastDay!)
    .slice(0, Math.max(0, Math.min(NOT_ALONE - due.length, Math.floor(left / perGo(shaky.id)))));

  const mixed = shuffled([...due, ...others], dice(today));
  const items = ORDER.flatMap((kind) => {
    const some = mixed.map(({ id }) => id).filter((id) => kindOf(id) === kind);
    return [...some, ...some.filter((id) => twice.has(id))];
  });
  if (!isBack) {
    const hasChecked = catalogue.some((info) => knows?.has(info.id) && !isClaimed(info));
    return { items, why: whyThese(due.map(skill), mixed.length, hasChecked, today) };
  }

  const strength = (info: CatalogueItem) => skill(info).memory?.stability ?? 0;
  const [best] = catalogue.filter((info) => isSolid(skill(info))).toSorted((a, b) => strength(b) - strength(a));
  return { items: [...new Set([...(best ? [best.id] : []), ...items])], why: '' };
}

/** At most one sentence, and never which case it's about: seeing which one it is, is half the test. */
function whyThese(due: readonly Skill[], all: number, hasChecked: boolean, today: number): string {
  const daysAgo = ({ lastDay }: Skill) => today - (lastDay ?? today);
  const isNew = due.find(({ check }) => check === 1);
  if (isNew) return daysAgo(isNew) === 1 ? 'Did yesterday’s new one stick?' : 'Did the new one stick?';
  if (due.some(({ goes }) => goes === 0)) return hasChecked ? '' : 'A quick check of the ones you know.';
  if (due.some(({ state, slipped }) => state === 'forgotten' && slipped)) return all > 1 ? 'One of these slipped last time.' : '';
  const longest = Math.max(...due.map(daysAgo));
  if (longest < WORTH_SAYING_DAYS) return '';
  return all === 1 ? `Last seen ${longest} days ago.` : `One of these hasn’t come up for ${longest} days.`;
}
