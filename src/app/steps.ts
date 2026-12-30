import type { Review } from '../review';
import type { SolveSteps, StepKind, StepTime } from '../ui';

export const STEP_ORDER: readonly StepKind[] = ['cross', 'pair', 'pair', 'pair', 'pair', 'oll', 'pll'];
/** Until there are real solves to go by: a 50-second solve. */
export const FIRST_PACE: readonly number[] = [7_000, 7_500, 7_000, 6_500, 6_000, 7_500, 8_500];

/** Everything for the ring and the bar, from as much as has been begun: the seven steps, with any mistakes where they happened. */
export function timesOf(begun: readonly Pick<StepTime, 'kind' | 'time' | 'thinking'>[], usual: readonly number[]): StepTime[] {
  let place = 0;
  const steps = begun.map(({ kind, time, thinking }): StepTime => ({ kind, usual: kind === 'mistake' ? 0 : usual[place++], time, ...(thinking && { thinking }) }));
  return [...steps, ...STEP_ORDER.slice(place).map((kind, i) => ({ kind, usual: usual[place + i], time: null }))];
}

/** Before a solve: how long each step usually takes. */
export const stepsBefore = (usual: readonly number[]): SolveSteps => ({ status: 'ready', steps: timesOf([], usual), elapsed: () => 0 });

/** The steps of a reviewed solve. */
export const stepsOf = ({ steps, finished, time }: Review, usual: readonly number[]): SolveSteps => ({
  status: finished ? 'done' : 'stopped',
  steps: timesOf(steps.map(({ kind, done, start, end, thinking }) => ({ kind, time: done ? end - start : null, thinking })), usual),
  elapsed: () => time,
});
