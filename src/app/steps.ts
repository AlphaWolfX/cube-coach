import { type Review, stretchesOf } from '../review';
import type { SolveSteps, StepKind, StepTime } from '../ui';

export const STEP_ORDER: readonly StepKind[] = ['cross', 'pair', 'pair', 'pair', 'pair', 'oll', 'pll'];
/** Until there are real solves to go by: a 50-second solve. */
export const FIRST_PACE: readonly number[] = [7_000, 7_500, 7_000, 6_500, 6_000, 7_500, 8_500];

/** All seven steps for the ring and the bar, from as many as have been begun. */
export const timesOf = (begun: readonly Pick<StepTime, 'time' | 'thinking'>[], usual: readonly number[]): StepTime[] =>
  STEP_ORDER.map((kind, i) => ({ kind, usual: usual[i], time: begun[i]?.time ?? null, ...(begun[i]?.thinking && { thinking: begun[i].thinking }) }));

/** Before a solve: how long each step usually takes. */
export const stepsBefore = (usual: readonly number[]): SolveSteps => ({ status: 'ready', steps: timesOf([], usual), elapsed: () => 0 });

/** The steps of a reviewed solve. Each has the time of every go at it. */
export const stepsOf = ({ steps, finished, time }: Review, usual: readonly number[]): SolveSteps => ({
  status: finished ? 'done' : 'stopped',
  steps: timesOf(steps.map((step) => ({
    time: step.done ? stretchesOf(step).reduce((sum, { start, end }) => sum + end - start, 0) : null, thinking: step.thinking,
  })), usual),
  elapsed: () => time,
});

/** A stretch of a solve that went into one step, from when to when, and where it starts along the bar, which has every go at a pair in one place. */
export interface Part { step: number; start: number; end: number; place: number }

/** All of them, in the order of the bar. */
export function partsOf({ steps }: Pick<Review, 'steps'>): Part[] {
  let place = 0;
  return steps.flatMap((one, step) => stretchesOf(one).filter(({ start, end }) => end > start).map(({ start, end }) => {
    const part = { step, start, end, place };
    place += end - start;
    return part;
  }));
}

/** From milliseconds along the bar to the moment in the solve, and back. */
export function momentAt(parts: readonly Part[], place: number): number {
  const part = parts.findLast((one) => one.place <= place) ?? parts[0];
  return Math.min(part.end, part.start + place - part.place);
}
export function placeAt(parts: readonly Part[], moment: number): number {
  const part = parts.find(({ start, end }) => moment >= start && moment < end) ?? (moment < 0 ? parts[0] : parts.reduce((a, b) => (b.end > a.end ? b : a)));
  return part.place + Math.min(part.end, Math.max(part.start, moment)) - part.start;
}
