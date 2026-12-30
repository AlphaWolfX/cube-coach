import type { StepGroup } from '../ui';

/** What the Train page needs from src/training, the coaches and src/view3d. */
export interface Training {
  /** How long today's session takes. */
  minutes: number;
  /** Starts it. */
  start(): void;
  /** Practises one step. */
  open(step: StepGroup): void;
  /** A small cube with only the pieces of that step in colour, as the address of an image. */
  picture(step: StepGroup): Promise<string>;
}
