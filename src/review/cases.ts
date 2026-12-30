import { SOLVING_HOLD } from '../cube/hold';
import type { Turn } from '../cube/state';
import { ELSEWHERE, type Slot as PairSlot, SLOTS, caseOf, waysToSolve } from '../f2l';
import { type StepReview, lookCase, reviewLastLayer } from '../lastlayer';
import { type Slot, slotFaces } from './facts';
import type { StepSpan } from './split';

/** What `src/f2l` calls a slot. */
export const pairSlot = (slot: Slot): PairSlot => SLOTS.find((id) => slotFaces(slot).every((face) => id.includes(face)))!;

/** One case the solver met, for keeping track of which ones they know. */
export interface MetCase {
  /** Place in the seven steps. */
  step: number;
  /** Which case: for a pair as in `src/f2l`, for OLL and PLL as in `src/lastlayer`. */
  id: string;
  /** Done in one go, in about as few turns as it takes. */
  ok: boolean;
  thinking: number;
  turning: number;
  turns: number;
}

/** This many turns more than it takes is still a good way to solve a pair. */
const DETOUR = 2;
/** The last layer done in one look with an algorithm that isn't taught is as good if it's at most this many times as long. */
const OWN_WAY = 1.5;

interface Parts { turns: readonly Turn[]; times: readonly number[]; states: readonly string[]; spans: readonly StepSpan[] }

/** The cases in a finished solve. `totals` are the times of its seven steps. */
export function casesMet({ turns, times, states, spans }: Parts, totals: readonly Omit<MetCase, 'step' | 'id' | 'ok'>[]): MetCase[] {
  const pairs = spans.flatMap((span, step): MetCase[] => {
    if (span.kind !== 'pair' || span.free || span.pairs > 1) return [];
    const start = states[span.goes[0].from];
    const slot = pairSlot(span.slot!);
    const id = caseOf(start, slot);
    if (!id || id === ELSEWHERE) return [];
    const [best] = waysToSolve(start, slot, SOLVING_HOLD, 1);
    return [{ step, id, ...totals[step], ok: span.goes.length === 1 && totals[step].turns <= best.count + DETOUR }];
  });

  const { from } = spans[5];
  const last = reviewLastLayer({ start: states[from], turns: turns.slice(from), times: times.slice(from), since: from ? times[from - 1] : 0 });
  const looks = (step: number, review: StepReview | null | undefined): MetCase[] => {
    if (!review) return [];
    const known = review.looks.flatMap(({ id, looking, turning, turns: count }): MetCase[] =>
      (id ? [{ step, id: lookCase(id), ok: true, thinking: Math.max(0, looking!), turning: turning!, turns: count }] : []));
    if (known.length === 1 && known[0].id === review.case) return known;
    // In more looks than one, its own case is one the solver didn't know this time.
    const ok = review.looks.length === 1 && review.turns <= OWN_WAY * review.best.turns;
    return [...known, { step, id: review.case, ok, ...totals[step] }];
  };
  return [...pairs, ...looks(5, last?.oll), ...looks(6, last?.pll)];
}
