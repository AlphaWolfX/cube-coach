export const DAY_MS = 86_400_000;

/** The local day as a whole number, so that days can be counted. Safe when the clocks change. */
export const dayOf = (date: Date): number => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;

/** When a local day starts. */
export function startOf(day: number): Date {
  const date = new Date(day * DAY_MS);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
