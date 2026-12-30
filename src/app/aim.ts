import { caseOf } from '../lastlayer';
import type { Attempt, CatalogueItem, Focus } from '../training';
import { caseIn, habitOf } from './coaches';
import { choicesFor } from './walks';

/** A case to work on, with what a teacher would say before it. */
export interface Aim extends Focus {
  /** What a person calls it. Empty for a pair. */
  name: string;
  /** What goes wrong and what to do about it, in a sentence or two. */
  why: string;
  /** Another algorithm that's clearly easier than theirs: that's the one that's practised then. */
  choice?: { alg: string; theirs: string };
}

const seconds = (ms: number) => `${(ms / 1_000).toFixed(1)} s`;

/** `goes` are those at this case, oldest first, and `preferred` the algorithm they chose for it, if they did. */
export function aimOf(focus: Focus, { name }: CatalogueItem, preferred: string | undefined, goes: readonly Attempt[]): Aim {
  const { item, trouble, figure } = focus;
  if (item.startsWith('f2l:')) return { ...focus, name, why: pairWhy(focus) };
  const it = caseOf(caseIn(item));
  const called = it.step === 'pll' ? `the ${name} perm` : name;
  if (trouble === 'new') return { ...focus, name, why: `${capital(called)}, in one look instead of two.` };
  const { all, better, theirs } = choicesFor(item, preferred, goes);
  // Whoever has trouble with their algorithm gets the easier one first. Being slow to see it has nothing to do with that.
  if (better && theirs && trouble !== 'seeing') {
    const { about } = all.find(({ key }) => key === better)!;
    // They have to learn it, so every turn is shown first and time comes later.
    return { ...focus, trouble: 'new', name, why: `An easier ${name}${it.step === 'pll' ? ' perm' : ''}: ${lower(about)}.`, choice: { alg: better, theirs } };
  }
  const habit = trouble === 'wrong' && habitOf(item, goes, preferred ? { [item]: preferred } : {});
  const why = habit ? habit.said
    : trouble === 'wrong' ? `${capital(called)}. Once slowly, then to time.`
    : trouble === 'seeing' ? `${seconds(figure!.value)} to see ${called}. ${it.look}`
      : `${seconds(figure!.value)} to turn ${called}. Slower turns, but no stops.`;
  return { ...focus, name, why };
}

function pairWhy({ trouble, figure }: Focus): string {
  const { value, of } = figure!;
  return trouble === 'turns' ? `You use ${value} turns for this one. ${of} are enough.`
    : trouble === 'seeing' ? `You look for ${seconds(value)}. Find the white corner first, then its edge.`
      : `You turn for ${seconds(value)}. Slower turns, but no stops.`;
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const lower = (text: string) => (/^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);
