import { type Skill, doneInSolves, group, inOrder, isClean, isKnown, isWrong } from './skill';
import { median } from './targets';
import { type Attempt, type CatalogueItem, type ItemId, type Kind, isLastLayer, kindOf } from './types';

/**
 * messy: it keeps going wrong. slow: slower than they usually are for as many turns. learning: practised, not known yet.
 * known: done too few times to say more. good: the rest of what they know. never: not done in one look yet, nor practised.
 */
export type Standing = 'messy' | 'slow' | 'learning' | 'known' | 'good' | 'never';
/** The worst first. */
export const STANDINGS: readonly Standing[] = ['messy', 'slow', 'learning', 'known', 'good', 'never'];

/** How someone does with one last-layer case. All the numbers are from solves, not from practice. */
export interface CaseRecord {
  item: ItemId;
  standing: Standing;
  /** How often it was done in one look, and how often it went wrong although they knew it. */
  times: number;
  wrong: number;
  /** How often it went wrong the last few times. */
  lately: { wrong: number; of: number };
  /** How often in a row it was done without going wrong, up to now. */
  clean: number;
  /** The average of the latest, seeing it and turning. Null if it was never done. */
  averageMs: number | null;
  seeMs: number | null;
  turnMs: number | null;
  /** The average against how long they'd usually take for as many turns: 1.3 is 30% longer. */
  against: number | null;
}

/** It went wrong at least twice, and one time in three, in the last few. */
const LATELY = 8;
const MESSY = { times: 2, share: 1 / 3 };
/** Done fewer times than this, it may just have been a good or a bad day. */
const JUDGED_FROM = 3;
const SLOW = 1.3;
/** An average is over this many, without the fastest and the slowest once there are enough, like every average of solves. */
const AVERAGED = 12;
const TRIMMED_FROM = 5;
/** What's usual for a step is worked out from this many of the latest goes. */
const USUAL_OF = 60;

const mean = (list: readonly number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;
const timeOf = ({ seeMs, turnMs }: Attempt) => (seeMs ?? 0) + turnMs;

/** Done this often in a row, there's nothing left to learn. */
const MASTERED = 10;
export const isMastered = ({ clean }: CaseRecord): boolean => clean >= MASTERED;

/** Goes at one case that say how fast it is by now. */
function counted(done: readonly Attempt[]): Attempt[] {
  const latest = done.slice(-AVERAGED).sort((a, b) => timeOf(a) - timeOf(b));
  return latest.length < TRIMMED_FROM ? latest : latest.slice(1, -1);
}

/** Every last-layer case and how it stands. Attempts may be in any order. `knows` are the ones they say they know. */
export function recordsOf(
  catalogue: readonly CatalogueItem[], attempts: readonly Attempt[], skills: ReadonlyMap<ItemId, Skill>, knows: ReadonlySet<ItemId>, now: string | number | Date,
): Map<ItemId, CaseRecord> {
  const byItem = group(inOrder(attempts, now).filter(({ item }) => isLastLayer(item)), ({ item }) => item);
  const cases = catalogue.filter(({ id }) => isLastLayer(id)).map(({ id }) => ({ id, goes: byItem.get(id) ?? [], done: doneInSolves(byItem.get(id) ?? []) }));

  const usual = new Map([...group(cases.flatMap(({ done }) => done), ({ item }) => kindOf(item))].map(([kind, all]): [Kind, (turns: number) => number] => {
    const latest = all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).slice(-USUAL_OF);
    const [see, turn] = [median(latest.map(({ seeMs }) => seeMs ?? 0)), median(latest.map(({ turnMs, turns }) => turnMs / Math.max(1, turns)))];
    return [kind, (turns) => see + turn * turns];
  }));

  return new Map(cases.map(({ id, goes, done }) => {
    // Before it ever went right they were doing something else, such as PLL in two looks.
    const from = knows.has(id) ? 0 : goes.findIndex(isClean);
    const wrong = new Set(from < 0 ? [] : goes.slice(from).filter(isWrong).map(({ at }) => at));
    const all = [...done.map(({ at }) => ({ at, isWrong: false })), ...[...wrong].map((at) => ({ at, isWrong: true }))]
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const last = all.slice(-LATELY);
    const lately = { wrong: last.filter((one) => one.isWrong).length, of: last.length };

    const some = counted(done);
    const averageMs = some.length ? mean(some.map(timeOf)) : null;
    const against = averageMs === null ? null : averageMs / usual.get(kindOf(id))!(mean(some.map(({ turns }) => turns)));
    const skill = skills.get(id)!;
    const standing: Standing = lately.wrong >= MESSY.times && lately.wrong >= MESSY.share * lately.of ? 'messy'
      : !isKnown(skill, knows) ? (skill.goes ? 'learning' : 'never')
        : done.length < JUDGED_FROM ? 'known' : against! > SLOW ? 'slow' : 'good';
    return [id, {
      item: id, standing, times: done.length, wrong: wrong.size, lately, clean: all.length - 1 - all.findLastIndex((one) => one.isWrong), averageMs,
      seeMs: some.length ? mean(some.map(({ seeMs }) => seeMs ?? 0)) : null, turnMs: some.length ? mean(some.map(({ turnMs }) => turnMs)) : null, against,
    }];
  }));
}
