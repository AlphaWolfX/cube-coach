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
function learn(id: CaseId, { inside, follow, chunks }: Skills): void {
  for (const other of related(caseOf(id))) if (other.how === 'contains') inside.add(other.id);
  for (const other of followedBy(id)) follow.add(other);
  for (const { text } of caseOf(id).algs[0].chunks) chunks.add(text);
}

/** How much there is to learn. A chunk already known counts as one turn. */
function effort(c: Case, { inside, follow, chunks }: Skills): number {
  if (inside.has(c.id)) return SPOTTING;
  // The start of a known one is known too: the hands only have to stop sooner.
  const isKnown = (text: string) => [...chunks].some((known) => `${known} `.startsWith(`${text} `));
  const turns = c.algs[0].chunks.reduce((sum, { text, name }) => sum + (name || isKnown(text) ? 1 : text.split(' ').length), 0);
  return SPOTTING + (follow.has(c.id) ? turns / 2 : turns);
}

const pickOf = (id: CaseId, pace: Pace): Pick => {
  const c = caseOf(id);
  return { id, every: c.outOf / c.chance, saves: [...TWO_LOOK_OLL, ...TWO_LOOK_PLL].includes(id) ? 0 : secondsSaved(c, pace) };
};

/** An OLL comes up a third as often as most PLLs, so full OLL waits, along with the rare PLLs. */
const isCommon = (c: Case) => c.step === 'pll' && c.chance === 4;

/**
 * What to learn next, best first. The 2-look cases come first, because every last layer needs them. Then the
 * common PLLs, then everything else. Within each, the most time saved per solve for the least to learn, and
 * each pick makes ones like it easier.
 */
export function learningOrder(known: Iterable<CaseId> = TWO_LOOK_OLL, pace: Pace = USUAL): Pick[] {
  const learned = new Set(known);
  const order = [...TWO_LOOK_OLL, ...TWO_LOOK_PLL].filter((id) => !learned.has(id));
  order.forEach((id) => learned.add(id));
  const skills: Skills = { inside: new Set(), follow: new Set(), chunks: new Set() };
  learned.forEach((id) => learn(id, skills));
  const worth = new Map(CASES.map((c) => [c.id, (c.chance / c.outOf) * secondsSaved(c, pace)]));
  for (let left = CASES.filter((c) => !learned.has(c.id)); left.length; left = left.filter((c) => !learned.has(c.id))) {
    // Nothing is explained by a case that hasn't been learned yet.
    const explained = left.filter((c) => mentions(c).every((other) => learned.has(other)));
    const common = explained.filter(isCommon);
    const { id } = (common.length ? common : explained)
      .map((c) => ({ id: c.id, score: worth.get(c.id)! / effort(c, skills) }))
      .reduce((best, c) => (c.score > best.score ? c : best));
    order.push(id);
    learned.add(id);
    learn(id, skills);
  }
  return order.map((id) => pickOf(id, pace));
}

/**
 * The one case to learn now. `learning` holds cases that aren't solid yet. Two kinds wait: the mirror image of one
 * of those, because learning both at once mixes them up, and anything explained by a case the solver hasn't met.
 */
export function nextToLearn(known: Iterable<CaseId>, learning: ReadonlySet<CaseId> = new Set(), pace: Pace = USUAL): Pick | null {
  const done = [...known];
  const met = new Set([...done, ...learning]);
  const ready = learningOrder(done, pace).filter(({ id }) => !met.has(id) && mentions(caseOf(id)).every((other) => met.has(other)));
  return ready.find(({ id }) => !twins(caseOf(id)).some((twin) => learning.has(twin))) ?? ready[0] ?? null;
}
