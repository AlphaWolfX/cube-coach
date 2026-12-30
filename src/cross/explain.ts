import { CROSS_EDGES } from './edges';
import { IDEA_KINDS, type Idea, findIdeas } from './ideas';
import type { Reading } from './reading';
import { say } from './words';

const MOST_IDEAS = 3;
/** Ideas that save nothing only fill in when there are fewer than this. */
const ENOUGH_IDEAS = 2;

export interface Explanation {
  /** In the order they come up. No two are about the same turn. */
  ideas: Idea[];
  /** The one that saves most. */
  headline: Idea | null;
  /** How to begin: about the first turn if anything can be said about it. Often one of `ideas`. */
  opening: Idea | null;
}

const byWorth = (a: Idea, b: Idea): number =>
  b.saves - a.saves || a.from - b.from || IDEA_KINDS.indexOf(a.kind) - IDEA_KINDS.indexOf(b.kind);

/** The few sentences a route deserves. Turns that speak for themselves get none. */
export function explain(reading: Reading): Explanation {
  if (!reading.steps.length) return { ideas: [], headline: null, opening: null };
  const ideas = findIdeas(reading).filter(({ saves }) => saves >= 0);
  const [{ places }] = reading.steps;
  const start: Idea | null = places === null ? null
    : { kind: 'start', text: say.start(places, reading.offsets[1] === 0), from: 0, to: 1, edges: [CROSS_EDGES[places]], saves: 0 };
  if (start && ideas.every(({ saves }) => saves === 0)) ideas.push(start);
  ideas.sort(byWorth);

  // A route that opens with a turn that only prepares looks pointless until that's explained.
  const first = ideas.find(({ from }) => from === 0);
  const chosen = first && places === null ? [first] : [];
  for (const idea of ideas) {
    const overlaps = chosen.some((other) => idea.from < other.to && other.from < idea.to);
    if (!overlaps && chosen.length < (idea.saves > 0 ? MOST_IDEAS : ENOUGH_IDEAS)) chosen.push(idea);
  }
  const headline = [...chosen].sort(byWorth)[0] ?? null;
  chosen.sort((a, b) => a.from - b.from);
  return { ideas: chosen, headline, opening: chosen[0]?.from === 0 ? chosen[0] : start ?? chosen[0] ?? null };
}
