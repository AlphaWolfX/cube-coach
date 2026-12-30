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
  /** A pair that took no turns of its own: it was already home, or another step's turns finished it. */
  free: boolean;
  /** This pair had been finished before, but came out again. */
  redone: boolean;
  /**
   * Pairs only: each time it was put in, in order. More than one means it came out in between.
   * If another pair was finished before it went back, its earlier goes lie before `from`, and
   * their turns are in no other step.
   */
  goes: Span[];
  /** How many pairs its turns finished. For the cross, those built along with it. */
  pairs: number;
  /** OLL and PLL only: one span, or two if half of it was right partway. Empty if it was skipped. */
  looks: Span[];
  /** PLL only: the yellow turns at the very end that line up the last layer. */
  lineUp: Span | null;
}

/** A step, and any earlier goes at it that lie before it. For all steps together, that's every turn once. */
export const stretchesOf = <T extends Span>(step: T & { goes: readonly T[] }): T[] => [...step.goes.filter(({ from }) => from < step.from), step];

const step = (kind: StepKind, from: number, to: number, more: Partial<StepSpan> = {}): StepSpan =>
  ({ kind, from, to, done: true, slot: null, free: false, redone: false, goes: [], pairs: 0, looks: [], lineUp: null, ...more });

/**
 * Splits a solve into the cross, four pairs, OLL and PLL: always these seven, in the order
 * they were done, or as far as the solve got. `facts` has one more entry than `turns`:
 * how the cube was before each turn, and at the end.
 */
export function split(facts: readonly Facts[], turns: readonly Turn[]): StepSpan[] {
  const end = turns.length;
  const cross = facts.findIndex((now) => now.cross);
  if (cross < 0) return [step('cross', 0, end, { done: false })];
  const twoLayers = facts.findIndex((now) => now.twoLayers);
  const pairs = splitPairs(facts, cross, twoLayers < 0 ? end : twoLayers, twoLayers >= 0);
  const along = pairs.filter(({ free, slot, to }) => free && to === cross && !facts[0].pairs[SLOTS.indexOf(slot!)]).length;
  const steps = [step('cross', 0, cross, { pairs: along }), ...pairs];
  if (twoLayers < 0) return steps;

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
 * Putting a pair in takes the cross apart for a moment, so pairs are looked at only while the
 * cross is whole. Every time one is home that wasn't before, its go ends, and the next begins.
 */
function splitPairs(facts: readonly Facts[], cross: number, end: number, finished: boolean): StepSpan[] {
  const goes = SLOTS.map((): Span[] => []);
  let home: readonly boolean[] = [false, false, false, false];
  let last = cross;
  for (let i = cross; i <= end; i++) {
    if (!facts[i].cross) continue;
    const { pairs } = facts[i];
    const arrived = SLOTS.map((_, s) => s).filter((s) => pairs[s] && !home[s]);
    const first = arrived.filter((s) => !goes[s].length);
    // A pair that's back on the very turn that finishes a new one was only moved aside for it.
    (first.length ? first : arrived).forEach((s, n) => goes[s].push({ from: n ? i : last, to: i }));
    if (arrived.length) last = i;
    home = pairs;
  }

  const ends = goes.map((own, s) => (home[s] ? own[own.length - 1].to : -1));
  /** Goes that follow straight on from each other are one step, unless another pair was finished there. */
  const pair = (own: Span[], more: Partial<StepSpan>): StepSpan => {
    let first = own.length - 1;
    while (first > 0 && own[first - 1].to === own[first].from && !ends.includes(own[first].from)) first--;
    return step('pair', own[first].from, own[own.length - 1].to, { goes: own, redone: own.length > 1, ...more });
  };
  const steps = SLOTS.flatMap((slot, s) => (home[s] ? [pair(goes[s], { slot })] : []))
    .sort((a, b) => a.to - b.to || a.from - b.from)
    .map((one, _, all) => {
      const free = one.from === one.to;
      return { ...one, free, pairs: free ? 0 : all.filter(({ from, to }) => to === one.to && (from === to || from === one.from)).length };
    });
  if (finished) return steps;
  // Any pair that's out now is part of what's still to be done.
  const out = goes.filter((_, s) => !home[s]).flat().sort((a, b) => a.from - b.from || a.to - b.to);
  return [...steps, pair([...out, { from: last, to: end }], { done: false })];
}
