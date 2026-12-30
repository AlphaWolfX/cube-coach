import type { Note } from '../solve/solve';

export type Kind = 'cross' | 'f2l' | 'oll' | 'pll' | 'look';

/** One thing to practise, such as `pll:T`, `oll:33`, `cross:4` (turns needed) or `look:pairs`. */
export type ItemId = `${Kind}:${string}`;

export const kindOf = (item: ItemId): Kind => item.slice(0, item.indexOf(':')) as Kind;
export const isLastLayer = (item: ItemId): boolean => /^(oll|pll):/.test(item);

/**
 * learn: every turn is shown. help: turns are shown only after a pause.
 * test: silent. blind: silent, and the cube on screen is hidden once turning starts.
 */
export type Mode = 'learn' | 'help' | 'test' | 'blind';

export interface Mistake {
  /**
   * twin: did the mirror case's algorithm. angle: the right one from the wrong side.
   * long: solved with two algorithms instead of one. turn: one turn went wrong.
   */
  kind: 'twin' | 'angle' | 'long' | 'turn';
  /** For a wrong turn: how many steps of the algorithm came before it, what was due and what was done (held names). */
  step?: number;
  due?: string;
  did?: string;
}

/** One go at one item. Everything about skill is worked out from these. */
export interface Attempt {
  item: ItemId;
  /** When it ended, as an ISO date. */
  at: string;
  source: 'drill' | 'solve';
  mode: Mode;
  /** The goal was reached. */
  ok: boolean;
  /** Turns were shown. */
  helped: boolean;
  /** Milliseconds until the first turn; null if the cube was put down first. */
  firstMs: number | null;
  /** Until the case was seen. In the last layer, turning the top first is still looking. */
  seeMs: number | null;
  turnMs: number;
  /** Turns used, counting a half turn as one. */
  turns: number;
  /** Turns that went wrong and were taken back. */
  slips: number;
  mistake?: Mistake;
  /** The longest stop over a second while turning: how many steps came before it, and which one it held up. */
  pause?: { step: number; before: string };
  /** How many stops over a second there were while turning. */
  pauses?: number;
  /** Turns done before the first of those stops. */
  planned?: number;
  /** It worked, but with turns that aren't on our list (held names). */
  own?: string;
  /** Beats a minute, if there was a metronome, and how many beats were missed. */
  bpm?: number;
  missed?: number;
}

export interface Task {
  item: ItemId;
  mode: Mode;
  bpm?: number;
  /** Start from exactly this cube, to try the same one again. */
  start?: string;
}

/** The next go, given the goes so far. Null when there's nothing left to do. */
export type NextTask = (done: readonly Attempt[]) => Task | null;

export type Goal = (state: string) => boolean;

/** What the runner needs from the part that teaches a step. Algorithms are held names for `SOLVING_HOLD`. */
export interface Coach {
  /** What counts as done, given the cube it started from. For the last layer, any top turn left over is fine. */
  goal(item: ItemId, start: string): Goal;
  /** Ways that count as right from here, the one we teach first. The angle and first top turn don't matter. */
  solutions(item: ItemId, state: string): readonly string[];
  /** Short ways to set this item up from here, as cube turns, the best one first. None if it's far away. */
  setups(item: ItemId, state: string): readonly string[];
  /** A cube to go to when there's no short way. */
  start(item: ItemId): string;
  /** The solver is finished even if the goal wasn't reached. For the last layer: the first two layers are whole. */
  over?: Goal;
  /** The case that's easily confused with this one, usually its mirror. */
  twin?(item: ItemId): ItemId | null;
  /** How to tell which way to hold it, in a few words, such as "matching corners go on your left". */
  angle?(item: ItemId): string;
}

/** Something to learn or keep. The list is in learning order. */
export interface CatalogueItem {
  id: ItemId;
  /** What a person calls it, such as "Ja". */
  name: string;
  /** Chance of meeting it in one solve. */
  share: number;
  /** How many of these the step is made of: 2 for a 2-look OLL, 4 for a pair. */
  looks?: number;
  twin?: ItemId;
}

export type Step = 'cross' | 'f2l' | 'oll' | 'pll';

/**
 * One step of a finished solve, from the review. There are always seven: the cross, four pairs in
 * the order they were solved, OLL and PLL. A skipped step takes no time, and so does the second of
 * two pairs finished on one turn.
 */
export interface StepReport {
  step: 'cross' | 'pair' | 'oll' | 'pll';
  /** Milliseconds from the first turn of the solve to the end of this step. */
  end: number;
  /** Milliseconds spent looking or stopped, and turning. */
  seeing: number;
  turning: number;
  turns: number;
  /** Cases met, in order. `ok`: done in one go with an algorithm that's on the list. */
  cases?: readonly { item: ItemId; ok: boolean; seeing: number; turning: number; turns: number }[];
}

/** A finished solve, from the review. Leave out DNFs. */
export interface SolveReport { id: string; at: string; time: number; steps: readonly StepReport[] }

/** The part of the store that practice needs. */
export interface Notes {
  notes<T>(kind: string): Promise<Note<T>[]>;
  saveNote<T>(kind: string, data: T, id?: string): Promise<Note<T>>;
}
