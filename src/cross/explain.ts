import { CROSS_EDGES } from './edges';
import { IDEA_KINDS, type Idea, findIdeas, parkText } from './ideas';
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
  /** How to begin: always about the first turn. Often one of `ideas`. Null if there's nothing simple to say about it. */
  opening: Idea | null;
}

export const byWorth = (a: Idea, b: Idea): number =>
  b.saves - a.saves || a.from - b.from || IDEA_KINDS.indexOf(a.kind) - IDEA_KINDS.indexOf(b.kind);

/** The few sentences a route deserves. Turns that speak for themselves get none. */
export function explain(reading: Reading): Explanation {
  if (!reading.steps.length) return { ideas: [], headline: null, opening: null };
  const [{ places }] = reading.steps;
  // A route that opens with a turn that only prepares looks pointless until that's explained, even if it saves nothing.
  const ideas = findIdeas(reading).filter(({ saves, from }) => saves >= 0 || (from === 0 && places === null));
  const start: Idea | null = places === null ? null
    : { kind: 'start', text: say.start(places, reading.offsets[1] === 0), from: 0, to: 1, edges: [CROSS_EDGES[places]], saves: 0 };
  if (start && ideas.every(({ saves }) => saves === 0)) ideas.push(start);
  ideas.sort(byWorth);

  const first = ideas.find(({ from }) => from === 0);
  const picked = first && places === null ? [first] : [];
  for (const idea of ideas) {
    const overlaps = picked.some((other) => idea.from < other.to && other.from < idea.to);
    if (!overlaps && picked.length < (idea.saves > 0 ? MOST_IDEAS : ENOUGH_IDEAS)) picked.push(idea);
  }
  picked.sort((a, b) => a.from - b.from);
  const chosen = picked.map((idea) => (idea.kind === 'park' ? { ...idea, text: parkingAmong(reading, idea, picked) } : idea));
  return {
    ideas: chosen,
    headline: [...chosen].sort(byWorth)[0] ?? null,
    opening: chosen[0]?.from === 0 ? chosen[0] : start,
  };
}

/** An edge is never put somewhere without saying why, either right away or when the turn that carries it comes. */
function parkingAmong(reading: Reading, { from, edges }: Idea, picked: readonly Idea[]): string {
  const { carriedBy } = reading.steps[from].parks!;
  const told = picked.some(({ kind, ...other }) => (kind === 'double' || kind === 'swap' || kind === 'chain')
    && other.from <= carriedBy && carriedBy < other.to && other.edges.includes(edges[1]));
  const again = picked.some((other) => other.kind === 'park' && other.from < from);
  return parkText(reading, from, { again, reason: !told });
}
