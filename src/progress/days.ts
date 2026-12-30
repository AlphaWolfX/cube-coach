export const DAY_MS = 86_400_000;

/** In the ids of solves imported without a date, and of their comments. */
export const UNDATED = 'cstimer-0-';

/** Anything saved with a time: a solve, a note, a best. */
export interface Dated { id: string; at: string }

/** False for solves imported without a date: their `at` only keeps them in order, so never show or count it. */
export const hasDate = ({ id }: Pick<Dated, 'id'>): boolean => !id.includes(UNDATED);

/** The local day as a whole number, so that days can be counted. Safe when the clocks change. */
export const dayOf = (date: Date): number => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;

/** When a local day starts. */
export function startOf(day: number): Date {
  const date = new Date(day * DAY_MS);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
