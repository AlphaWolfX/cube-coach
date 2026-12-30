import type { Facts } from './facts';
import { type Move, turnsYellowOnly } from './moves';
import type { Span, StepSpan } from './split';

/** An algorithm that didn't get the last layer any further. */
export interface Miss extends Span {
  /** It took the first two layers, or the yellow side, apart. */
  broke: boolean;
  /** What it cost: from its first turn to the first turn of the next algorithm. Milliseconds after the first turn of the solve. */
  start: number;
  end: number;
}

/**
 * Looks for algorithms that were done but didn't help: held the wrong way, the wrong case, or
 * gone wrong partway. An algorithm has ended when two layers are whole and the solver stops to
 * look, perhaps after turning the yellow side.
 */
export function findMisses(step: StepSpan, facts: readonly Facts[], moves: readonly Move[], limit: number): Miss[] {
  if (!step.done || !step.looks.length) return [];
  const to = step.lineUp?.from ?? step.to;
  const inside = moves.filter((move) => move.from >= step.from && move.to <= to);

  /** How far the step has got: more is better. */
  const progress = (at: number): number => {
    const now = facts[at];
    return step.kind === 'oll' ? now.yellowEdges : now.cornersDone ? 2 : now.yellowDone ? 1 : 0;
  };
  // Some algorithms, such as Y, pass through whole layers with the yellow side undone. That's only
  // a mistake if doing yellow again brought the solver back to where they were.
  const broke = (last: number, at: number) => {
    const again = facts.findIndex((now, i) => i > at && now.yellowDone);
    return again < to && facts[again].yellowTurnsLeft === null && progress(again) <= progress(last);
  };
  const nextAlgorithm = (at: number) => inside.find((move) => move.from >= at && !turnsYellowOnly(move))!.start;

  const misses: Miss[] = [];
  let last = step.from;
  let started = false;
  inside.forEach((move, i) => {
    started ||= !turnsYellowOnly(move);
    if (!started || !facts[move.to].twoLayers || !stopsAfter(inside, i, limit)) return;
    const now = progress(move.to);
    if (step.kind === 'pll' && now === 0 && !broke(last, move.to)) return;
    if (now <= progress(last)) {
      if (finishedAsOne(step, facts, inside, last)) return;
      misses.push({ from: last, to: move.to, broke: now < progress(last), start: nextAlgorithm(last), end: nextAlgorithm(move.to) });
    }
    last = move.to;
    started = false;
  });
  return misses;
}

/** The longest usual OLL. 41 and 42 pass through whole layers in the middle, with nothing to show for it yet. */
const LONGEST_OLL = 14;

/**
 * Whether a stop was only a stop: what came after it did all of OLL at once, and everything
 * since `from` is no longer than one algorithm. A wrong one and then the right one nearly always are.
 */
const finishedAsOne = (step: StepSpan, facts: readonly Facts[], moves: readonly Move[], from: number): boolean =>
  step.kind === 'oll' && step.looks.length === 1 && facts[from].yellowEdges < 4
  && moves.filter((move) => move.from >= from).length <= LONGEST_OLL;

/** Whether the solver stopped after a move, or after only turning the yellow side since. More has to come. */
function stopsAfter(moves: readonly Move[], index: number, limit: number): boolean {
  let stopped = false;
  for (let i = index + 1; i < moves.length; i++) {
    stopped ||= moves[i].start - moves[i - 1].end > limit;
    if (!turnsYellowOnly(moves[i])) return stopped;
  }
  return false;
}
