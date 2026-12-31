import { type AlgStep, type Hold, heldText, middleOf, readAlg } from '../cube/hold';
import { type NextTurn, type Turn, applyTurn } from '../cube/state';
import type { StripTurn } from '../ui';
import type { Highlight, Unshown } from '../view3d';

/**
 * What the coaches know, as something to play on the cube: a few turns at a time, each with one sentence
 * and the pieces it's about. The whole app shows it in the same way. All of it is plain data, for the worker.
 */
export interface Idea {
  /** Empty for turns that speak for themselves. */
  text: string;
  /** Said before it, where someone is led through turn by turn: what to look at. */
  look?: string;
  /** As written for whoever holds the cube that way. None if it's only something to see. */
  turns: readonly AlgStep[];
  /** Written together with the turns before it. */
  joins?: boolean;
  /** What's in colour meanwhile. */
  lit: Highlight;
  /** What the sentence is about. The cube swings round if it can't be seen. */
  about: readonly string[];
  /** A turn that could have been made here. It's only begun. */
  instead?: Turn;
}

export interface Walk {
  start: string;
  hold: Hold;
  /** Turns from `start` that were made before the first idea. */
  before: readonly AlgStep[];
  ideas: readonly Idea[];
  /** All of it in one breath: "Hide the corner, bring the edge to it, put them in." */
  recap?: string;
}

/** Something to say, without any turns. */
export type Hint = Pick<Idea, 'text' | 'lit' | 'about'>;
/** A way to do it from here, and what to give away of it before the turns, a little more each time. */
export interface Plan { walk: Walk; hints: readonly Hint[] }

/** A finished go, looked back on. */
export interface Story {
  /** The fewest turns it takes, or a good way takes, and how many were used. */
  best: number;
  used: number;
  /** Turns that were still left when a blind cross ended. */
  left: number;
  /** There's nothing in it to learn from. */
  fine: boolean;
  /** Their own turns, as far as the one thing to learn. */
  yours: Walk | null;
  better: Walk | null;
}

export const turnsIn = ({ before, ideas }: Walk): AlgStep[] => [...before, ...ideas.flatMap(({ turns }) => turns)];
/** How many there are to see. */
export const countIn = (walk: Walk): number => turnsIn(walk).length;
/** As a person counts them: turning the whole cube is none. */
export const countOf = (walk: Walk): number => turnsIn(walk).filter(({ turns }) => turns.length).length;
export const stateAfter = (state: string, steps: readonly AlgStep[]) => steps.flatMap(({ turns }) => turns).reduce(applyTurn, state);
export const endOf = (walk: Walk): { state: string; hold: Hold } =>
  ({ state: stateAfter(walk.start, turnsIn(walk)), hold: turnsIn(walk).at(-1)?.hold ?? walk.hold });
/** Turns in cube names, as someone holding it like this would write them. */
export const written = (hold: Hold, turns: string): AlgStep[] => readAlg(heldText(hold, turns), hold);

/** The pieces of the last layer. */
export const LAST_LAYER: readonly string[] = ['D', 'DF', 'DR', 'DB', 'DL', 'DFR', 'DRB', 'DBL', 'DLF'];

/** How the cube has to be held for the turn that's due after this many. */
export function holdAt(walk: Walk, done: number): Hold {
  const steps = turnsIn(walk);
  const due = steps.findIndex(({ turns }, i) => i >= done && turns.length);
  return steps[(due < 0 ? steps.length : due) - 1]?.hold ?? walk.hold;
}

/** How many of these turns are done after this many quarter turns. */
export function doneOf(steps: readonly AlgStep[], quarters: number): number {
  let sum = 0;
  return steps.filter(({ turns }) => (sum += quartersIn(turns)) <= quarters).length;
}

/** What an arrow can show of a step: one layer, turned on its own. */
export const arrowFor = (step?: AlgStep): NextTurn | null =>
  (step?.middle ? { ...step.middle, middle: true } : step?.wide ? { ...step.wide, wide: true } : step?.turns.length === 1 && /^[URFDLB]/.test(step.text) ? step.turns[0] : null);

/** The second half of a double turn, or of a slice, usually follows at once, so what's shown for it can wait. */
const HALF_MS = 500;

/** What's to be shown on the cube, for `useNextTurn`: the next turn, or the middle layer where that's what is due. */
export interface NextOnCube {
  turn?: StripTurn; middle?: NextTurn | null; wait: number;
  /** With no turn to show: what the picture may expect of the hands all the same. */
  unshown?: Unshown;
}

/**
 * For an algorithm that's being done without its turns in view, so that the picture draws a turn of the middle layer or of
 * two layers as the hand makes it. On the way: the one that's due, if it's one of those. `astray`: they've left the way, and
 * any turn may be one of those if the algorithm has them.
 */
export const unshownOnCube = (ahead: readonly Turn[], steps: readonly AlgStep[], quarters = 0, astray = false): Unshown =>
  (astray ? { likely: steps.some(({ middle, wide }) => middle || wide) } : { turn: nextOnCube(undefined, ahead, steps, quarters).middle ?? null });

/** `steps` are the algorithm that's being followed, `quarters` how many quarter turns of it are done, and `ahead` is what's left. */
export function nextOnCube(turn: StripTurn | undefined, ahead: readonly Turn[], steps: readonly AlgStep[] = [], quarters = 0): NextOnCube {
  let left = quarters;
  const due = turn?.wrong ? undefined : steps.find(({ turns }) => {
    const all = quartersIn(turns);
    if (left < all) return true;
    left -= all;
    return false;
  });
  return { turn, middle: due && middleOf(due, ahead), wait: turn?.whole || (due?.middle && left) ? HALF_MS : 0 };
}

/** Quarter turns, counting a half turn as two. */
export const quartersIn = (turns: readonly Pick<Turn, 'quarters'>[]): number => turns.reduce((sum, { quarters }) => sum + (quarters === 2 ? 2 : 1), 0);
