/** Practice after midnight still belongs to the evening before. */
const DAY_STARTS_AT = 4;
export const DAY_MS = 86_400_000;

/** A whole number for each local day, one higher every day. */
export function dayOf(at: string | number | Date): number {
  const date = new Date(at);
  date.setHours(date.getHours() - DAY_STARTS_AT);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

const WINDOW = 14;
const ENOUGH = 3;

/**
 * How many of the last two weeks had some practice. Unlike a streak, one missed day costs one
 * day. Null when there's too little to be proud of; then say nothing.
 */
export function practiceDays(dates: readonly (string | number | Date)[], now: string | number | Date): number | null {
  const today = dayOf(now);
  const days = new Set(dates.map(dayOf).filter((day) => day <= today && day > today - WINDOW));
  return days.size >= ENOUGH ? days.size : null;
}

export const practiceDaysText = (days: number | null): string => (days === null ? '' : `${days} of the last ${WINDOW} days.`);
