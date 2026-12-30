import { DAY_MS, dayOf } from './days';
import { type Memory, review } from './fsrs';
import { insert, itemTarget, median, middle } from './targets';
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
  /** It has gone right three times in a row in one day, and now waits for its first or second check on a later one. */
  check: 1 | 2 | null;
  /** The last go alone wasn't clean. */
  slipped: boolean;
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

/** Done alone and in one go. */
export const isClean = ({ ok, helped, mode, mistake }: Attempt): boolean =>
  ok && !helped && mode !== 'learn' && mistake?.kind !== 'long';

export const isSolid = ({ state }: Skill): boolean => state === 'known' || state === 'slow';
/** What they say they know counts until a go shows otherwise. */
export const isKnown = (skill: Skill, knows: ReadonlySet<ItemId>): boolean => (skill.goes ? isSolid(skill) : knows.has(skill.item));

/** How long a go usually takes. Planning a cross happens before the solve starts, so it doesn't count. */
export const usualMs = ({ item, seeMs, turnMs }: Pick<Skill, 'item' | 'seeMs' | 'turnMs'>): number =>
  (turnMs ?? 0) + (kindOf(item) === 'cross' ? 0 : seeMs ?? 0);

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

/**
 * Oldest first. Goes dated more than a day from now are left out: the clock was wrong when they
 * were saved, and they'd hide everything that came after them.
 */
export function inOrder(attempts: readonly Attempt[], now: string | number | Date): Attempt[] {
  const latest = new Date(new Date(now).getTime() + DAY_MS).toISOString();
  return attempts.filter(({ at }) => at <= latest).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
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

/** The days it was practised, oldest first. Flying west can make a day come round again; that's still the same one. */
function byDay(goes: readonly Attempt[]): Map<number, Attempt[]> {
  let latest = -Infinity;
  return group(goes, ({ at, day }) => (latest = Math.max(latest, day ?? dayOf(at))));
}

/** Everything about one item, worked out from every go at it, oldest first and none from the future. */
export function skillOf(info: Pick<CatalogueItem, 'id' | 'looks'>, attempts: readonly Attempt[], goalMs = Infinity): Skill {
  const started = attempts.findIndex((go) => go.source === 'drill' || go.ok);
  // A case that came up in a solve before it was ever practised says nothing about forgetting.
  const goes = started < 0 ? [] : attempts.slice(started);
  let memory: Memory | null = null;
  let lastDay: number | null = null;
  let lastTry: number | null = null;
  let stage: 'learning' | 'first check' | 'second check' | 'solid' = 'learning';
  let strongOn = 0;
  let failed = false;
  let learnedOn: number | null = null;
  /** Kept in order, because its middle is needed again every day. */
  const seen: number[] = [];

  for (const [day, today] of byDay(goes)) {
    lastDay = day;
    // Only the first go of a day tests memory, and not if the turns were just shown.
    const first = today[0].mode !== 'learn' ? today[0] : memory ? null : today.find(({ mode }) => mode !== 'learn');
    if (first) {
      const right = isClean(first);
      const unsure = first.slips > 0 || (first.seeMs !== null && seen.length >= ENOUGH && first.seeMs > SLOW_TO_SEE * middle(seen));
      memory = review(memory, !right ? 'again' : unsure ? 'hard' : 'good', lastTry === null ? 0 : day - lastTry);
      if (lastTry === null) {
        // Tested before it was ever taught: the solver says they know it. One slip doesn't prove them wrong.
        const tested = first === goes[0];
        if (tested && (right || today.some((go) => go.mode === 'test' && isClean(go)))) stage = 'solid';
      } else if (stage === 'solid') {
        // Two days running is no slip.
        if (!right && failed) [stage, learnedOn] = ['learning', null];
      } else if (stage === 'learning') {
        // Right after a night's sleep is as good as three in a row the day before.
        if (right) [stage, strongOn] = ['second check', day - FIRST_CHECK];
      } else {
        stage = !right ? 'learning' : day >= strongOn + SECOND_CHECK ? 'solid' : 'second check';
        if (stage === 'solid') learnedOn = day;
      }
      failed = !right;
      lastTry = day;
    }
    if (stage === 'learning' && longestRun(today) >= IN_A_ROW) {
      stage = 'first check';
      strongOn = day;
    }
    for (const go of today) if (isClean(go) && go.seeMs !== null) insert(seen, go.seeMs);
  }

  const clean = goes.filter(isClean);
  const inSolves = clean.filter(({ source, seeMs }) => source === 'solve' && seeMs !== null);
  // Setting a case up gives it away, so real solves say more about seeing it.
  const looks = (inSolves.length >= ENOUGH ? inSolves : clean).flatMap(({ seeMs }) => seeMs ?? []).slice(-RECENT);
  const turning = clean.slice(-RECENT).map(({ turnMs }) => turnMs);
  const seeMs = looks.length ? median(looks) : null;
  const turnMs = turning.length ? median(turning) : null;
  const lastAlone = goes.findLast(({ mode }) => mode !== 'learn');

  const solid = stage === 'solid';
  const slow = turning.length >= ENOUGH && usualMs({ item: info.id, seeMs, turnMs }) > itemTarget(info, goalMs);
  return {
    item: info.id, memory, seeMs, turnMs, learnedOn, lastDay,
    state: !memory ? 'new' : !solid ? 'learning' : failed ? 'forgotten' : slow ? 'slow' : 'known',
    due: lastTry === null || !memory ? null
      : stage === 'learning' ? lastTry + 1
        : stage === 'first check' ? strongOn + FIRST_CHECK
          : stage === 'second check' ? Math.max(lastTry + 1, strongOn + SECOND_CHECK)
            : lastTry + (failed ? 1 : Math.min(LONGEST_DAYS, Math.max(1, Math.round(memory.stability)))),
    check: stage === 'first check' ? 1 : stage === 'second check' ? 2 : null,
    slipped: lastAlone !== undefined && !isClean(lastAlone),
    goes: goes.length,
  };
}

/** The skill for every item in the list. Attempts may be in any order. */
export function skillsOf(
  catalogue: readonly CatalogueItem[], attempts: readonly Attempt[], goalMs: number, now: string | number | Date,
): Map<ItemId, Skill> {
  const byItem = group(inOrder(attempts, now), ({ item }) => item);
  return new Map(catalogue.map((info) => [info.id, skillOf(info, byItem.get(info.id) ?? [], goalMs)]));
}

/** Cases met in real solves count as goes too. */
export const fromSolves = (reports: readonly SolveReport[]): Attempt[] => reports.flatMap(({ at, steps }) => {
  const day = dayOf(at);
  return steps.flatMap(({ cases = [] }) => cases.map(({ item, ok, seeing, turning, turns }): Attempt => ({
    item, at, day, ok, turns, source: 'solve', mode: 'test', helped: false, firstMs: null, seeMs: seeing, turnMs: turning, slips: 0,
  })));
});
