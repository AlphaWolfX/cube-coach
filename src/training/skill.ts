import { dayOf } from './days';
import { type Memory, review } from './fsrs';
import { itemTarget, median } from './targets';
import { type Attempt, type CatalogueItem, type ItemId, type SolveReport, kindOf } from './types';

/**
 * new: never tried alone. learning: not solid yet. known: solid and quick enough.
 * slow: solid, but over the target time. forgotten: was solid, and the last first try went wrong.
 */
export type SkillState = 'new' | 'learning' | 'known' | 'slow' | 'forgotten';

export interface Skill {
  item: ItemId;
  state: SkillState;
  memory: Memory | null;
  /** The day it should come back, and the day it was last seen. */
  due: number | null;
  lastDay: number | null;
  /** It has gone right three times in a row in one day; only later days can prove more. */
  settling: boolean;
  /** The day it became solid here. Null if it isn't, or if it was known before. */
  learnedOn: number | null;
  /** Usual times over the last few clean goes. */
  seeMs: number | null;
  turnMs: number | null;
  goes: number;
}

/** Solid: this many alone in a row on one day, then right first try the next day and again on day 3. */
export const IN_A_ROW = 3;
const FIRST_CHECK = 1;
const SECOND_CHECK = 3;
const LONGEST_DAYS = 60;
const RECENT = 5;
/** Below this many clean goes, times mean little. */
const ENOUGH = 3;
const SLOW_TO_SEE = 2;

export const isClean = ({ ok, helped, mode }: Attempt): boolean => ok && !helped && mode !== 'learn';

/** The longest run of clean goes. Goes with every turn shown don't break it. */
export function longestRun(goes: readonly Attempt[]): number {
  let best = 0;
  let run = 0;
  for (const go of goes) {
    if (go.mode === 'learn') continue;
    run = isClean(go) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

function group<K, T>(list: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of list) {
    const key = keyOf(item);
    const members = groups.get(key);
    if (members) members.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** Everything about one item, worked out from every go at it, oldest first. */
export function skillOf(info: Pick<CatalogueItem, 'id' | 'looks'>, attempts: readonly Attempt[], goalMs = Infinity): Skill {
  const started = attempts.findIndex((go) => go.source === 'drill' || go.ok);
  // A case that came up in a solve before it was ever practised says nothing about forgetting.
  const goes = started < 0 ? [] : attempts.slice(started);
  let memory: Memory | null = null;
  let lastTry: number | null = null;
  let stage: 'learning' | 'first check' | 'second check' | 'solid' = 'learning';
  let strongOn = 0;
  let failed = false;
  let learnedOn: number | null = null;
  const seen: number[] = [];

  for (const [day, today] of group(goes, ({ at }) => dayOf(at))) {
    // Only the first go of a day tests memory, and not if the turns were just shown.
    const first = today[0].mode !== 'learn' ? today[0] : memory ? null : today.find(({ mode }) => mode !== 'learn');
    if (first) {
      const right = isClean(first);
      const unsure = first.slips > 0 || (first.seeMs !== null && seen.length >= ENOUGH && first.seeMs > SLOW_TO_SEE * median(seen));
      memory = review(memory, !right ? 'again' : unsure ? 'hard' : 'good', lastTry === null ? 0 : day - lastTry);
      failed = !right;
      if (lastTry === null && right && first === goes[0]) stage = 'solid';
      else if (stage === 'first check' || stage === 'second check') {
        stage = !right ? 'learning' : day >= strongOn + SECOND_CHECK ? 'solid' : 'second check';
        if (stage === 'solid') learnedOn = day;
      }
      lastTry = day;
    }
    if (stage === 'learning' && longestRun(today) >= IN_A_ROW) {
      stage = 'first check';
      strongOn = day;
    }
    seen.push(...today.filter(isClean).flatMap(({ seeMs }) => seeMs ?? []));
  }

  const clean = goes.filter(isClean);
  const inSolves = clean.filter(({ source, seeMs }) => source === 'solve' && seeMs !== null);
  // Setting a case up gives it away, so real solves say more about seeing it.
  const looks = (inSolves.length >= ENOUGH ? inSolves : clean).flatMap(({ seeMs }) => seeMs ?? []).slice(-RECENT);
  const turning = clean.slice(-RECENT).map(({ turnMs }) => turnMs);
  const seeMs = looks.length ? median(looks) : null;
  const turnMs = turning.length ? median(turning) : null;

  const solid = stage === 'solid';
  const spent = (turnMs ?? 0) + (kindOf(info.id) === 'cross' ? 0 : seeMs ?? 0);
  const slow = turning.length >= ENOUGH && spent > itemTarget(info, goalMs);
  return {
    item: info.id, memory, seeMs, turnMs, learnedOn,
    state: !memory ? 'new' : !solid ? 'learning' : failed ? 'forgotten' : slow ? 'slow' : 'known',
    due: lastTry === null || !memory || stage === 'learning' ? null
      : stage === 'first check' ? strongOn + FIRST_CHECK
        : stage === 'second check' ? Math.max(lastTry + 1, strongOn + SECOND_CHECK)
          : lastTry + (failed ? 1 : Math.min(LONGEST_DAYS, Math.max(1, Math.round(memory.stability)))),
    lastDay: goes.length ? dayOf(goes[goes.length - 1].at) : null,
    settling: stage === 'first check' || stage === 'second check',
    goes: goes.length,
  };
}

/** The skill for every item in the list. Attempts may be in any order. */
export function skillsOf(catalogue: readonly CatalogueItem[], attempts: readonly Attempt[], goalMs: number): Map<ItemId, Skill> {
  const byItem = group(attempts.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)), ({ item }) => item);
  return new Map(catalogue.map((info) => [info.id, skillOf(info, byItem.get(info.id) ?? [], goalMs)]));
}

/** Cases met in real solves count as goes too. */
export const fromSolves = (reports: readonly SolveReport[]): Attempt[] => reports.flatMap(({ at, steps }) =>
  steps.flatMap(({ cases = [] }) => cases.map(({ item, ok, seeing, turning, turns }): Attempt => ({
    item, at, ok, turns, source: 'solve', mode: 'test', helped: false, firstMs: null, seeMs: seeing, turnMs: turning, slips: 0,
  }))));
