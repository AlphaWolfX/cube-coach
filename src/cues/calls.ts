import type { Turn } from '../cube/state';

/** The turns still to do, as `ScrambleGuide` in src/scramble keeps them. `step` is null for one that undoes a mistake. */
export interface Guide { readonly todo: readonly (Turn & { step: number | null })[] }

const quarterTurns = ({ quarters }: Turn): number => (quarters === 2 ? 2 : 1);

/**
 * Hears whether each turn of a scramble was right.
 *
 * It counts the quarter turns left, because the guide has nothing to undo when
 * someone turns U' where U was due: it just asks for U2 instead.
 */
export class ScrambleCalls {
  private guide: Guide | null = null;
  private steps = 0;
  /** The fewest quarter turns left so far. */
  private closest = 0;
  /** Whether the last turn heard led away from the scramble and hasn't been undone. */
  astray = false;

  /** Safe to call at any time and as often as you like. Null means there's nothing new to say. */
  next(guide: Guide): 'turn-right' | 'turn-wrong' | 'scrambled' | null {
    const steps = guide.todo.filter(({ step }) => step !== null).length;
    const left = guide.todo.reduce((sum, turn) => sum + quarterTurns(turn), 0);
    if (guide !== this.guide) {
      Object.assign(this, { guide, steps, closest: left, astray: false });
      return null;
    }
    const strayed = left > this.closest && !this.astray;
    this.astray = left > this.closest;
    this.closest = Math.min(this.closest, left);
    if (strayed) return 'turn-wrong';
    if (this.astray || steps >= this.steps) return null;
    this.steps = steps;
    return steps ? 'turn-right' : 'scrambled';
  }
}

/** Competition rules: 15 seconds to look, with a call at 8 and at 12. */
const INSPECTION_MS = 15_000;
const CALLS = [[8_000, 'inspection-8'], [12_000, 'inspection-12']] as const;
/** A call later than this would mislead. */
const TOO_LATE_MS = 1_000;

/** Says when inspection reaches 8 and 12 seconds. */
export class InspectionCalls {
  private spent: number | null = null;

  /** Milliseconds left, or null when there's no countdown. Call it as often as the clock is drawn. */
  next(left: number | null): 'inspection-8' | 'inspection-12' | null {
    const before = this.spent;
    this.spent = left === null ? null : INSPECTION_MS - left;
    const { spent } = this;
    if (before === null || spent === null) return null;
    return CALLS.find(([at]) => before < at && spent >= at && spent < at + TOO_LATE_MS)?.[1] ?? null;
  }
}
