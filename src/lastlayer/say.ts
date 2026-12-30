import { recipe } from './algs';
import { type CaseId, TWO_LOOK_OLL, TWO_LOOK_PLL, caseOf } from './cases';
import type { Reading, Way } from './recognise';
import type { LastLayerReview, StepReview } from './review';

/** What to say about one algorithm, one short line each, in this order. */
export interface Hint {
  /** The top turn that comes first, or null if the top is right already. `see` is only true once it's done. */
  turn: 'U' | 'U2' | "U'" | null;
  see: string;
  do: string;
}

export const hintFor = (see: string, { alg, before }: Pick<Way, 'alg' | 'before'>): Hint =>
  ({ turn: ([null, 'U', 'U2', "U'"] as const)[before], see, do: `${recipe(alg)}.` });

/** How to do the case on the cube, as it's held. Null when there's nothing to do but turn the top. */
export const hint = (reading: Reading): Hint | null => ('case' in reading ? hintFor(reading.case.look, reading.ways[0]) : null);

/** For the middle of a sentence. Shapes such as T and L keep their capitals. */
const lower = (text: string) => (/^(?:A |[A-Z][a-z])/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

export interface ReviewContext {
  /** Cases the solver can do in one look. */
  known?: ReadonlySet<CaseId>;
  /** The case they're learning, or should learn next. */
  next?: CaseId | null;
  /** Looking longer than this at a known case is worth a word, in milliseconds. */
  slow?: number;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const TWO_LOOK: ReadonlySet<CaseId> = new Set([...TWO_LOOK_OLL, ...TWO_LOOK_PLL]);

/** The one thing worth saying about a last layer, or null. */
export function reviewLine({ oll, pll }: LastLayerReview, { known = TWO_LOOK, next = null, slow = 2000 }: ReviewContext = {}): string | null {
  const steps = [oll, pll].filter((step): step is StepReview => step !== null);
  const name = (step: StepReview) => caseOf(step.case).name;
  const see = (step: StepReview) => lower(caseOf(step.case).look);
  const wasted = (step: StepReview) => step.turns - step.best.turns;
  const mostWasted = (list: StepReview[]) => list.reduce<StepReview | undefined>((worst, step) => (worst && wasted(worst) >= wasted(step) ? worst : step), undefined);
  const count = (step: StepReview) => `${step.best.turns} turns, not ${step.turns}.`;

  const twoLooks = mostWasted(steps.filter((step) => step.looks.length > 1 && known.has(step.case)));
  if (twoLooks) return `${name(twoLooks)}: ${see(twoLooks)} ${wasted(twoLooks) > 0 ? count(twoLooks) : 'One look, not two.'}`;

  const slowest = steps.filter((step) => step.looks.length === 1 && known.has(step.case) && (step.looks[0].looking ?? 0) > slow)
    .sort((a, b) => b.looks[0].looking! - a.looks[0].looking!)[0];
  if (slowest) return `${name(slowest)} took ${seconds(slowest.looks[0].looking!)} to spot: ${see(slowest)}`;

  const learnable = steps.find((step) => step.case === next && step.looks.length > 1);
  if (learnable) return `That was ${name(learnable)}, your next one: ${see(learnable)}`;

  const longWay = mostWasted(steps.filter((step) => step.used === 'unknown' && wasted(step) > 2));
  return longWay ? `${name(longWay)} the long way: ${count(longWay)}` : null;
}
