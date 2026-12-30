import type { Attempt, ItemId } from './types';

/**
 * Blind cross: look as long as you like, then solve with the cube on screen hidden. The level is
 * how many turns the cross needs. A white cross needs 6 or fewer four times in five.
 */
const EASIEST = 2;
const HARDEST = 7;
const START = 3;
/** Up when this many of the last few were clean, down when at most `TOO_FEW` were. */
const WINDOW = 5;
const CLEAN = 4;
const TOO_FEW = 1;

export const blindItem = (level: number): ItemId => `cross:${level}`;

/** Solved, without a stop over a second: it was all planned. */
export const wasPlanned = ({ ok, helped, pauses }: Attempt): boolean => ok && !helped && !pauses;

/** The level to train at, from every blind cross so far, oldest first. */
export function blindLevel(attempts: readonly Attempt[]): number {
  let level = START;
  let goes: boolean[] = [];
  for (const go of attempts) {
    if (go.mode !== 'blind' || go.item !== blindItem(level)) continue;
    goes = [...goes, wasPlanned(go)].slice(-WINDOW);
    const clean = goes.filter(Boolean).length;
    const step = clean >= CLEAN ? 1 : goes.length === WINDOW && clean <= TOO_FEW ? -1 : 0;
    const next = Math.min(HARDEST, Math.max(EASIEST, level + step));
    if (next !== level) goes = [];
    level = next;
  }
  return level;
}
