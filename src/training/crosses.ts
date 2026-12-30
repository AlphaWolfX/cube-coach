import { IN_A_ROW } from './skill';
import { type Attempt, type ItemId, type Task, kindOf } from './types';

/** How many turns a cross needs. A white one needs 6 or fewer four times in five. */
const EASIEST = 2;
const HARDEST = 7;
const START = 4;
export const CROSS_LEVELS = Array.from({ length: HARDEST - EASIEST + 1 }, (_, i) => EASIEST + i);
/** This many turns more than it takes is still a plan. More is finding the way as they go. */
const DETOUR = 2;

export const crossItem = (turns: number): ItemId => `cross:${turns}`;
export const turnsNeeded = (cross: ItemId): number => Number(cross.slice(cross.indexOf(':') + 1));

/** Solved in about as few turns as it takes, without a stop over a second: it was all planned. */
export const wasPlanned = ({ item, ok, helped, pauses, turns }: Attempt): boolean =>
  ok && !helped && !pauses && turns <= turnsNeeded(item) + DETOUR;

/** How many turns the next cross should need, and whether to do it blind: planned for as long as they like, then with the cube on screen dark. */
export interface CrossLevel { turns: number; blind: boolean }
export const crossTask = ({ turns, blind }: CrossLevel): Task => ({ item: crossItem(turns), mode: blind ? 'blind' : 'test' });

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
  if (!last) return { turns: START, blind: false };
  const [turns, blind] = [turnsNeeded(last.item), last.mode === 'blind'];
  const same = goes.slice(-IN_A_ROW).filter((go) => go.item === last.item && (go.mode === 'blind') === blind);
  const good = same.filter(wasGood).length;
  if (same.length < IN_A_ROW || (good && good < IN_A_ROW)) return { turns, blind };
  if (good) return blind && turns < HARDEST ? { turns: turns + 1, blind: false } : { turns, blind: true };
  return blind ? { turns, blind: false } : { turns: Math.max(EASIEST, turns - 1), blind: false };
}
