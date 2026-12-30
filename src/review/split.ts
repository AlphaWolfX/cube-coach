import type { Turn } from '../cube/state';
import { type Facts, SLOTS, type Slot } from './facts';

export type StepKind = 'cross' | 'pair' | 'oll' | 'pll';

/** Quarter turns `from` up to, but not including, `to`. */
export interface Span { from: number; to: number }

/** One step of a solve. Steps touch: each starts where the one before it ends. */
export interface StepSpan extends Span {
  kind: StepKind;
  /** False only for the last step of a solve that stopped partway. */
  done: boolean;
  /** Which pair; null for other steps, and for a pair that wasn't finished. */
  slot: Slot | null;
  /** A pair solved by the same turn as the step before it, so it took no turns of its own. */
  free: boolean;
  /** This pair had been solved before, but was taken out again. */
  redone: boolean;
  /** OLL and PLL only: one span, or two if half of it was right partway. Empty if it was skipped. */
  looks: Span[];
  /** PLL only: the yellow turns at the very end that line up the last layer. */
  lineUp: Span | null;
}

const step = (kind: StepKind, from: number, to: number, more: Partial<StepSpan> = {}): StepSpan =>
  ({ kind, from, to, done: true, slot: null, free: false, redone: false, looks: [], lineUp: null, ...more });

/**
 * Splits a solve into the cross, four pairs, OLL and PLL: always these seven, in the order
 * they were done, or as far as the solve got. `facts` has one more entry than `turns`:
 * how the cube was before each turn, and at the end.
 */
export function split(facts: readonly Facts[], turns: readonly Turn[]): StepSpan[] {
  const end = turns.length;
  const cross = facts.findIndex((now) => now.cross);
  if (cross < 0) return [step('cross', 0, end, { done: false })];
  const steps = [step('cross', 0, cross)];

  const twoLayers = facts.findIndex((now) => now.twoLayers);
  steps.push(...splitPairs(facts, cross, twoLayers < 0 ? end : twoLayers));
  if (twoLayers < 0) return [...steps, step('pair', steps[steps.length - 1].to, end, { done: false })];

  const yellow = facts.findIndex((now) => now.yellowDone);
  steps.push(step('oll', twoLayers, yellow < 0 ? end : yellow, {
    done: yellow >= 0,
    looks: looks(facts, twoLayers, yellow < 0 ? end : yellow, (now) => now.twoLayers && now.yellowEdges === 4),
  }));
  if (yellow < 0) return steps;

  const done = facts[end].yellowTurnsLeft === 0;
  let lineUp = end;
  if (done) while (lineUp > yellow && turns[lineUp - 1].face === 'D') lineUp--;
  steps.push(step('pll', yellow, end, {
    done, looks: looks(facts, yellow, lineUp, (now) => now.cornersDone), lineUp: lineUp < end ? { from: lineUp, to: end } : null,
  }));
  return steps;
}

/** Two looks if something that wasn't right at the start was made right partway. */
function looks(facts: readonly Facts[], from: number, to: number, halfway: (now: Facts) => boolean): Span[] {
  if (from === to) return [];
  const middle = halfway(facts[from]) ? -1 : facts.findIndex((now, i) => i > from && i < to && halfway(now));
  return middle < 0 ? [{ from, to }] : [{ from, to: middle }, { from: middle, to }];
}

/**
 * Putting a pair in takes the cross apart for a moment, so pairs are judged only while the
 * cross is whole, and only when at least as many are home as ever before. A pair counts as
 * done from the first of those moments after which it's there in all the later ones.
 */
function splitPairs(facts: readonly Facts[], cross: number, end: number): StepSpan[] {
  const moments: number[] = [];
  let most = 0;
  for (let i = cross; i <= end; i++) {
    const count = facts[i].pairs.filter(Boolean).length;
    if (!facts[i].cross || count < most) continue;
    most = count;
    moments.push(i);
  }
  const done = SLOTS.flatMap((slot, s) => {
    let first = moments.length;
    while (first > 0 && facts[moments[first - 1]].pairs[s]) first--;
    if (first === moments.length) return [];
    return [{ slot, at: moments[first], redone: moments.slice(0, first).some((i) => facts[i].pairs[s]) }];
  }).sort((a, b) => a.at - b.at);
  return done.map(({ slot, at, redone }, i) => {
    const from = i ? done[i - 1].at : cross;
    return step('pair', from, at, { slot, redone, free: from === at });
  });
}
