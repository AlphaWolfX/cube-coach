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
