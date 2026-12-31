import { SOLVING_HOLD } from '../cube/hold';
import type { Turn } from '../cube/state';
import { ELSEWHERE, type Slot as PairSlot, SLOTS, caseOf, waysToSolve } from '../f2l';
import { type StepReview, caseOf as lastLayerCase, lookCase, nameWay, recognise, reviewLastLayer, twoLook } from '../lastlayer';
import { type Slot, slotFaces } from './facts';
import type { StepSpan } from './split';

/** What `src/f2l` calls a slot. */
export const pairSlot = (slot: Slot): PairSlot => SLOTS.find((id) => slotFaces(slot).every((face) => id.includes(face)))!;

/** One case the solver met, for keeping track of which ones they know. */
export interface MetCase {
  /** Place in the seven steps. Mistakes don't count: a case that went wrong is in the step it belongs to. */
  step: number;
  /** Which case: for a pair as in `src/f2l`, for OLL and PLL as in `src/lastlayer`. */
  id: string;
  /** Done without a mistake, in about as few turns as it takes. */
  ok: boolean;
  /** Its own algorithm was begun and went wrong, so it isn't one they do in some other way. */
  slip?: boolean;
  thinking: number;
  turning: number;
  turns: number;
  /** For OLL and PLL done in one look: the algorithm, as `src/lastlayer` lists it, or as those turns are best held. */
  alg?: string;
  /**
   * A last-layer case that was there and was done some other way than by an algorithm of its own: in more looks, or in
   * far more turns. No mistake, but whoever does that doesn't know the case.
   */
  other?: boolean;
  /** For the case such a step began with: how many looks it took beyond the two-look way, edges or corners first and then the rest. */
  extra?: number;
}

/** This many turns more than it takes is still a good way to solve a pair. */
const DETOUR = 2;
/** The last layer done in one look with an algorithm that isn't taught is as good if it's at most this many times as long. */
const OWN_WAY = 1.5;

interface Parts { turns: readonly Turn[]; times: readonly number[]; states: readonly string[]; spans: readonly StepSpan[] }

const [OLL_STEP, PLL_STEP] = [5, 6];

/** The cases in a finished solve. `totals` are the times of its steps and mistakes. */
export function casesMet({ turns, times, states, spans }: Parts, totals: readonly Omit<MetCase, 'step' | 'id' | 'ok'>[]): MetCase[] {
  const pairs = spans.filter(({ kind }) => kind !== 'mistake').flatMap((span, step): MetCase[] => {
    if (span.kind !== 'pair' || span.free || span.pairs > 1) return [];
    const start = states[span.from];
    const slot = pairSlot(span.slot!);
    const id = caseOf(start, slot);
    if (!id || id === ELSEWHERE) return [];
    const [best] = waysToSolve(start, slot, SOLVING_HOLD, 1);
    const total = totals[spans.indexOf(span)];
    return [{ step, id, ...total, ok: total.turns <= best.count + DETOUR }];
  });

  const lastLayer = (kind: 'oll' | 'pll'): MetCase[] => {
    const step = kind === 'oll' ? OLL_STEP : PLL_STEP;
    const failed = spans.flatMap(({ mistake, from }, i): MetCase[] => {
      if (mistake?.during !== kind) return [];
      const reading = recognise(states[from]);
      const id = mistake.alg ? lookCase(mistake.alg.id) : 'case' in reading ? reading.case.id : null;
      return id ? [{ step, id, ok: false, ...totals[i], ...(mistake.alg && { slip: true }) }] : [];
    });
    const at = spans.findIndex((span) => span.kind === kind);
    const { from } = spans[at];
    const after = turns.slice(from, kind === 'oll' ? spans[at].to : undefined);
    const review = reviewLastLayer({ start: states[from], turns: after, times: times.slice(from, from + after.length), since: from ? times[from - 1] : 0 })?.[kind];
    return review ? [...failed, ...met(step, review, after, totals[at], (turn) => states[from + turn])] : failed;
  };
  return [...pairs, ...lastLayer('oll'), ...lastLayer('pll')];
}

/** `stateAt`: the cube before each of the step's turns. */
function met(step: number, review: StepReview, after: readonly Turn[], total: Omit<MetCase, 'step' | 'id' | 'ok'>, stateAt: (turn: number) => string): MetCase[] {
  const known = review.looks.flatMap(({ id, alg, looking, turning, turns: count }): MetCase[] =>
    // An OLL algorithm on the way through a PLL isn't a case they met.
    (id && lastLayerCase(lookCase(id)).step === lastLayerCase(review.case).step ? [{ step, id: lookCase(id), ok: true, thinking: Math.max(0, looking!), turning: turning!, turns: count, alg: alg!.text }] : []));
  if (known.length === 1 && known[0].id === review.case) return known;
  // In more looks than one, its own case is one the solver didn't know this time.
  const [look, second] = review.looks;
  const ok = !second && review.turns <= OWN_WAY * review.best.turns;
  // Timed like any other look, so that ways to do the same case can be compared.
  if (ok) return [...known, { step, id: review.case, ok, thinking: Math.max(0, look.looking!), turning: look.turning!, turns: look.turns, alg: nameWay(after.slice(look.from, look.to)) }];
  // A case that two looks do with one algorithm, met on the way and done with another one, is one they didn't know either.
  const between = review.looks.flatMap((one, i): MetCase[] => {
    const state = stateAt(one.from);
    const reading = recognise(state);
    if (!i || !('case' in reading) || reading.case.step !== lastLayerCase(review.case).step || twoLook(state).length !== 1) return [];
    if (one.id && lookCase(one.id) === reading.case.id) return [];
    const rest = review.looks.slice(i);
    return [{
      step, id: reading.case.id, ok: false, other: true, thinking: Math.max(0, one.looking!),
      turning: rest.reduce((sum, { looking, turning }) => sum + Math.max(0, looking!) + turning!, 0) - Math.max(0, one.looking!), turns: rest.reduce((sum, { turns }) => sum + turns, 0),
    }];
  }).filter(({ id }, i, all) => all.findIndex((one) => one.id === id) === i);
  return [...known, ...between, { step, id: review.case, ok, ...total, other: true, extra: Math.max(0, review.looks.length - twoLook(stateAt(0)).length) }];
}
