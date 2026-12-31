/** Competition rules: 15 seconds to look, with a call at 8 and at 12. */
const INSPECTION_MS = 15_000;
const CALLS = [[8_000, '8 seconds.'], [12_000, '12 seconds.']] as const;
export const INSPECTION_LINES: readonly string[] = CALLS.map(([, line]) => line);
/** A call later than this would mislead. */
const TOO_LATE_MS = 1_000;

/** Says when inspection reaches 8 and 12 seconds. */
export class InspectionCalls {
  private spent: number | null = null;

  /** Milliseconds left, or null when there's no countdown. Call it as often as the clock is drawn. */
  next(left: number | null): string | null {
    const before = this.spent;
    this.spent = left === null ? null : INSPECTION_MS - left;
    const { spent } = this;
    if (before === null || spent === null) return null;
    return CALLS.find(([at]) => before < at && spent >= at && spent < at + TOO_LATE_MS)?.[1] ?? null;
  }
}
