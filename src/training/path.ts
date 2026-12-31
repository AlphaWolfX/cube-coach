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
  /** For a perm they know: an algorithm that's easier than theirs and hasn't stuck yet. */
  easier?: Easier;
}

export interface Easier {
  alg: string;
  /** Why it's easier, in a few words. Empty for one they chose themselves. */
  why: string;
  /** They've begun to change to it. */
  taken?: boolean;
}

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
 * practice, or done in one look in a solve. One that's begun is finished first, wherever it is in the order: a new
 * perm before a change of algorithm.
 */
export function pathOf(step: 'oll' | 'pll', { catalogue, skills, said, easier }: PathFacts): PathStep[] {
  const all = catalogue.filter(({ id }) => kindOf(id) === step).map(({ id, name, share }) => {
    const skill = skills.get(id);
    const known = !!skill && isKnown(skill, said);
    const other = known ? easier?.get(id) : undefined;
    return { one: { item: id, name, share }, skill, known, other };
  });
  const now = all.find(({ known, skill }) => !known && skill?.goes) ?? all.find(({ other }) => other?.taken) ?? all.find(({ known, other }) => !known || other);
  return all.map((it): PathStep => {
    const { one, skill, known, other } = it;
    if (it !== now) return known ? { ...one, is: 'known', ...(other && { easier: other }) } : { ...one, is: 'later' };
    if (other) return { ...one, is: 'now', phase: 'easier', easier: other };
    if (skill?.check) return { ...one, is: 'now', phase: 'check', ...(skill.due !== null && { due: skill.due }) };
    return { ...one, is: 'now', phase: skill?.goes ? 'learning' : 'new' };
  });
}

/** The one to learn now. */
export const nowOn = (path: readonly PathStep[]): PathStep | null => path.find(({ is }) => is === 'now') ?? null;
/** Those that wait: nothing begins them. */
export const heldBack = (path: readonly PathStep[]): Set<ItemId> => new Set(path.filter(({ is }) => is === 'later').map(({ item }) => item));

/** Nobody is taught a whole OLL in one look before their solves are this fast: two looks get them there. */
export const FULL_OLL_UNDER_MS = 40_000;

/** The OLL cases beyond two looks, for as long as a solve usually takes longer than that, or nobody knows: nothing begins one of these. */
export const fullOllWaits = (catalogue: readonly CatalogueItem[], usualMs: number | null): Set<ItemId> =>
  new Set(usualMs !== null && usualMs <= FULL_OLL_UNDER_MS ? [] : catalogue.filter(({ id, looks }) => kindOf(id) === 'oll' && looks !== 2).map(({ id }) => id));
