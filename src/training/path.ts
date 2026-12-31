import { type Skill, isKnown } from './skill';
import { type CatalogueItem, type ItemId, kindOf } from './types';

/** One perm on the way to knowing all of them. */
export interface PathStep {
  item: ItemId;
  name: string;
  /** Chance of meeting it in one solve. */
  share: number;
  /** known: nothing to learn. now: the one to learn. later: it waits until that one has stuck. */
  is: 'known' | 'now' | 'later';
  /**
   * For the one to learn. new: never practised. learning: begun. check: it went right, and whether it stuck shows on a
   * later day, `due`. easier: they know the case, and there's an easier algorithm than theirs.
   */
  phase?: 'new' | 'learning' | 'check' | 'easier';
  due?: number;
  /** For an easier one: the algorithm, and why it's easier, in a few words. Empty once they've chosen it. */
  easier?: Easier;
}

export interface Easier { alg: string; why: string }

export interface PathFacts {
  /** In learning order: most to win for the least to learn first, after what two looks need. */
  catalogue: readonly CatalogueItem[];
  skills: ReadonlyMap<ItemId, Skill>;
  /** Cases they say they know. */
  said: ReadonlySet<ItemId>;
  /** Cases they know with an easier algorithm than theirs that hasn't stuck yet. */
  easier?: ReadonlyMap<ItemId, Easier>;
}

/**
 * Every case of a step in the order to learn them, with exactly one to learn now, or none once all are known. What
 * they know is left out, so nothing is taught twice, and nothing new comes before the last one has stuck: solid in
 * practice, or done in one look in a solve.
 */
export function pathOf(step: 'oll' | 'pll', { catalogue, skills, said, easier }: PathFacts): PathStep[] {
  let isFound = false;
  return catalogue.filter(({ id }) => kindOf(id) === step).map(({ id, name, share }): PathStep => {
    const skill = skills.get(id);
    const known = !!skill && isKnown(skill, said);
    const other = known ? easier?.get(id) : undefined;
    const one = { item: id, name, share };
    if (known && (!other || isFound)) return { ...one, is: 'known', ...(other && { easier: other }) };
    if (isFound) return { ...one, is: 'later' };
    isFound = true;
    if (other) return { ...one, is: 'now', phase: 'easier', easier: other };
    if (skill?.check) return { ...one, is: 'now', phase: 'check', ...(skill.due !== null && { due: skill.due }) };
    return { ...one, is: 'now', phase: skill?.goes ? 'learning' : 'new' };
  });
}

/** The one to learn now. */
export const nowOn = (path: readonly PathStep[]): PathStep | null => path.find(({ is }) => is === 'now') ?? null;
/** Those that wait: nothing begins them. */
export const heldBack = (path: readonly PathStep[]): Set<ItemId> => new Set(path.filter(({ is }) => is === 'later').map(({ item }) => item));
