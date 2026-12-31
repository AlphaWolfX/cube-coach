/**
 * How large an algorithm can be written in the width there is: on one line if that stays readable at arm's length,
 * otherwise on two, broken between two brackets and never inside one.
 */
export interface Fit {
  /** Height of the letters, in px. */
  size: number;
  /** With two lines or more: how many brackets stand on the first. */
  first?: number;
  /** With three lines or more: the brackets that begin the third line and each one after it. */
  more?: readonly number[];
}

/** Never larger than this, however short the algorithm. */
export const LARGEST = 40;
/** One line that would be smaller than this becomes two: as large as the numbers elsewhere in the app. */
export const SMALLEST_IN_ONE = 22;

/** Space between two turns and between two brackets, in heights of the letters. The same numbers are in AlgLine.css. */
export const TURN_GAP = 0.14;
export const BRACKET_GAP = 0.24;

/** How wide the letters of the phone are written, in their own heights. Only used until the real ones are measured, and where nothing can be. */
const LETTERS: Record<string, number> = {
  R: 0.64, U: 0.73, F: 0.58, D: 0.71, L: 0.56, B: 0.65, M: 0.91, S: 0.64, E: 0.6,
  r: 0.39, u: 0.6, f: 0.38, d: 0.62, l: 0.25, b: 0.62, x: 0.56, y: 0.58, z: 0.56,
};
export const turnWidth = (text: string): number =>
  (LETTERS[text[0]] ?? 0.7) + (text.includes('w') ? 0.8 : 0) + (text.includes('2') ? 0.63 : 0) + (/['′]/.test(text) ? 0.24 : 0);
/** A bracket around its turns, and a little more: rather too much than too little. */
export const groupWidth = (turns: readonly string[]): number => (turns.reduce((sum, text) => sum + turnWidth(text), 0) + (turns.length - 1) * TURN_GAP + BRACKETS) * 1.04;
/** Both brackets, with the room between them and the turns. */
const BRACKETS = 0.61;

const lineWidth = (widths: readonly number[], gap: number) => widths.reduce((sum, width) => sum + width, 0) + Math.max(widths.length - 1, 0) * gap;

/** `least` is what one line has to reach before it's broken, and `most` the largest it's ever written. */
/** `lines`: on how many lines it may stand at most. Each more is only taken if it's still under `least` without it. */
export interface FitLimits { gap?: number; least?: number; most?: number; lines?: number }

/** The size for brackets of these widths (in heights of the letters) in this much room (in px). */
export function fitLine(widths: readonly number[], room: number, { gap = BRACKET_GAP, least = SMALLEST_IN_ONE, most = LARGEST, lines = 2 }: FitLimits = {}): Fit {
  const whole = lineWidth(widths, gap);
  if (!whole || room <= 0) return { size: most };
  const enough = Math.min(least, most);
  const one = Math.min(most, room / whole);
  if (one >= enough || widths.length < 2 || lines < 2) return { size: floor(one) };
  for (let count = 2; ; count++) {
    const { starts, widest } = broken(widths, count, gap);
    const size = Math.min(most, room / widest);
    if (size >= enough || count >= Math.min(lines, widths.length)) return { size: floor(size), first: starts[0], ...(starts.length > 1 && { more: starts.slice(1) }) };
  }
}

/**
 * These brackets on this many lines, where the longest line is shortest: the bracket each line after the first begins
 * with, and how wide that longest line is. Of two ways that are equally good, the earlier lines are the longer ones.
 */
function broken(widths: readonly number[], count: number, gap: number): { starts: number[]; widest: number } {
  if (count < 2) return { starts: [], widest: lineWidth(widths, gap) };
  let best = { starts: [1], widest: Infinity };
  for (let i = 1; i <= widths.length - (count - 1); i++) {
    const rest = broken(widths.slice(i), count - 1, gap);
    const widest = Math.max(lineWidth(widths.slice(0, i), gap), rest.widest);
    if (widest <= best.widest + 1e-9) best = { starts: [i, ...rest.starts.map((start) => start + i)], widest };
  }
  return best;
}
/** A tenth of a px less, so that rounding never makes it a hair too wide. */
const floor = (size: number) => Math.floor(size * 10) / 10;

/** The same before anything is drawn, from how wide turns usually are. */
export const fitTurns = (groups: readonly (readonly string[])[], room: number, limits?: FitLimits): Fit => fitLine(groups.map(groupWidth), room, limits);
