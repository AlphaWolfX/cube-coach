import type { Turn } from '../cube/state';
import type { Note } from '../solve/solve';

export type Kind = 'cross' | 'f2l' | 'oll' | 'pll' | 'look';

/** One thing to practise, such as `pll:T`, `oll:33`, `cross:4` (turns needed) or `look:pairs`. */
export type ItemId = `${Kind}:${string}`;
/** One pair that belongs in a back slot, put in without turning the whole cube. It runs like any pair, and it's no case of its own. */
export const BACK_SLOTS: ItemId = 'f2l:back';

export const kindOf = (item: ItemId): Kind => item.slice(0, item.indexOf(':')) as Kind;
export const isLastLayer = (item: ItemId): boolean => /^(oll|pll):/.test(item);

/**
 * learn: every turn is shown. help: they do it alone, with an idea after a pause, and turns for whoever asks.
 * test: silent. blind: silent, and the cube on screen is hidden once turning starts.
 */
export type Mode = 'learn' | 'help' | 'test' | 'blind';

export interface Mistake {
  /**
   * twin: did the mirror case's algorithm. other: the one of another case. angle: the right one from the wrong side.
   * long: solved, but with two algorithms instead of one, or far more turns than it takes.
   * turn: one turn went wrong.
   */
  kind: 'twin' | 'other' | 'angle' | 'long' | 'turn';
  /** For another case's: which one, and what it's called. */
  item?: ItemId;
  name?: string;
  /** For a wrong turn: how many steps of the algorithm came before it, what was due and what was done (held names). */
  step?: number;
  due?: string;
  did?: string;
  /** For a long one: how many turns the way we teach takes. */
  turns?: number;
}

/** One go at one item. Everything about skill is worked out from these. */
export interface Attempt {
  item: ItemId;
  /** When it ended, as an ISO date. */
  at: string;
  /** The day it counts for (see `dayOf`), kept because it looks different from another time zone. */
  day?: number;
  source: 'drill' | 'solve';
  mode: Mode;
  /** The goal was reached. `isClean` says whether it was also done alone and in one go. */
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
  /** In a solve: the last-layer algorithm that did it in one look, as it's listed or as those turns are best held. */
  alg?: string;
  /** In practice: the listed last-layer algorithm it was done by. Whoever changes to another one shows it here first. */
  way?: string;
  /** In a solve: an OLL that was done edges first, in two looks. That says nothing about knowing the case itself. */
  split?: boolean;
  /** In a solve: the case's own algorithm was begun and went wrong. */
  slip?: boolean;
  /** In a solve: the case was there and was done some other way than by an algorithm of its own, in more looks or far more turns. */
  other?: boolean;
  /** Beats a minute, if it was turned at a pace, and how many times they stopped. */
  bpm?: number;
  missed?: number;
}

export interface Task {
  item: ItemId;
  mode: Mode;
  bpm?: number;
  /** Start from exactly this cube. */
  start?: string;
  /** Start from the same cube as the last go. */
  again?: boolean;
  /** They know which one it is: it's the one they're learning, only without the turns. */
  named?: boolean;
}

/** The next go, given the goes so far and the task that was just skipped, if one was. Null when there's nothing left to do. */
export type NextTask = (done: readonly Attempt[], skipped?: Task) => Task | null;

export type Goal = (state: string) => boolean;

/** What the runner needs from the part that teaches a step. Algorithms are held names for `SOLVING_HOLD`. */
export interface Coach {
  /** What counts as done, given the cube it started from. For the last layer, any top turn left over is fine. */
  goal(item: ItemId, start: string): Goal;
  /** Ways that count as right from here, the one we teach first. The angle and first top turn don't matter. */
  solutions(item: ItemId, state: string): readonly string[];
  /** Short ways to set this item up from here, as cube turns, the best one first. None if it's far away. */
  setups(item: ItemId, state: string): readonly string[] | Promise<readonly string[]>;
  /** A cube to go to when there's no short way. */
  start(item: ItemId): string | Promise<string>;
  /** Gets anything slow about this cube ready, so that the rest can answer at once. Awaited before a go begins there. */
  prepare?(item: ItemId, state: string): Promise<void>;
  /** The solver is finished even if the goal wasn't reached. For the last layer: the first two layers are whole. */
  over?: Goal;
  /** The case that's easily confused with this one, usually its mirror. */
  twin?(item: ItemId): ItemId | null;
  /** The case whose algorithm these turns are, and what it's called. */
  whose?(turns: readonly Turn[]): { item: ItemId; name: string } | null;
  /** What to look for next time, after `other` was seen in this one. */
  apart?(item: ItemId, other: ItemId): string;
  /** How to tell which way to hold it, such as "Headlights on the left." */
  angle?(item: ItemId): string;
  /** Its first look is the same from sides that end differently, so it always starts the way it's taught. */
  straight?(item: ItemId): boolean;
}

/** Something to learn or keep. The list is in learning order. */
export interface CatalogueItem {
  id: ItemId;
  /** What a person calls it, such as "Ja". Empty for a pair, which nobody has a name for. */
  name: string;
  /** Chance of meeting it in one solve. */
  share: number;
  /** How many of these the step is made of: 2 for a 2-look OLL, 4 for a pair. */
  looks?: number;
  /** Turns the way we teach takes, for a pair. */
  turns?: number;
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
  /** Times the whole cube was turned in it. Left out for a solve no gyro saw, which isn't none. */
  rotations?: number;
  /**
   * Cases met, in order. `ok`: done in one go with an algorithm that's on the list, or one as short. `alg`: which one, in the last layer. `split`: an OLL done edges first. `slip`: its algorithm went wrong. `helped`: the app showed the turns.
   * `other`: a last-layer case that was done some other way than by an algorithm of its own, and for the one the step began with, `extra`: the looks that took beyond the two-look way.
   */
  cases?: readonly { item: ItemId; ok: boolean; seeing: number; turning: number; turns: number; alg?: string; split?: boolean; slip?: boolean; other?: boolean; extra?: number; helped?: boolean }[];
}

/** A finished solve, from the review. Leave out DNFs. */
export interface SolveReport { id: string; at: string; time: number; steps: readonly StepReport[] }

/** The part of the store that practice needs. */
export interface Notes {
  notes<T>(kind: string): Promise<Note<T>[]>;
  saveNote<T>(kind: string, data: T, id?: string): Promise<Note<T>>;
}
