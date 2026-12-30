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

/** All the time in a step in which nothing was turned: before its first turn, and wherever they stopped. */
export const lookingIn = ({ thinking, pauses }: Pick<Review['steps'][number], 'thinking' | 'pauses'>): number => pauses.reduce((sum, { length }) => sum + length, thinking);

/** The steps of a reviewed solve. */
export const stepsOf = ({ steps, finished, time }: Review, usual: readonly number[]): SolveSteps => ({
  status: finished ? 'done' : 'stopped',
  steps: timesOf(steps.map((step) => ({ kind: step.kind, time: step.done ? step.end - step.start : null, thinking: lookingIn(step) })), usual),
  elapsed: () => time,
});

/** The steps of solves that were done once more after their review, as `solve:step`, for `settings.of('redone', …)`. Only what was solved lately is still looked at. */
export const readRedone = (saved: unknown): readonly string[] => (Array.isArray(saved) ? saved.filter((one) => typeof one === 'string').slice(-REDONE_KEPT) : []);
const REDONE_KEPT = 200;
