import { type AlgStep, type Hold, OPPOSITE, heldText, middleOf, middleText, readAlg, wideText } from '../cube/hold';
import { type NextTurn, type Turn, applyTurn, parseTurn } from '../cube/state';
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
/** A wrong turn may be the first side of a wrong slice. The other side is reported within this time, and only then is anything asked back. */
export const OTHER_SIDE_MS = 450;

/**
 * A turn of the middle layer that went wrong is taken back as one. The cube reported it as two sides, and nobody takes those
 * back one after the other. `ahead` begins with what takes back, and `quarters` is how many quarter turns of it do. Gives the
 * first of them with the middle layer's own turn, or as it was if they aren't the two sides of one.
 */
export function backAsOne(turn: StripTurn, ahead: readonly Turn[], quarters: number, slices = sliceIn(ahead.slice(1))): StripTurn {
  const [first, other] = ahead;
  if (!turn.wrong || !first) return turn;
  // One quarter of one side, where the middle layer is turned: its other side may be on the way.
  if (quarters === 1) return slices ? { ...turn, unsure: true } : turn;
  if (!other || other.face !== OPPOSITE[first.face] || (first.quarters + other.quarters) % 4) return turn;
  return { ...turn, middle: { face: first.face, quarters: ((first.quarters * 3) % 4) as 1 | 2 | 3 } };
}

/**
 * A turn to take back that undoes a turn of two layers is one itself: r is taken back by r′, not by the L′ that the cube would
 * report, which leaves the cube held another way. `made` is the last turn the cube reported, if the whole cube went round with it.
 * Whoever shows it waits `OTHER_SIDE_MS` first, as for a slice: until then it may be the first half of one.
 */
export function backAsWide<T extends StripTurn>(turn: T, made: Turn | null, waited = false): T {
  // Not twice: once it's written as the one turn, it's no side's name any more.
  if (!turn.wrong || turn.middle || turn.wide || !made || !/^[URFDLB]/.test(turn.text)) return turn;
  // The first side of a turn of the middle layer looks just the same: the core goes round with it. Where that may be,
  // it's one of two layers only once the other side has had its time to be reported: `waited`.
  if (turn.unsure && !waited) return turn;
  const back = parseTurn(turn.text);
  // Twice the same way is a half turn of the two layers.
  if (back.face !== made.face || (back.quarters !== 2 && (back.quarters + made.quarters) % 4)) return turn;
  return { ...turn, wide: { face: OPPOSITE[back.face], quarters: back.quarters } };
}

/** Whether these turns, in the cube's names, have a turn of the middle layer among them: two opposite sides, one after the other, the same way round. */
export const sliceIn = (turns: readonly Turn[]): boolean =>
  turns.some(({ face, quarters }, i) => i > 0 && turns[i - 1].face === OPPOSITE[face] && (turns[i - 1].quarters + quarters) % 4 === 0);

/** The strip with a turn of the middle layer to take back written as the one turn it is. */
export const stripAsOne = <T extends StripTurn>(turns: readonly T[], hold: Hold): T[] =>
  (turns[0]?.middle ? [{ ...turns[0], text: middleText(hold, turns[0].middle), whole: undefined }, ...turns.slice(2)]
    : turns[0]?.wide ? [{ ...turns[0], text: wideText(hold, turns[0].wide), whole: undefined }, ...turns.slice(1)] : [...turns]);

/** How a turn to take back is written for someone holding the cube like this: one turn of the middle layer where it is one. */
export const backText = (hold: Hold, { text, middle, wide }: StripTurn): string => (middle ? middleText(hold, middle) : wide ? wideText(hold, wide) : heldText(hold, text));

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

/** Before anything says which algorithm it will be: what the turns that would finish it, in the cube's names, let the picture expect. */
export function firstOnCube(ahead: readonly Turn[]): Unshown | undefined {
  if (!sliceIn(ahead)) return undefined;
  const [first] = ahead;
  return { likely: true, ...(sliceIn(ahead.slice(0, 2)) && { turn: { face: first.face, quarters: ((first.quarters * 3) % 4) as 1 | 2 | 3, middle: true } }) };
}

/** `steps` are the algorithm that's being followed, `quarters` how many quarter turns of it are done, and `ahead` is what's left. */
export function nextOnCube(turn: StripTurn | undefined, ahead: readonly Turn[], steps: readonly AlgStep[] = [], quarters = 0): NextOnCube {
  let left = quarters;
  const due = turn?.wrong ? undefined : steps.find(({ turns }) => {
    const all = quartersIn(turns);
    if (left < all) return true;
    left -= all;
    return false;
  });
  // With turns of the middle layer in it, any turn may be one of those, also a wrong one: the picture is told.
  const unshown = turn && steps.some(({ middle, wide }) => middle || wide) ? { unshown: { likely: true } } : {};
  if (turn?.wrong) return { turn, middle: turn.middle ? { ...turn.middle, middle: true } : turn.wide && { ...turn.wide, wide: true }, wait: turn.unsure ? OTHER_SIDE_MS : 0, ...unshown };
  return { turn, middle: due && middleOf(due, ahead), wait: turn?.whole || (due?.middle && left) ? HALF_MS : 0, ...unshown };
}

/** Quarter turns, counting a half turn as two. */
export const quartersIn = (turns: readonly Pick<Turn, 'quarters'>[]): number => turns.reduce((sum, { quarters }) => sum + (quarters === 2 ? 2 : 1), 0);
