import { DAY_MS, dayOf } from './days';
import { type Memory, review } from './fsrs';
import { insert, itemTarget, median, middle } from './targets';
import { type Attempt, type CatalogueItem, type ItemId, type SolveReport, isLastLayer, kindOf } from './types';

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
  /** Goes that say something about knowing it. */
  goes: number;
  /** It went right in a solve, but not often enough yet to go without a check. */
  hunch: boolean;
  /** How often a last-layer case was done in one look in solves. */
  times: number;
  /**
   * In a solve it was there and was done some other way, and it hasn't gone right alone since. Whatever they say, they
   * don't know it: it's one to learn.
   */
  otherWay: boolean;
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
/** A last-layer case needs no check once it went right this often in the last few solves it came up in. Once may have been luck. */
const SURE = { right: 2, of: 3 };
/** Whoever takes longer than this to see it, or for each turn, is working it out or reading it somewhere. */
const WORKED_OUT = { seeMs: 8_000, turnMs: 1_000 };

/** Done alone and in one go. */
export const isClean = ({ ok, helped, mode, mistake }: Attempt): boolean =>
  ok && !helped && mode !== 'learn' && mistake?.kind !== 'long';

/** The same, or without a wrong turn while all of them were in view: that's good enough to go on with, but it says nothing about knowing it. */
export const isRight = (go: Attempt): boolean => isClean(go) || (go.mode === 'learn' && go.ok && !go.slips && !go.mistake);
/** How many of the last goes went right, one after another. */
export const rightInARow = (goes: readonly Attempt[]): number => goes.length - 1 - goes.findLastIndex((go) => !isRight(go));

export const isSolid = ({ state }: Skill): boolean => state === 'known' || state === 'slow';
/** Done once in a solve is known for good. Otherwise what they say counts, until a go shows otherwise: in practice, or a solve in which it was done some other way. */
export const isKnown = (skill: Skill, knows: ReadonlySet<ItemId>): boolean => skill.times > 0 || (skill.goes ? isSolid(skill) : knows.has(skill.item) && !skill.otherWay);
/** What they say they know, without what their solves show otherwise. */
export const believed = (knows: Iterable<ItemId>, skills: ReadonlyMap<ItemId, Skill>): Set<ItemId> => new Set([...knows].filter((item) => !skills.get(item)?.otherWay));

/** Went wrong in a solve. */
export const isWrong = ({ source, ok, split }: Attempt): boolean => source === 'solve' && !ok && !split;

/**
 * The goes at one case that did it in one look in a solve, oldest first like `goes`. If the case went wrong in that solve
 * after its algorithm was done, that was held the wrong way.
 */
export const doneInSolves = (goes: readonly Attempt[]): Attempt[] => goes.filter((go, i) => {
  if (go.source !== 'solve' || !isClean(go)) return false;
  for (let next = i + 1; goes[next]?.at === go.at; next++) if (isWrong(goes[next])) return false;
  return true;
});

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

export function group<K, T>(list: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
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

/** In a real solve, in one look, by heart. */
const isSure = (go: Attempt): boolean => go.source === 'solve' && isClean(go) && (go.seeMs ?? 0) <= WORKED_OUT.seeMs && go.turnMs <= WORKED_OUT.turnMs * go.turns;

/** The solves before this place show that it's known. Twice in one solve is once: the second time it was still in the hands. */
function isShown(goes: readonly Attempt[], end: number): boolean {
  let right = 0;
  let last = '';
  for (let i = end - 1, solves = 0; i >= 0 && solves < SURE.of; i--) {
    const go = goes[i];
    if (go.source !== 'solve' || go.at === last) continue;
    last = go.at;
    solves++;
    if (isSure(go)) right++;
    else if (solves === 1) return false;
  }
  return right >= SURE.right;
}

/**
 * Everything about one item, worked out from every go at it, oldest first and none from the future.
 * `isSaid`: they say they know it, so it's enough for it to go right once.
 */
export function skillOf(info: Pick<CatalogueItem, 'id' | 'looks'>, attempts: readonly Attempt[], goalMs = Infinity, isSaid = false): Skill {
  const isLast = isLastLayer(info.id);
  const isUnsure = isLast && !isSaid;
  const shown = isUnsure ? attempts.findIndex((_, i) => isShown(attempts, i + 1)) : -1;
  // A case that came up in a solve before it was ever practised says nothing about forgetting, and going right once says little.
  const started = attempts.findIndex((go, i) => go.source === 'drill' || (go.ok && (!isUnsure || (i <= shown && isSure(go)))));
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

  /** The goes up to the end of the day that's looked at. */
  let sofar = 0;

  for (const [day, today] of byDay(goes)) {
    lastDay = day;
    sofar += today.length;
    // Only the first go of a day tests memory, and not if the turns were just shown.
    const first = today[0].mode !== 'learn' ? today[0] : memory ? null : today.find(({ mode }) => mode !== 'learn');
    if (first) {
      const right = isClean(first);
      const unsure = first.slips > 0 || (first.seeMs !== null && seen.length >= ENOUGH && first.seeMs > SLOW_TO_SEE * middle(seen));
      memory = review(memory, !right ? 'again' : unsure ? 'hard' : 'good', lastTry === null ? 0 : day - lastTry);
      if (lastTry === null && stage === 'learning') {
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
    // With its turns in view it was only learned. Whether it stuck is seen the next day, without them.
    if (stage === 'learning' && (longestRun(today) >= IN_A_ROW || today.some((_, i) => rightInARow(today.slice(0, i + 1)) >= IN_A_ROW))) {
      stage = 'first check';
      strongOn = day;
    }
    // Real solves give nothing away, so doing it there again and again is as good as any check.
    if (isLast && today.some(({ source }) => source === 'solve') && isShown(goes, sofar)) {
      if (stage !== 'solid' && goes[0].source === 'drill') learnedOn = day;
      [stage, failed] = ['solid', false];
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
    state: !memory && stage === 'learning' ? 'new' : !solid ? 'learning' : failed ? 'forgotten' : slow ? 'slow' : 'known',
    due: stage === 'first check' ? strongOn + FIRST_CHECK
      : lastTry === null || !memory ? null
        : stage === 'learning' ? lastTry + 1
          : stage === 'second check' ? Math.max(lastTry + 1, strongOn + SECOND_CHECK)
            : lastTry + (failed ? 1 : Math.min(LONGEST_DAYS, Math.max(1, Math.round(memory.stability)))),
    check: stage === 'first check' ? 1 : stage === 'second check' ? 2 : null,
    slipped: lastAlone !== undefined && !isClean(lastAlone),
    goes: goes.length,
    hunch: !goes.length && attempts.slice(-SURE.of).some(isClean),
    times: isLast ? doneInSolves(attempts).length : 0,
    otherWay: isLast && attempts.slice(attempts.findLastIndex(isClean) + 1).some(({ source, other, helped }) => source === 'solve' && other && !helped),
  };
}

/** The skill for every item in the list. Attempts may be in any order. `knows` are the ones they say they know. */
export function skillsOf(
  catalogue: readonly CatalogueItem[], attempts: readonly Attempt[], goalMs: number, now: string | number | Date, knows?: ReadonlySet<ItemId>,
): Map<ItemId, Skill> {
  const byItem = group(inOrder(attempts, now), ({ item }) => item);
  return new Map(catalogue.map((info) => [info.id, skillOf(info, byItem.get(info.id) ?? [], goalMs, knows?.has(info.id))]));
}

/** Cases met in real solves count as goes too. */
export const fromSolves = (reports: readonly SolveReport[]): Attempt[] => reports.flatMap(({ at, steps }) => {
  const day = dayOf(at);
  return steps.flatMap(({ cases = [] }) => cases.map(({ item, ok, seeing, turning, turns, alg, split, slip, other, helped = false }): Attempt => ({
    item, at, day, ok, turns, source: 'solve', mode: 'test', helped, firstMs: null, seeMs: seeing, turnMs: turning, slips: 0, ...(alg && { alg }), ...(split && { split }), ...(slip && { slip }), ...(other && { other }),
  })));
});
