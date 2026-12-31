import { crossLevel, crossTask } from './crosses';
import { focusRun } from './focus';
import { tempoNow } from './lookahead';
import { shuffled } from './random';
import type { SessionPart } from './session';
import { IN_A_ROW, type Skill, inOrder, isClean, isKnown, longestRun, rightInARow, usualMs } from './skill';
import { itemTarget } from './targets';
import { type Attempt, BACK_SLOTS, type CatalogueItem, type ItemId, type Kind, type NextTask, type Task, isLastLayer, kindOf } from './types';

/** A new case stops here for the day, even if it isn't going well. */
export const NEW_GOES = 8;
/** A case that's quick enough still comes by now and then, and so do the first few that have never come up. */
const LEAST_COST_MS = 300;
const UNSEEN = 3;

/**
 * Tests each item once, in this order. One that goes wrong comes back alone after one other. Before that,
 * an algorithm is done again straight away with its turns in view, from the same cube: there's nothing to work
 * out about it. Stops after `most` goes, those included.
 */
export function reviews(items: readonly ItemId[], most = Infinity): NextTask {
  const queue: Task[] = items.map((item) => ({ item, mode: 'test' }));
  const missed = new Set<ItemId>();
  let counted = 0;
  return (done) => {
    const last = done.length > counted ? done[done.length - 1] : undefined;
    counted = done.length;
    if (last?.mode === 'test' && !isClean(last) && !missed.has(last.item)) {
      missed.add(last.item);
      queue.splice(1, 0, { item: last.item, mode: 'test' });
      if (isLastLayer(last.item)) queue.unshift({ item: last.item, mode: 'learn', again: true });
    }
    return done.length < most ? queue.shift() ?? null : null;
  };
}

/** The same as `reviews`, round after round in a new order, for as long as they like. */
export function mixed(items: readonly ItemId[], random = Math.random): NextTask {
  let round: NextTask = () => null;
  return (done, skipped) => {
    const task = round(done, skipped);
    if (task) return task;
    const last = done.at(-1)?.item;
    const order = shuffled(items, random).sort((a, b) => Number(a === last) - Number(b === last));
    round = reviews(order);
    return round(done);
  };
}

/**
 * One case to learn, with its turns in view all the time, until it's gone right three times in a row. Whoever puts them
 * away does it alone from then on: see `Coached.hide`. Skipping the case ends it for the day.
 */
export function newCase(item: ItemId, most = NEW_GOES): NextTask {
  let over = false;
  return (done, skipped) => {
    over ||= skipped?.item === item || done.length >= most || rightInARow(done.filter((go) => go.item === item)) >= IN_A_ROW;
    return over ? null : { item, mode: 'learn' };
  };
}

/** Counts goes and skips, so skipping always gets to the end. */
function counter(goes: number): (done: readonly Attempt[], skipped?: Task) => boolean {
  let skips = 0;
  return (done, skipped) => {
    if (skipped) skips++;
    return done.length + skips >= goes;
  };
}

/** Crosses that get harder or easier with how they go. `before` is every one so far, oldest first. */
export function crosses(goes: number, before: readonly Attempt[]): NextTask {
  const isOver = counter(goes);
  return (done, skipped) => (isOver(done, skipped) ? null : crossTask(crossLevel([...before, ...done])));
}

/** Pairs at a pace that keeps up with the solver. */
export function toTheBeat(item: ItemId, goes: number, bpm: number, before: readonly Attempt[] = []): NextTask {
  const isOver = counter(goes);
  return (done, skipped) => (isOver(done, skipped) ? null : { item, mode: 'test', bpm: tempoNow([...before, ...done], bpm, item) });
}

export interface WeakFacts {
  catalogue: readonly CatalogueItem[];
  /** As they are now: every go changes them. */
  skills: () => ReadonlyMap<ItemId, Skill>;
  goalMs: number;
  random?: () => number;
}

/** The cases of one step for as long as they like. The more time one costs in an average solve, the more often it comes. */
export function weakCases(kind: Kind, { catalogue, skills, goalMs, random = Math.random }: WeakFacts): NextTask {
  const cases = catalogue.filter(({ id }) => kindOf(id) === kind);
  let last: ItemId | null = null;
  return () => {
    const known = skills();
    const isSeen = ({ id }: CatalogueItem) => (known.get(id)?.goes ?? 0) > 0;
    const pool = [...cases.filter(isSeen), ...cases.filter((info) => !isSeen(info)).slice(0, UNSEEN)].filter(({ id }) => id !== last);
    const weights = pool.map((info) => {
      const skill = known.get(info.id);
      return info.share * Math.max(LEAST_COST_MS, skill?.goes ? usualMs(skill) - itemTarget(info, goalMs) : 0);
    });
    let left = random() * weights.reduce((sum, weight) => sum + weight, 0);
    last = pool[Math.max(0, weights.findIndex((weight) => (left -= weight) < 0))].id;
    return { item: last, mode: 'test' };
  };
}

export interface BlockFacts {
  now: string | number | Date;
  skills: ReadonlyMap<ItemId, Skill>;
  /** Cases they say they know. */
  knows?: ReadonlySet<ItemId>;
  attempts: readonly Attempt[];
  /** The pace to begin with the first time: see `firstTempo`. */
  bpm: number;
}

/**
 * The goes for one part of a session, for `Drill`. Ask for them when the part starts. Real solves
 * have none: `SolveFlow` runs those.
 */
export function tasksFor({ part, items, goes, focus }: SessionPart, { now, knows = new Set(), attempts, bpm }: BlockFacts): NextTask {
  const [item] = items;
  if (part === 'solves') return () => null;
  if (part === 'review') return reviews(items);
  if (part === 'new') return newCase(item, goes);
  if (focus) {
    const run = focusRun(focus, Math.random, [...knows]);
    return (done, skipped) => (done.length < goes ? run(done, skipped) : null);
  }
  const before = inOrder(attempts, now);
  // One back slot after another, each a new pair.
  if (item === BACK_SLOTS) {
    const isOver = counter(goes);
    return (done, skipped) => (isOver(done, skipped) ? null : { item, mode: 'test' });
  }
  if (isLastLayer(item) || kindOf(item) === 'f2l') return reviews(items, goes);
  if (kindOf(item) === 'cross') return crosses(goes, before);
  return toTheBeat(item, goes, bpm, before);
}
