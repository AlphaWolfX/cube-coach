import type { Recording, Solve } from '../solve/solve';
import { type SolveSteps, stepName } from '../ui';

/** The one thing to say about a solve. */
export interface Takeaway {
  /** One short sentence. */
  text: string;
  /** Which of the seven steps it's about, or null for the whole solve. */
  step: number | null;
}

/** `steps` is null if the solve couldn't be split. `compare` is false until it's known what's usual for this solver. */
export type FindTakeaway = (solve: Solve, recording: Recording, steps: SolveSteps | null, compare: boolean) => Takeaway | null;

/** Looking for the next pair this long is normal. */
const FAIR_LOOK_MS = 2_000;
const WORTH_SAYING_MS = 1_500;

const seconds = (ms: number) => `${Math.round(ms / 1_000)} second${Math.round(ms / 1_000) === 1 ? '' : 's'}`;

/** A stand-in until src/review says it better: whatever cost the most, or else how the whole solve compares. */
export const findTakeaway: FindTakeaway = (_solve, _recording, steps, compare) => {
  if (steps?.status !== 'done') return null;
  const costs = steps.steps.flatMap(({ kind, time, usual, thinking = 0 }, step) => {
    const name = stepName(steps.steps, step);
    const over = (time ?? 0) - usual;
    return [
      ...(kind === 'pair' ? [{ step, cost: thinking - FAIR_LOOK_MS, text: `You looked for ${name.toLowerCase()} for ${seconds(thinking)}.` }] : []),
      ...(compare ? [{ step, cost: over, text: `${kind === 'cross' ? 'The cross' : name} took ${seconds(over)} longer than usual.` }] : []),
    ];
  });
  const worst = costs.reduce<(typeof costs)[number] | null>((most, one) => (one.cost > (most?.cost ?? 0) ? one : most), null);
  if (worst && worst.cost >= WORTH_SAYING_MS) return { text: worst.text, step: worst.step };
  const ahead = steps.steps.reduce((sum, { usual, time }) => sum + usual - (time ?? 0), 0);
  return compare && ahead >= 1_000 ? { text: `${seconds(ahead)} faster than usual.`, step: null } : null;
};
