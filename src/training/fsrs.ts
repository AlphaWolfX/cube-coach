/**
 * How well something is remembered, and when to look at it again.
 *
 * This is FSRS-6 (open-spaced-repetition), the model Anki uses, with its published default
 * weights and no same-day reviews. Those weights come from flashcards; hands forget more
 * slowly than that, so it errs towards reviewing a little too often.
 */
export interface Memory {
  /** Days until the chance of still knowing it falls to 90%. */
  stability: number;
  /** From 1 (easy) to 10. */
  difficulty: number;
}

export type Grade = 'again' | 'hard' | 'good';

const W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
] as const;
const POINTS: Record<Grade, number> = { again: 1, hard: 2, good: 3 };
const EASY = 4;
const DECAY = -W[20];
const FACTOR = 0.9 ** (1 / DECAY) - 1;

const firstDifficulty = (points: number) => W[4] - Math.exp(W[5] * (points - 1)) + 1;
const inRange = (difficulty: number) => Math.min(10, Math.max(1, difficulty));

/** Chance of still knowing it after this many days without practice. */
export const recall = ({ stability }: Memory, days: number): number => (1 + (FACTOR * days) / stability) ** DECAY;

export function review(memory: Memory | null, grade: Grade, days: number): Memory {
  const points = POINTS[grade];
  if (!memory) return { stability: W[points - 1], difficulty: inRange(firstDifficulty(points)) };

  const { stability: s, difficulty: d } = memory;
  const forgotten = 1 - recall(memory, days);
  const moved = d + (-W[6] * (points - 3) * (10 - d)) / 9;
  const difficulty = inRange(W[7] * firstDifficulty(EASY) + (1 - W[7]) * moved);
  if (grade === 'again') {
    const after = W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp(W[14] * forgotten);
    return { stability: Math.min(after, s / Math.exp(W[17] * W[18])), difficulty };
  }
  const growth = Math.exp(W[8]) * (11 - d) * s ** -W[9] * (Math.exp(W[10] * forgotten) - 1) * (grade === 'hard' ? W[15] : 1);
  return { stability: s * (1 + growth), difficulty };
}
