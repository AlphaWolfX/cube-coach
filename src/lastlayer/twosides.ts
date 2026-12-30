import { type Hold, SOLVING_HOLD } from '../cube/hold';
import { SOLVED } from '../cube/state';
import { PLL, type PllId } from './cases';
import { readyState } from './effects';
import { FRONTS, f2lSolved, oriented, sideColours, stickers } from './top';

/*
 * Naming a PLL from the front and the right side alone. First what each side looks like, then, if several
 * cases still fit, one or two pairs of stickers to compare. The same sight always leads to the same question,
 * so it can become a habit.
 */

export type Fit = PllId | 'skip';

export interface Glance {
  /** Where to look. */
  look: string;
  /** What's there, in a few words. */
  see: string;
  /** The same place in the cube's state, to light up. */
  stickers: number[];
  /** The cases that still fit after seeing this. */
  fits: Fit[];
}

/** The six stickers in view, from the front's left end to the right side's far end. Colours count round the cube. */
interface View { id: Fit; weight: number; seen: number[] }

type Kind = 'headlights' | 'bar' | 'left' | 'right' | 'none';
const kindOf = ([a, b, c]: readonly number[]): Kind =>
  (a === b && b === c ? 'bar' : a === c ? 'headlights' : a === b ? 'left' : b === c ? 'right' : 'none');
const kinds = (seen: readonly number[]) => [kindOf(seen.slice(0, 3)), kindOf(seen.slice(3))] as const;

const SEEN: readonly Record<Kind, string>[] = [{
  headlights: 'Headlights in front.',
  bar: 'Bar in front.',
  left: 'Block in front, on the left.',
  right: 'Block in front, on the right.',
  none: 'Nothing matches in front.',
}, {
  headlights: 'Headlights on the right.',
  bar: 'Bar on the right.',
  left: 'Block on the right, near you.',
  right: 'Block on the right, far end.',
  none: 'Nothing matches on the right.',
}];

const inView = (state: string, hold: Hold) => sideColours(state, hold).slice(0, 2).flat();

let views: View[] | undefined;
const allViews = (): View[] => (views ??= [
  { id: 'skip', weight: 1, seen: inView(SOLVED, SOLVING_HOLD) },
  ...PLL.flatMap((c) => FRONTS.map((hold): View =>
    ({ id: c.id as PllId, weight: c.chance / 4, seen: inView(readyState(c), hold) }))),
]);

const ids = (list: readonly View[]): Fit[] => [...new Set(list.map((view) => view.id))];

/** How two stickers' colours relate. Which neighbour it is doesn't count, because that's hard to see. */
type Relation = 'same' | 'opposite' | 'neighbours';
type Question = readonly [number, number];
const relation = (seen: readonly number[], [a, b]: Question): Relation =>
  (['same', 'neighbours', 'opposite', 'neighbours'] as const)[(seen[b] - seen[a] + 4) % 4];

// Easiest first. 2 and 3 are the same corner, so comparing them says nothing.
const QUESTIONS: readonly Question[] = [
  [1, 5], [0, 4], [1, 4], [0, 5], [0, 1], [4, 5], [1, 3], [2, 4], [2, 5], [0, 3], [3, 4], [1, 2],
];
/** The corner between the two sides shows two colours, so it's easy to mix up unless it's part of a block or headlights. */
const isConfusing = (place: number, seen: readonly number[]) =>
  (place === 2 && !['headlights', 'right', 'bar'].includes(kinds(seen)[0]))
  || (place === 3 && !['headlights', 'left', 'bar'].includes(kinds(seen)[1]));

interface Plan { question: Question | null; /** Expected questions, times the weight of the views. */ cost: number }
const plans = new Map<string, Plan>();

/** The question that settles these views soonest on average. */
function plan(left: readonly View[]): Plan {
  if (ids(left).length < 2) return { question: null, cost: 0 };
  const key = left.map((view) => view.seen.join('')).join();
  let best = plans.get(key);
  if (best) return best;
  best = { question: null, cost: Infinity };
  const weight = left.reduce((sum, view) => sum + view.weight, 0);
  for (const question of QUESTIONS) {
    const answers = (['same', 'opposite', 'neighbours'] as const)
      .map((answer) => left.filter((view) => relation(view.seen, question) === answer));
    if (answers.some((part) => part.length === left.length)) continue;
    const effort = question.some((place) => isConfusing(place, left[0].seen)) ? 1.2 : 1;
    const cost = weight * effort + answers.reduce((sum, part) => sum + plan(part).cost, 0);
    if (cost < best.cost - 1e-9) best = { question, cost };
  }
  plans.set(key, best);
  return best;
}

/** What to call a sticker, using the block or headlights it belongs to. */
function nameOf(place: number, seen: readonly number[]): string {
  const side = place < 3 ? 'front' : 'right';
  const at = place % 3;
  const kind = kinds(seen)[place < 3 ? 0 : 1];
  if (kind === 'bar') return `${side} bar`;
  if (kind === 'headlights' && at !== 1) return `${side} headlights`;
  if ((kind === 'left' && at < 2) || (kind === 'right' && at > 0)) return `${side} block`;
  if (at === 1) return `${side} edge`;
  return ['front-left corner', '', 'front’s right corner', 'right side’s near corner', '', 'back-right corner'][place];
}

const ANSWERS: Record<Relation, string> = {
  same: 'match', opposite: 'are opposite colours', neighbours: 'are neighbouring colours',
};

/** Which PLLs could give exactly these colours on the front, or on the front and the right side. */
export function couldBe(state: string, hold: Hold, sides: 1 | 2): Fit[] {
  const shifted = (seen: readonly number[]) => seen.slice(0, sides * 3).map((colour) => (colour - seen[0] + 4) % 4).join('');
  const seen = shifted(inView(state, hold));
  return ids(allViews().filter((view) => shifted(view.seen) === seen));
}

/** What to look at, one glance at a time, until a single case is left. Empty unless only PLL is left to do. */
export function twoSides(state: string, hold: Hold = SOLVING_HOLD): Glance[] {
  if (!f2lSolved(state) || !oriented(state)) return [];
  const seen = inView(state, hold);
  const places = stickers(hold).sides.slice(0, 2).flat();
  const [front, right] = kinds(seen);
  let left = allViews().filter((view) => kinds(view.seen)[0] === front);
  const glances: Glance[] = [{ look: 'The front.', see: SEEN[0][front], stickers: places.slice(0, 3), fits: ids(left) }];
  left = left.filter((view) => kinds(view.seen)[1] === right);
  glances.push({ look: 'The right side.', see: SEEN[1][right], stickers: places.slice(3), fits: ids(left) });
  for (let next = plan(left).question; next; next = plan(left).question) {
    const question = next;
    const answer = relation(seen, question);
    left = left.filter((view) => relation(view.seen, question) === answer);
    const pair = question.map((place) => nameOf(place, seen)).join(' and ');
    const look = pair[0].toUpperCase() + pair.slice(1);
    glances.push({
      look: `${look}.`,
      see: `${look} ${ANSWERS[answer]}.`,
      stickers: question.map((place) => places[place]),
      fits: ids(left),
    });
  }
  return glances;
}
