import { recipe } from './algs';
import { type CaseId, TWO_LOOK_OLL, TWO_LOOK_PLL, caseOf } from './cases';
import type { Reading } from './recognise';
import type { LastLayerReview, StepReview } from './review';

/** For the middle of a sentence. Turns, shapes such as T, and Sune keep their capitals. */
const lower = (text: string) => (/^(?!Sune|Antisune)[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

/** What to see and then what to do, for the case on the cube. Null when there's nothing to do but turn the top. */
export function hint(reading: Reading): { see: string; do: string } | null {
  if (!('case' in reading)) return null;
  const [{ alg, before }] = reading.ways;
  const first = ['', 'U', 'U2', "U'"][before];
  const moves = recipe(alg);
  return { see: reading.case.look, do: `${first ? `${first}, then ${lower(moves)}` : moves}.` };
}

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
  const see = (step: StepReview) => caseOf(step.case).look;
  const wasted = (step: StepReview) => step.turns - step.best.turns;
  const mostWasted = (list: StepReview[]) => list.reduce<StepReview | undefined>((worst, step) => (worst && wasted(worst) >= wasted(step) ? worst : step), undefined);
  const count = (step: StepReview) => `${step.best.turns} turns, not ${step.turns}.`;

  const twoLooks = mostWasted(steps.filter((step) => step.looks.length > 1 && known.has(step.case)));
  if (twoLooks) return `${twoLooks.case}: ${lower(see(twoLooks))} ${wasted(twoLooks) > 0 ? count(twoLooks) : 'One look, not two.'}`;

  const slowest = steps.filter((step) => step.looks.length === 1 && known.has(step.case) && (step.looks[0].looking ?? 0) > slow)
    .sort((a, b) => b.looks[0].looking! - a.looks[0].looking!)[0];
  if (slowest) return `${slowest.case} took ${seconds(slowest.looks[0].looking!)} to spot: ${lower(see(slowest))}`;

  const learnable = steps.find((step) => step.case === next && step.looks.length > 1);
  if (learnable) return `That was ${learnable.case}, your next one: ${lower(see(learnable))}`;

  const longWay = mostWasted(steps.filter((step) => step.used === 'unknown' && wasted(step) > 2));
  return longWay ? `${longWay.case} the long way: ${count(longWay)}` : null;
}
