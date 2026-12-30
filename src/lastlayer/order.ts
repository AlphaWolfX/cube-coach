import { CASES, type Case, type CaseId, TWO_LOOK_OLL, TWO_LOOK_PLL, caseOf, mentions } from './cases';
import { followedBy, related, twins } from './related';
import { twoLookCost } from './twolook';

/** How fast someone turns, and how long naming a case takes them. Use the solver's own numbers when there are some. */
export interface Pace { turnsPerSecond: number; /** Seconds. */ look: number }
const USUAL: Pace = { turnsPerSecond: 3, look: 1 };
/** Three times in four, a second look also starts with a top turn. */
const TOP_TURN = 0.75;
/** Learning to spot any new case, compared with learning one more turn. */
const SPOTTING = 4;

export interface Pick {
  id: CaseId;
  /** Comes up once in this many solves. */
  every: number;
  /** Seconds saved each time, compared with two looks. 0 for the 2-look cases themselves. */
  saves: number;
}

/** Seconds a case takes less in one look than in two. */
export function secondsSaved(c: Case, pace: Pace = USUAL): number {
  const two = twoLookCost(c);
  const extra = two.looks - 1;
  return (two.moves - c.algs[0].moves + extra * TOP_TURN) / pace.turnsPerSecond + extra * pace.look;
}

/** What the known cases already teach. */
interface Skills {
  /** Cases whose whole algorithm is part of a known one. */
  inside: Set<CaseId>;
  /** Cases whose algorithm is a known one turned round. */
  follow: Set<CaseId>;
  chunks: Set<string>;
}
const skillsOf = (known: readonly CaseId[]): Skills => ({
  inside: new Set(known.flatMap((id) => related(caseOf(id)).filter(({ how }) => how === 'contains').map((other) => other.id))),
  follow: new Set(known.flatMap((id) => [...followedBy(id)])),
  chunks: new Set(known.flatMap((id) => caseOf(id).algs[0].chunks.map(({ text }) => text))),
});

/** How much there is to learn. A chunk already known counts as one turn. */
function effort(c: Case, { inside, follow, chunks }: Skills): number {
  if (inside.has(c.id)) return SPOTTING;
  const turns = c.algs[0].chunks.reduce((sum, { text, name }) => sum + (name || chunks.has(text) ? 1 : text.split(' ').length), 0);
  return SPOTTING + (follow.has(c.id) ? turns / 2 : turns);
}

const pickOf = (id: CaseId, pace: Pace): Pick => {
  const c = caseOf(id);
  return { id, every: c.outOf / c.chance, saves: [...TWO_LOOK_OLL, ...TWO_LOOK_PLL].includes(id) ? 0 : secondsSaved(c, pace) };
};

/** Lower comes first. An OLL comes up a third as often as most PLLs, so full OLL waits, along with the rare PLLs. */
const stage = (c: Case, { inside }: Skills) => (inside.has(c.id) ? 0 : c.step === 'pll' && c.chance === 4 ? 1 : 2);

/**
 * What to learn next, best first. The 2-look cases come first, because every last layer needs them. Then cases
 * whose algorithm is already part of a known one, then the common PLLs, then everything else. Within each,
 * the most time saved per solve for the least to learn, and each pick makes ones like it easier.
 */
export function learningOrder(known: Iterable<CaseId> = TWO_LOOK_OLL, pace: Pace = USUAL): Pick[] {
  const learned = new Set(known);
  const order = [...TWO_LOOK_OLL, ...TWO_LOOK_PLL].filter((id) => !learned.has(id));
  order.forEach((id) => learned.add(id));
  const worth = new Map(CASES.map((c) => [c.id, (c.chance / c.outOf) * secondsSaved(c, pace)]));
  for (let left = CASES.filter((c) => !learned.has(c.id)); left.length; left = left.filter((c) => !learned.has(c.id))) {
    const skills = skillsOf([...learned]);
    // Nothing is explained by a case that hasn't been learned yet.
    const { id } = left.filter((c) => mentions(c).every((other) => learned.has(other)))
      .map((c) => ({ id: c.id, stage: stage(c, skills), score: worth.get(c.id)! / effort(c, skills) }))
      .reduce((best, c) => ((c.stage - best.stage || best.score - c.score) < 0 ? c : best));
    order.push(id);
    learned.add(id);
  }
  return order.map((id) => pickOf(id, pace));
}

/**
 * The one case to learn now. `learning` holds cases that aren't solid yet. The mirror image of one of those waits,
 * because learning both at once mixes them up.
 */
export function nextToLearn(known: Iterable<CaseId>, learning: ReadonlySet<CaseId> = new Set(), pace: Pace = USUAL): Pick | null {
  const order = learningOrder(known, pace).filter(({ id }) => !learning.has(id));
  return order.find(({ id }) => !twins(caseOf(id)).some((twin) => learning.has(twin))) ?? order[0] ?? null;
}
