import { IN_A_ROW } from './skill';
import { type Attempt, type ItemId, kindOf } from './types';

/**
 * Blind cross: look as long as you like, then solve with the cube on screen hidden. The level is
 * how many turns the cross needs. A white cross needs 6 or fewer four times in five.
 */
const EASIEST = 2;
const HARDEST = 7;
const START = 3;
export const CROSS_LEVELS = Array.from({ length: HARDEST - EASIEST + 1 }, (_, i) => EASIEST + i);
/** Up when this many of the last few were clean, down when at most `TOO_FEW` were. */
const WINDOW = 5;
const CLEAN = 4;
const TOO_FEW = 1;
/** This many turns more than it takes is still a plan. More is finding the way as you go. */
const DETOUR = 2;

export const blindItem = (level: number): ItemId => `cross:${level}`;
export const turnsNeeded = (cross: ItemId): number => Number(cross.slice(cross.indexOf(':') + 1));

/** Solved in about as few turns as it takes, without a stop over a second: it was all planned. */
export const wasPlanned = ({ item, ok, helped, pauses, turns }: Attempt): boolean =>
  ok && !helped && !pauses && turns <= turnsNeeded(item) + DETOUR;

/** The level to train at, from every blind cross so far, oldest first. It goes on from any level they chose themselves. */
export function blindLevel(attempts: readonly Attempt[]): number {
  let level = START;
  let goes: boolean[] = [];
  for (const go of attempts) {
    if (go.mode !== 'blind') continue;
    if (go.item !== blindItem(level)) [level, goes] = [turnsNeeded(go.item), []];
    goes = [...goes, wasPlanned(go)].slice(-WINDOW);
    const clean = goes.filter(Boolean).length;
    const step = clean >= CLEAN ? 1 : goes.length === WINDOW && clean <= TOO_FEW ? -1 : 0;
    const next = Math.min(HARDEST, Math.max(EASIEST, level + step));
    if (next !== level) goes = [];
    level = next;
  }
  return level;
}

/** How many turns the next cross should need, and whether to do it blind. */
export interface CrossLevel { turns: number; blind: boolean }

/** Seen, the first level can be a little harder than blind. */
const START_SEEN = 4;
/** One turn more than it takes is still a good cross. */
const SPARE = 1;

const wasGood = (go: Attempt): boolean =>
  (go.mode === 'blind' ? wasPlanned(go) : go.ok && !go.helped && go.turns <= turnsNeeded(go.item) + SPARE);

/**
 * What to do after the crosses practised so far, oldest first. Three good ones in a row lead on: first to
 * the same without looking, then to one turn more. Three bad ones lead back.
 */
export function crossLevel(attempts: readonly Attempt[]): CrossLevel {
  const goes = attempts.filter(({ item }) => kindOf(item) === 'cross');
  const last = goes.at(-1);
  if (!last) return { turns: START_SEEN, blind: false };
  const [turns, blind] = [turnsNeeded(last.item), last.mode === 'blind'];
  const same = goes.slice(-IN_A_ROW).filter((go) => go.item === last.item && (go.mode === 'blind') === blind);
  const good = same.filter(wasGood).length;
  if (same.length < IN_A_ROW || (good && good < IN_A_ROW)) return { turns, blind };
  if (good) return blind && turns < HARDEST ? { turns: turns + 1, blind: false } : { turns, blind: true };
  return blind ? { turns, blind: false } : { turns: Math.max(EASIEST, turns - 1), blind: false };
}
