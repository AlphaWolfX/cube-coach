import type { Turn } from '../cube/state';
import { type Facts, SLOTS, type Slot } from './facts';
import { type Mistake, Slips, type Turned } from './mistakes';

/** `mistake` is time lost to doing steps again. It stands where it happened, among the steps. */
export type StepKind = 'cross' | 'pair' | 'oll' | 'pll' | 'mistake';

/** Quarter turns `from` up to, but not including, `to`. */
export interface Span { from: number; to: number }

/** One step of a solve, or a mistake. They touch: each starts where the one before it ends. */
export interface StepSpan extends Span {
  kind: StepKind;
  /** False only for the last one of a solve that stopped partway. */
  done: boolean;
  /** Which pair; null for other steps, and for a pair that wasn't finished. */
  slot: Slot | null;
  /** A pair that took no turns of its own: it was already home, or another step's turns finished it. */
  free: boolean;
  /** How many pairs its turns finished. For the cross, those built along with it. */
  pairs: number;
  /** OLL and PLL only: one span, or two if half of it was right partway. Empty if it was skipped. */
  looks: Span[];
  /** PLL only: the yellow turns at the very end that line up the last layer. */
  lineUp: Span | null;
  /** Mistakes only. */
  mistake: Mistake | null;
}

const step = (kind: StepKind, from: number, to: number, more: Partial<StepSpan> = {}): StepSpan =>
  ({ kind, from, to, done: true, slot: null, free: false, pairs: 0, looks: [], lineUp: null, mistake: null, ...more });

/**
 * Splits a solve into the cross, four pairs, OLL and PLL: always these seven, in the order they were done, or as
 * far as the solve got. If something went wrong and steps had to be done again, that's a mistake of its own: from
 * where the step it happened in began until everything was as it had been then. So a step is only ever the go that
 * did it, looking included, and without the mistake the solve would have been that much shorter.
 */
export function split(solve: Turned, theirs: readonly string[] = []): StepSpan[] {
  const { facts, turns } = solve;
  const end = turns.length;
  const cross = facts.findIndex((now) => now.cross);
  if (cross < 0) return [step('cross', 0, end, { done: false })];
  const twoLayers = facts.findIndex((now) => now.twoLayers);
  const slips = new Slips(solve, theirs);
  const pairs = splitPairs(solve, slips, cross, twoLayers < 0 ? end : twoLayers, twoLayers >= 0);
  const along = pairs.filter(({ free, slot, to }) => free && to === cross && !facts[0].pairs[SLOTS.indexOf(slot!)]).length;
  const steps = [step('cross', 0, cross, { pairs: along }), ...pairs];
  if (twoLayers < 0) return steps;

  /** Where the step really begins. Null if it never did again. */
  const afterMistakes = (kind: 'oll' | 'pll', begins: number, endOf: (from: number) => number): number | null => {
    for (let from = begins; ;) {
      const found = slips.inLastLayer(kind, from, endOf(from));
      if (!found) return from;
      steps.push(step('mistake', from, found.to, { done: found.done, mistake: found.mistake }));
      if (!found.done) return null;
      from = found.to;
    }
  };
  const yellowFrom = (from: number) => facts.findIndex((now, i) => i >= from && now.yellowDone);

  const oll = afterMistakes('oll', twoLayers, (from) => (yellowFrom(from) < 0 ? end : yellowFrom(from)));
  if (oll === null) return steps;
  const yellow = yellowFrom(oll);
  steps.push(step('oll', oll, yellow < 0 ? end : yellow, {
    done: yellow >= 0,
    looks: looks(facts, oll, yellow < 0 ? end : yellow, (now) => now.twoLayers && now.yellowEdges === 4),
  }));
  if (yellow < 0) return steps;

  const pll = afterMistakes('pll', yellow, () => end);
  if (pll === null) return steps;
  const done = facts[end].yellowTurnsLeft === 0;
  let lineUp = end;
  if (done) while (lineUp > pll && turns[lineUp - 1].face === 'D') lineUp--;
  steps.push(step('pll', pll, end, {
    done, looks: looks(facts, pll, lineUp, (now) => now.cornersDone), lineUp: lineUp < end ? { from: lineUp, to: end } : null,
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
 * Putting a pair in takes the cross apart for a moment, so pairs are looked at only while the cross is whole. The
 * first time one is home, that's its step. If it has to be put back later, or the cross does, that's a mistake.
 */
function splitPairs({ facts }: Turned, slips: Slips, cross: number, end: number, finished: boolean): StepSpan[] {
  let steps: StepSpan[] = [];
  /** The step each pair was done in, and when it was last seen home. */
  const own = SLOTS.map((): StepSpan | null => null);
  const seen = SLOTS.map(() => cross);
  let last = cross;
  let whole = cross;
  const isHome = (s: number) => facts[whole].pairs[s];
  /** A pair that was home by luck wasn't done yet, so losing it costs nothing it wouldn't have taken. */
  const isOut = (s: number) => own[s] !== null && !own[s]!.free && !isHome(s);
  const add = (one: StepSpan) => { steps.push(one); return one; };
  /** Until everything's whole again, it's one mistake. */
  const wrong = (to: number, slip: number, redone: { cross: boolean; pairs: Slot[] }, done = true) => {
    const before = steps[steps.length - 1];
    if (before?.mistake && open) {
      const { mistake } = before;
      const pairs = SLOTS.filter((slot) => mistake.redone.pairs.includes(slot) || redone.pairs.includes(slot));
      Object.assign(before, { to, done, mistake: { ...mistake, redone: { cross: mistake.redone.cross || redone.cross, pairs, oll: false } } });
    } else add(step('mistake', last, to, { done, mistake: { during: 'pair', slip, alg: null, redone: { ...redone, oll: false } } }));
    last = to;
    open = SLOTS.some((_, s) => isOut(s));
  };
  let open = false;
  /** What was moved aside for a pair and is back without a stop was part of putting it in. */
  const stretch = (to: number) => {
    steps = steps.map((one) => (one.to !== last ? one : { ...one, to, from: one.free ? to : one.from }));
    own.forEach((one, s) => { if (one) own[s] = steps.find(({ slot }) => slot === SLOTS[s])!; });
    [last, open] = [to, SLOTS.some((_, s) => isOut(s))];
  };

  let home: readonly boolean[] = [false, false, false, false];
  for (let i = cross; i <= end; i++) {
    if (!facts[i].cross) continue;
    const crossFrom = whole;
    const crossAgain = i - whole > 1 && slips.lostCross(whole, i);
    whole = i;
    const { pairs } = facts[i];
    const arrived = SLOTS.map((_, s) => s).filter((s) => pairs[s] && !home[s]);
    const isNew = arrived.some((s) => !own[s]);
    // One that was out for a moment, without a stop or by taking the turns back, was only moved aside.
    const back = arrived.filter((s) => own[s] && slips.stoppedIn(seen[s], i) && !slips.wasTakenBack(seen[s], i));
    if (isNew) {
      // A pair that's back on the very turn that finishes a new one was only moved aside for it too.
      arrived.filter((s) => !own[s]).forEach((s, n) => {
        own[s] = add(step('pair', n ? i : last, i, { slot: SLOTS[s], free: n > 0 || i === last }));
      });
      [last, open] = [i, SLOTS.some((_, s) => isOut(s))];
    } else if (crossAgain || back.some((s) => !own[s]!.free)) {
      wrong(i, back.length ? Math.min(...back.map((s) => seen[s])) : crossFrom, { cross: crossAgain, pairs: back.map((s) => SLOTS[s]) });
    } else if (back.length) {
      steps = steps.filter((one) => !back.some((s) => one === own[s]));
      back.forEach((s, n) => { own[s] = add(step('pair', n ? i : last, i, { slot: SLOTS[s], free: n > 0 })); });
      [last, open] = [i, false];
    } else if (arrived.some((s) => seen[s] < last)) stretch(i);
    home = pairs;
    SLOTS.forEach((_, s) => { if (pairs[s]) seen[s] = i; });
  }

  if (!finished) {
    steps = steps.filter((one) => !own.some((mine, s) => one === mine && one.free && !isHome(s)));
    const out = SLOTS.map((_, s) => s).filter(isOut);
    const isAll = own.every((one, s) => one && (isHome(s) || !one.free));
    const crossGone = !facts[end].cross && slips.lostCross(whole, end);
    if (open || crossGone || (isAll && out.length)) {
      wrong(end, out.length ? Math.min(...out.map((s) => seen[s])) : whole, { cross: crossGone, pairs: out.map((s) => SLOTS[s]) }, false);
    } else add(step('pair', last, end, { done: false }));
  }
  return steps.map((one) => (one.kind !== 'pair' || !one.done ? one
    : { ...one, pairs: one.free ? 0 : steps.filter(({ kind, done, to }) => kind === 'pair' && done && to === one.to).length }));
}
