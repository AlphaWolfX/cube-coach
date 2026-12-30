import { blindItem, blindLevel } from './blind';
import { dayOf } from './days';
import { tempoNow } from './lookahead';
import { type SessionPart, slowOnes } from './session';
import { IN_A_ROW, type Skill, isClean, longestRun } from './skill';
import { type Attempt, type ItemId, type NextTask, type Task, kindOf } from './types';

/** A new case stops here for the day, even if it isn't going well. */
const MOST_GOES = 8;
const GUIDED_GOES = 2;
const MIXED_IN = 3;

/**
 * Tests each item once. One that goes wrong is done again straight away with help at hand, and
 * comes back alone after one other.
 */
export function reviews(items: readonly ItemId[]): NextTask {
  const queue: Task[] = items.map((item) => ({ item, mode: 'test' }));
  const missed = new Set<ItemId>();
  let counted = 0;
  return (done) => {
    const last = done.length > counted ? done[done.length - 1] : undefined;
    counted = done.length;
    if (last?.mode === 'test' && !isClean(last) && !missed.has(last.item)) {
      missed.add(last.item);
      queue.unshift({ item: last.item, mode: 'help' });
      queue.splice(2, 0, { item: last.item, mode: 'test' });
    }
    return queue.shift() ?? null;
  };
}

/**
 * One new case: twice with every turn shown, once with help after a pause, then alone until it's
 * gone right three times in a row. From the second time alone, a known case comes in between.
 */
export function newCase(item: ItemId, known: readonly ItemId[], started = false): NextTask {
  let mixed = 0;
  let mixNext = false;
  return (done) => {
    const goes = done.filter((go) => go.item === item);
    const guided = goes.filter(({ mode }) => mode === 'learn').length;
    const alone = goes.filter(({ mode }) => mode !== 'learn');
    if (goes.length >= MOST_GOES || longestRun(goes) >= IN_A_ROW) return null;
    if (guided < (started ? 0 : GUIDED_GOES)) return { item, mode: 'learn' };
    const last = alone.at(-1);
    if (!last || !isClean(last)) {
      mixNext = false;
      return { item, mode: 'help' };
    }
    if (mixNext && known.length) {
      mixNext = false;
      return { item: known[mixed++ % known.length], mode: 'test' };
    }
    mixNext = true;
    return { item, mode: 'test' };
  };
}

/** Blind crosses, getting harder or easier with how they go. `before` is every blind cross so far. */
export const blindCrosses = (goes: number, before: readonly Attempt[]): NextTask => (done) =>
  (done.length < goes ? { item: blindItem(blindLevel([...before, ...done])), mode: 'blind' } : null);

/** Pairs to a metronome that keeps up with the solver. */
export const toTheBeat = (item: ItemId, goes: number, bpm: number, before: readonly Attempt[] = []): NextTask => (done) =>
  (done.length < goes ? { item, mode: 'test', bpm: tempoNow([...before, ...done], bpm) } : null);

export interface BlockFacts {
  now: string | number | Date;
  skills: ReadonlyMap<ItemId, Skill>;
  attempts: readonly Attempt[];
  /** Where the metronome starts the first time: see `firstTempo`. */
  bpm: number;
}

/** The goes for one part of a session. Ask for it when the part starts, so it knows how the day has gone. */
export function tasksFor({ part, spot, items, goes }: SessionPart, { now, skills, attempts, bpm }: BlockFacts): NextTask {
  const nothing: NextTask = () => null;
  if (part === 'review') return reviews([...items, ...slowOnes(items, skills)]);
  if (part === 'solves') return nothing;
  if (part === 'new') {
    const [item] = items;
    const all = [...skills.values()];
    if (all.some(({ state, lastDay }) => state === 'forgotten' && lastDay === dayOf(now))) return nothing;
    const known = all.filter((skill) => ['known', 'slow'].includes(skill.state) && kindOf(skill.item) === kindOf(item))
      .toSorted((a, b) => (a.lastDay ?? 0) - (b.lastDay ?? 0)).slice(0, MIXED_IN).map((skill) => skill.item);
    return newCase(item, known, (skills.get(item)?.goes ?? 0) > 0);
  }
  if (spot === 'cross') return blindCrosses(goes, attempts);
  if (spot === 'finding') return toTheBeat(items[0], goes, bpm, attempts);
  return reviews(Array.from({ length: goes }, (_, i) => items[i % items.length]));
}
