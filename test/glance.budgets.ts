/**
 * How much there may be to read on each page and in each of its states, for `glance.test.ts`.
 *
 * The rule is in CLAUDE.md: readable at a glance by someone holding a cube. A thing to read is anything the eye has to
 * take in by itself: a name, a number with what it is, a sentence, an algorithm (all its brackets are one), a button, a
 * row, a bar or a chart with its labels.
 *
 * To put one more thing on a page, take one off it first. Raising a number here is the last resort, and says why.
 */

/** An algorithm is never smaller than this. */
export const ALGORITHM_PX = 22;
/** A sentence is never smaller than this. */
export const SENTENCE_PX = 17;
/** A sentence is never longer than this. */
export const SENTENCE_WORDS = 8;
/** From this many words on, a line of writing is a sentence. Fewer is a name or a number with what it is. */
export const SENTENCE_FROM = 4;
/** A page has this many sentences at most, unless it says otherwise below. */
export const SENTENCES = 1;

/** Writing that may be small: it's not for someone holding a cube. */
export const QUIET: RegExp[] = [
  // Which build this is, at the foot of Settings.
  /^Version /,
];

/** The most things to read, and the most sentences if that's not one. */
export type Budget = number | { things: number; sentences: number };

export const BUDGETS: Record<string, Budget> = {
  // Before there's a cube, or a solve.
  'connect': 1,
  'connect: no cube found': 2,
  'connect: which cube': 2,
  'progress: nothing yet': 2,
  'train: nothing yet': 7,
  // A list of rows: one thing a row.
  'settings': 10,
  'settings: cube': 3,
  'settings: voices': 10,
  'solve: scramble, first time': 3,

  // A solve: the scramble or the time, and what there is to press.
  'solve: scramble': 3,
  'solve: scramble, all of it': 2,
  'solve: scrambling': 2,
  'solve: wrong turn': 2,
  'solve: inspecting': 4,
  'solve: hint': 5,
  'solve: help': 5,
  'solve: solving': 5,
  // The time, each step's time beside its part of the ring, and the row of buttons.
  'solve: result': 10,
  'solve: result, more': 4,
  'coach: choices': 3,
  'coach: the cross planned': 3,
  'coach: in the cross': 4,
  'coach: in a pair': 4,
  // Only a case of the last layer has its name above what's said.
  'coach: at OLL': 5,

  // Train: one row a step, and one button.
  'train': 7,
  'train: goal': 1,
  'cross: set up': 3,
  'cross: ready': 3,
  'cross: hint': 3,
  'cross: help': 3,
  'cross: after': 4,
  'pairs: look ahead': 3,
  'pairs: look ahead, ready': 1,
  'pairs: look ahead, after': 3,
  'pairs: one pair': 4,
  'pairs: one pair, ready': 3,
  // Theirs against the better one, one sentence, the turns, and how to go on.
  'pairs: one pair, after': 6,
  // Every case is a picture with its name: one thing a case, as many as fit.
  'OLL: every case': 13,
  'PLL: the path': 14,
  'PLL practice: set up': 3,
  'PLL practice: ready': 3,
  'PLL practice: after': 3,
  'PLL practice: the next one': 3,

  // Learning a case: its name, its algorithm, one button.
  'case': 4,
  // Behind a tap: how it has gone, and the other algorithms for it.
  'case: more': 7,
  'case practice: set up': 3,
  'case practice: turning': 3,
  'case practice: after': 3,
  'session: begins': 2,
  'session: ready': 1,
  'session: after': 3,
  'session: the next part': 3,
  'session: the solves at the end': 3,

  // Progress: the average, a row a step, the week, the algorithms and the chart.
  'progress': 11,
  // A table of numbers, behind a tap.
  'progress: averages': 12,
  'progress: cross': 8,
  // Four pairs more than the other steps.
  'progress: F2L': 14,
  'progress: OLL': 9,
  'progress: PLL': 9,
  // One row a solve, as many as fit: how many that is depends on the fonts of the machine, so this is the fullest.
  'progress: the solves': 20,
  // A picture with a name for each case, as many as fit, under what each group is. How many groups there are depends
  // on the solves, so the number is the fullest the page gets.
  'algorithms': { things: 21, sentences: 2 },
  'algorithms: OLL': { things: 21, sentences: 2 },

  // A review: the steps, the time, one sentence, the better way, the player and one button. Which of these a step has
  // depends on the solve, so every state of a step has the page's whole budget.
  'review: the whole solve': 6,
  'review: a step with nothing to say': 6,
  'review: a step with a better way': 6,
  'review: an algorithm to learn': 6,
  'review: looking and turning': 6,
  'review: more': 8,
  'better: set up': 2,
  'better: ready': 3,
  'better: led': 2,
  'review: opens on what went wrong': 6,
  'review: a mistake': 6,
};
