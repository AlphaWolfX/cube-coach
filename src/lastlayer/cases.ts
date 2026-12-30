import { type Alg, type Written, readChunks, turnsOf } from './algs';
import { FRONTS } from './top';
import { signature } from './turns';

export type OllId = `OLL ${number}`;
export type PllId = 'Aa' | 'Ab' | 'E' | 'F' | 'Ga' | 'Gb' | 'Gc' | 'Gd' | 'H' | 'Ja' | 'Jb' | 'Na' | 'Nb' | 'Ra' | 'Rb'
  | 'T' | 'Ua' | 'Ub' | 'V' | 'Y' | 'Z';
export type CaseId = OllId | PllId;

export interface Case {
  id: CaseId;
  /** What to call it: its usual name if it has one, such as Sune, otherwise the same as `id`. */
  name: string;
  step: 'oll' | 'pll';
  /** What the yellow stickers look like, or what kind of PLL it is. */
  shape: string;
  /** How often it comes up: `chance` times in `outOf`. The rest are skips. */
  chance: number;
  outOf: 216 | 72;
  /** What to look for, held ready for the first algorithm. */
  look: string;
  /** Why the first algorithm works, or how it follows from one already known. Left out when there's nothing useful to say. */
  idea?: string;
  /** For a right-hander, the one to learn first. */
  algs: readonly Alg[];
}

interface Row extends Omit<Case, 'name' | 'step' | 'outOf' | 'algs'> { name?: string; algs: string[] }

/*
 * Words used in `look`.
 * OLL: a yellow corner, a square, an L and so on are what the top shows. Headlights and bars are on a side: two
 * yellow corners without the edge, or three yellows. Any other count of yellows names its side: "no yellow on
 * the left side". "Faces you" is where a corner's yellow sticker points.
 * PLL: headlights are two corners that match without the edge, a block is a corner that matches the edge
 * beside it, and a bar is all three.
 * [ ] marks the chunks of an algorithm.
 */

const OLL_ROWS: Row[] = [
  { id: 'OLL 1', shape: 'Dot', chance: 2, look: 'Dot, bars on the left and right.',
    idea: 'Ends like OLL 17.',
    algs: [
      "[R U2 R'] [R' F R F'] U2 [R' F R F']",
      "R U' R2 D' r U' r' D R2 U R'",
    ] },
  { id: 'OLL 2', shape: 'Dot', chance: 4, look: 'Dot, no yellow corners, one bar, on the left.',
    idea: 'The line move, then the L move.',
    algs: [
      "F R U R' U' F' f R U R' U' f'",
      "F [R U R' U'] S [R U R' U'] f'",
      "r U r' U2 R U2 R' U2 r U' r'",
    ] },
  { id: 'OLL 3', shape: 'Dot', chance: 4, look: 'Dot, one yellow corner, front-right. The front-left one faces left.',
    idea: "The L move, U', then the line move.",
    algs: [
      "f [R U R' U'] f' U' F [R U R' U'] F'",
      "r' R2 U R' U r U2 r' U M'",
    ] },
  { id: 'OLL 4', shape: 'Dot', chance: 4, look: 'Dot, one yellow corner, back-right. The front-left one faces you.',
    idea: 'The L move, U, then the line move.',
    algs: [
      "f [R U R' U'] f' U F [R U R' U'] F'",
      "M U' r U2 r' U' R U' R' M'",
    ] },
  { id: 'OLL 5', shape: 'Square', chance: 4, look: 'Square front-right, no yellow on the front side.',
    idea: 'OLL 8 backwards.',
    algs: [
      "r' U2 R U R' U r",
      "R' F2 L F L' F R",
    ] },
  { id: 'OLL 6', shape: 'Square', chance: 4, look: 'Square back-right. The front-left corner faces you.',
    idea: 'Antisune with r at both ends, so edges flip too.',
    algs: [
      "r U2 R' U' R U' r'",
      "L F2 R' F' R F' L'",
    ] },
  { id: 'OLL 7', shape: 'Small lightning', chance: 4, look: 'Small lightning, back edge to front-left corner, no yellow on the left side.',
    idea: 'Sune with r at both ends, so edges flip too.',
    algs: [
      "r U R' U R U2 r'",
      "F R' F' R U2 R U2 R'",
    ] },
  { id: 'OLL 8', shape: 'Small lightning', chance: 4, look: 'Small lightning, front edge to back-left corner, no yellow on the left side.',
    idea: 'OLL 7 with every turn the other way.',
    algs: [
      "r' U' R U' R' U2 r",
      "R U2 R' U2 R' F R F'",
    ] },
  { id: 'OLL 9', shape: 'Small fish', chance: 4, look: 'Small fish, yellow corner front-right. The front-left one faces you.',
    algs: [
      "[R U R' U'] [R' F R] [R U R' U'] F'",
      "R U2 R' U' S' R U' R' S",
    ] },
  { id: 'OLL 10', shape: 'Small fish', chance: 4, look: 'Small fish, yellow corner back-right. The front-right one faces you.',
    idea: 'Sune with a sledgehammer in the middle.',
    algs: [
      "[R U R' U] [R' F R F'] [R U2 R']",
      "F U F' R' F R U' R' F' R",
    ] },
  { id: 'OLL 11', shape: 'Small lightning', chance: 4, look: 'Small lightning, right edge to front-left corner, yellow on every side.',
    idea: 'Middle out, Sune, U, middle back.',
    algs: [
      "M [R U R' U R U2 R'] U M'",
      "r U R' U R' F R F' R U2 r'",
    ] },
  { id: 'OLL 12', shape: 'Small lightning', chance: 4, look: 'Small lightning, right edge to back-left corner, yellow on every side.',
    idea: 'OLL 11 with every turn the other way.',
    algs: [
      "M' [R' U' R U' R' U2 R] U' M",
      "F R U R' U' F' U F R U R' U' F'",
    ] },
  { id: 'OLL 13', shape: 'Line and corner', chance: 4, look: 'Line left to right plus the front-left corner, no yellow on the left side.',
    idea: 'OLL 9 backwards.',
    algs: [
      "F [U R U' R'] [R' F' R] [U R U' R']",
      "F U R U2 R' U' R U R' F'",
      "r U' r' U' r U r' F' U F",
    ] },
  { id: 'OLL 14', shape: 'Line and corner', chance: 4, look: 'Line left to right plus the front-right corner, no yellow on the right side.',
    idea: "R' F R takes the front-left pair out, F U' F' puts it back.",
    algs: [
      "[R' F R] U [R' F' R] [F U' F']",
      "R' F R U R' F' R y' R U' R'",
    ] },
  { id: 'OLL 15', shape: 'Line and corner', chance: 4, look: 'Line left to right plus the front-right corner, yellow on every side.',
    idea: 'OLL 16 with every turn the other way.',
    algs: [
      "[r' U' r] [R' U' R] U [r' U r]",
      "l' U' l L' U' L U l' U l",
      "R' F' R L' U' L U R' F R",
    ] },
  { id: 'OLL 16', shape: 'Line and corner', chance: 4, look: 'Line left to right plus the back-right corner, yellow on every side.',
    algs: [
      "[r U r'] [R U R' U'] [r U' r']",
      "L F L' R U R' U' L F' L'",
    ] },
  { id: 'OLL 17', shape: 'Dot', chance: 4, look: 'Dot, yellow corners front-right and back-left, one yellow on the front side.',
    algs: [
      "[R U R' U] [R' F R F'] U2 [R' F R F']",
      "F R' F' R2 r' U R U' R' U' M'",
    ] },
  { id: 'OLL 18', shape: 'Dot', chance: 4, look: 'Dot, two yellow corners at the back, bar in front.',
    idea: 'OLL 7, then OLL 8.',
    algs: [
      "[r U R' U R U2 r'] [r' U' R U' R' U2 r]",
      "R U2 R2 F R F' U2 M' U R U' r'",
    ] },
  { id: 'OLL 19', shape: 'Dot', chance: 4, look: 'Dot, two yellow corners at the back, no bar.',
    idea: "M U, then OLL 33 with M' in the middle.",
    algs: [
      "M U [R U R' U'] M' [R' F R F']",
      "r' U2 R U R' U r2 U2 R' U' R U' r'",
      "S' R U R' S U' R' F R F'",
    ] },
  { id: 'OLL 20', shape: 'Dot', chance: 1, look: 'Dot, four yellow corners.',
    idea: "OLL 28 with M2 in the middle, then U' M'.",
    algs: [
      "[r U R' U'] M2 [U R U' R'] U' M'",
      "M U R U R' U' M2 U R U' r'",
    ] },
  { id: 'OLL 21', name: 'H corners', shape: 'Cross', chance: 2, look: 'Cross, headlights on the left and right.',
    idea: "Sune with R U' R' U added in the middle.",
    algs: [
      "[R U R' U] [R U' R' U] [R U2 R']",
      "R U2 R' U' R U R' U' R U' R'",
      "F R U R' U' R U R' U' R U R' U' F'",
    ] },
  { id: 'OLL 22', name: 'Pi', shape: 'Cross', chance: 4, look: 'Cross, no yellow corners, headlights on the left only.',
    idea: 'Reads the same from both ends.',
    algs: [
      "R U2 R2 U' R2 U' R2 U2 R",
      "f R U R' U' f' F R U R' U' F'",
    ] },
  { id: 'OLL 23', name: 'Headlights', shape: 'Cross', chance: 4, look: 'Cross, two yellow corners at the back, headlights in front.',
    idea: "R D R' takes a corner out, U2 brings another over, R D' R' undoes it.",
    algs: [
      "[R2 D R'] U2 [R D' R'] U2 R'",
      "R2 D' R U2 R' D R U2 R",
    ] },
  { id: 'OLL 24', name: 'T corners', shape: 'Cross', chance: 4, look: 'Cross, two yellow corners on the right, no yellow on the left side.',
    algs: [
      "[r U R' U'] [r' F R F']",
      "x' R U R' D R U' R' D' x",
    ] },
  { id: 'OLL 25', name: 'Bowtie', shape: 'Cross', chance: 4, look: 'Cross, yellow corners front-left and back-right. The front-right one faces you.',
    idea: 'T corners with the last turn moved to the front.',
    algs: [
      "F' [r U R' U'] [r' F R]",
      "F R' F' r U R U' r'",
      "x' R U' R' D R U R' D' x",
    ] },
  { id: 'OLL 26', name: 'Antisune', shape: 'Cross', chance: 4, look: 'Cross, one yellow corner, back-right. The front-left one faces you.',
    idea: 'Sune backwards.',
    algs: [
      "R U2 R' U' R U' R'",
      "R' U' R U' R' U2 R",
      "L' U' L U' L' U2 L",
    ] },
  { id: 'OLL 27', name: 'Sune', shape: 'Cross', chance: 4, look: 'Cross, one yellow corner, front-left. The front-right one faces you.',
    idea: 'The front-right pair comes out, goes round the top and drops back in.',
    algs: [
      "R U R' U R U2 R'",
      "R' U2 R U R' U R",
      "L' U2 L U L' U L",
    ] },
  { id: 'OLL 28', shape: 'Two edges', chance: 4, look: 'All yellow but the front and right edges.',
    idea: 'A sexy move that takes the middle along. Middle back, then undo the sexy move.',
    algs: [
      "[r U R' U'] M [U R U' R']",
      "R' F R S R' F' R S'",
      "M' U' M U2 M' U' M",
    ] },
  { id: 'OLL 29', shape: 'Awkward', chance: 4, look: 'L, back and left, two yellow corners on the right, no headlights.',
    idea: "Only the front-right pair comes out. The last R U R' drops it back in.",
    algs: [
      "[R U R' U'] [R U' R'] [F' U' F] [R U R']",
      "r2 D' r U r' D r2 U' r' U' r",
      "S' R U R' U' R' F R F' U S",
    ] },
  { id: 'OLL 30', shape: 'Awkward', chance: 4, look: 'L, back and left, two yellow corners in front, no headlights.',
    algs: [
      "F R' F R2 [U' R' U' R] U R' F2",
      "r' D' r U' r' D r2 U' r' U r U r'",
      "F U R U2 R' U' R U2 R' U' F'",
    ] },
  { id: 'OLL 31', shape: 'P', chance: 4, look: 'P, square back-right, two yellows on the front side.',
    algs: [
      "R' U' F [U R U' R'] F' R",
      "S' L' U' L U L F' L' f",
    ] },
  { id: 'OLL 32', shape: 'P', chance: 4, look: 'P, square front-right, one yellow on the front side.',
    idea: 'OLL 33 with S added at the start and undone at the end.',
    algs: [
      "S [R U R' U'] [R' F R f']",
      "L U F' U' L' U L F L'",
      "R U B' U' R' U R B R'",
    ] },
  { id: 'OLL 33', shape: 'T', chance: 4, look: 'T, stem on the left, no headlights.',
    idea: 'The second half of the Y perm. The front-right pair comes out and goes back another way.',
    algs: [
      "[R U R' U'] [R' F R F']",
      "F R U' R' U R U R' F'",
    ] },
  { id: 'OLL 34', shape: 'C', chance: 4, look: 'C, open at the front, no bar.',
    algs: [
      "[R U R'] [R' U' R'] F [R U R U'] F'",
      "f R f' U' r' U' R U M'",
      "R U R' U' B' R' F R F' B",
    ] },
  { id: 'OLL 35', shape: 'Fish', chance: 4, look: 'Fish, square front-right, yellow on every side.',
    algs: [
      "[R U2 R'] [R' F R F'] [R U2 R']",
      "L' U2 L2 F' L' F L' U2 L",
    ] },
  { id: 'OLL 36', shape: 'W', chance: 4, look: 'W, back-left to front-right, no yellow on the right side.',
    idea: 'OLL 38 with the left hand.',
    algs: [
      "[L' U' L U'] [L' U L U] [L F' L' F]",
      "R' F' U' F2 U R U' R' F' R",
      "R U R' F' R U R' U' R' F R U' R' F R F'",
    ] },
  { id: 'OLL 37', shape: 'Fish', chance: 4, look: 'Fish, two yellows each on the front and right sides.',
    idea: 'The first half of the Y perm.',
    algs: [
      "F [R U' R' U'] [R U R'] F'",
      "F R' F' R U R U' R'",
    ] },
  { id: 'OLL 38', shape: 'W', chance: 4, look: 'W, back-right to front-left, no yellow on the left side.',
    algs: [
      "[R U R' U] [R U' R' U'] [R' F R F']",
      "F R U' R' S U' R U R' f'",
    ] },
  { id: 'OLL 39', shape: 'Big lightning', chance: 4, look: 'Big lightning, front-left to back-right, no yellow on the left side.',
    idea: 'OLL 40 with the left hand.',
    algs: [
      "[L F' L'] [U' L U] [F U' L']",
      "R U R' F' U' F U R U2 R'",
      "f' r U r' U' r' F r S",
    ] },
  { id: 'OLL 40', shape: 'Big lightning', chance: 4, look: 'Big lightning, back-left to front-right, no yellow on the right side.',
    idea: "The line move between R' and U R.",
    algs: [
      "R' F [R U R' U'] F' U R",
      "f R' F' R U R U' R' S'",
    ] },
  { id: 'OLL 41', shape: 'Awkward', chance: 4, look: 'L, back and left, two yellow corners in front, headlights at the back.',
    idea: 'Sune, then the line move.',
    algs: [
      "[R U R' U R U2 R'] F [R U R' U'] F'",
      "R U' R' U2 R U y R U' R' U' F'",
    ] },
  { id: 'OLL 42', shape: 'Awkward', chance: 4, look: 'L, front and left, two yellow corners at the back, headlights in front.',
    idea: 'Back Sune, then the line move.',
    algs: [
      "[R' U' R U' R' U2 R] F [R U R' U'] F'",
      "F S' R U R' U' F' U S",
    ] },
  { id: 'OLL 43', shape: 'P', chance: 4, look: 'P, bar in front, no yellow on the left side.',
    algs: [
      "R' U' [F' U F] R",
      "f' L' U' L U f",
      "F' U' L' U L F",
    ] },
  { id: 'OLL 44', shape: 'P', chance: 4, look: 'P, bar on the left, no yellow on the front side.',
    idea: 'The L move on its own.',
    algs: [
      "f [R U R' U'] f'",
      "F U R U' R' F'",
    ] },
  { id: 'OLL 45', shape: 'T', chance: 4, look: 'T, headlights on the left.',
    idea: 'The line move on its own.',
    algs: [
      "F [R U R' U'] F'",
      "F' L' U' L U F",
      "R' F' U' F U R",
    ] },
  { id: 'OLL 46', shape: 'C', chance: 4, look: 'C, bar on the right.',
    algs: [
      "R' U' [R' F R F'] U R",
      "L U L F' L' F U' L'",
    ] },
  { id: 'OLL 47', shape: 'Small L', chance: 4, look: 'Small L, back and right, headlights on the right, no bar.',
    idea: 'OLL 46 with two sledgehammers.',
    algs: [
      "R' U' [R' F R F'] [R' F R F'] U R",
      "F' L' U' L U L' U' L U F",
    ] },
  { id: 'OLL 48', shape: 'Small L', chance: 4, look: 'Small L, back and left, headlights on the left, no bar.',
    idea: 'The line move with two sexy moves.',
    algs: [
      "F [R U R' U'] [R U R' U'] F'",
      "f U R U' R' U R U' R' f'",
    ] },
  { id: 'OLL 49', shape: 'Small L', chance: 4, look: 'Small L, back and right, bar on the left, no yellow on the right side.',
    idea: 'OLL 50 with every turn the other way.',
    algs: [
      "r U' r2 U r2 U r2 U' r",
      "R B' R2 F R2 B R2 F' R",
    ] },
  { id: 'OLL 50', shape: 'Small L', chance: 4, look: 'Small L, front and right, bar on the left, no yellow on the right side.',
    idea: 'Reads the same from both ends.',
    algs: [
      "r' U r2 U' r2 U' r2 U r'",
      "R' F R2 B' R2 F' R2 B R'",
    ] },
  { id: 'OLL 51', shape: 'Line', chance: 4, look: 'Line left to right, headlights on the left only.',
    idea: 'The L move with two sexy moves.',
    algs: [
      "f [R U R' U'] [R U R' U'] f'",
      "F U R U' R' U R U' R' F'",
    ] },
  { id: 'OLL 52', shape: 'Line', chance: 4, look: 'Line front to back, one bar, on the left.',
    idea: "R' brings the back-right pair up top. The last R drops it back in.",
    algs: [
      "R' [F' U' F] U' [R U R'] U R",
      "R U R' U R U' B U' B' R'",
    ] },
  { id: 'OLL 53', shape: 'Small L', chance: 4, look: 'Small L, front and right, bar on the left, headlights on the right.',
    idea: 'OLL 54 with every turn the other way.',
    algs: [
      "[r' U' R U'] [R' U R U'] [R' U2 r]",
      "l' U' L U' L' U L U' L' U2 l",
      "r' U2 R U R' U' R U R' U r",
    ] },
  { id: 'OLL 54', shape: 'Small L', chance: 4, look: 'Small L, back and right, bar on the left, headlights on the right.',
    idea: 'H corners with r at both ends, so edges flip too.',
    algs: [
      "[r U R' U] [R U' R' U] [R U2 r']",
      "r U2 R' U' R U R' U' R U' r'",
    ] },
  { id: 'OLL 55', shape: 'Line', chance: 2, look: 'Line front to back, bars on the left and right.',
    idea: 'Both right pairs come out. The front-right one goes back first.',
    algs: [
      "[R U2 R'] [R' U' R U' R'] U2 [F R F']",
      "R' F R U R U' R2 F' R2 U' R' U R U R'",
    ] },
  { id: 'OLL 56', shape: 'Line', chance: 2, look: 'Line left to right, headlights at both ends.',
    idea: 'The line move, then T corners. Don’t stop between them.',
    algs: [
      "F [R U R' U'] F' [r U R' U'] [r' F R F']",
      "r U r' U R U' R' U R U' R' r U' r'",
      "F R U R' U' R F' r U R' U' r'",
    ] },
  { id: 'OLL 57', shape: 'Two edges', chance: 2, look: 'All yellow but the front and back edges.',
    idea: 'Sexy move, middle out, undo the sexy move, middle back.',
    algs: [
      "[R U R' U'] M' [U R U' r']",
      "S R' F R S' R' F' R",
    ] },
];

const PLL_ROWS: Row[] = [
  { id: 'Aa', shape: 'Corners', chance: 4, look: 'Headlights at the back, two blocks meeting front-left.',
    idea: 'Same trick as Headlights: one corner out, the next one over, the first one back.',
    algs: [
      "x [R' U R'] D2 [R U' R'] D2 R2 x'",
      "R' F R' B2 R F' R' B2 R2",
      "x' R2 D2 R' U' R D2 R' U R' x",
    ] },
  { id: 'Ab', shape: 'Corners', chance: 4, look: 'Headlights on the right, two blocks meeting front-left.',
    idea: 'Same trick as Headlights: one corner out, the next one over, the first one back.',
    algs: [
      "x R2 D2 [R U R'] D2 [R U' R] x'",
      "R2 B2 R F R' B2 R F' R",
      "x' R U' R D2 R' U R D2 R2 x",
    ] },
  { id: 'E', shape: 'Across', chance: 2, look: 'No blocks or headlights. The front’s corner colours are on the left and right edges.',
    idea: "The trick in Aa twice: with R U' R' first, then with R U R'.",
    algs: [
      "x' [R U' R'] D [R U R'] D' [R U R'] D [R U' R'] D' x",
      "R' U' R' D' R U' R' D R U R' D' R U R' D R2",
    ] },
  { id: 'F', shape: 'Bar', chance: 4, look: 'Bar on the left, nothing else matches.',
    idea: "R' U' F' first, then the T perm, then undo the start.",
    algs: [
      "R' U' F' [R U R' U'] [R' F R2 U' R' U'] [R U R'] U R",
      "R' U R U' R2 F' U' F U R F R' F' R2",
    ] },
  { id: 'Ga', shape: 'G', chance: 4, look: 'Headlights on the left, one block in front, away from them.',
    idea: 'Gc with every turn the other way.',
    algs: [
      "[R2 U R' U] [R' U' R U'] R2 D U' [R' U R] D'",
      "R2 u R' U R' U' R u' R2 y' R' U R",
    ] },
  { id: 'Gb', shape: 'G', chance: 4, look: 'Headlights on the left, one block on the right, at the far end.',
    idea: 'Ga backwards.',
    algs: [
      "[R' U' R] U D' [R2 U R' U] [R U' R U'] R2 D",
      "R' U' R y R2 u R' U R U' R u' R2",
    ] },
  { id: 'Gc', shape: 'G', chance: 4, look: 'Headlights on the left, one block at the back, away from them.',
    algs: [
      "[R2 U' R U'] [R U R' U] R2 D' U [R U' R'] D",
      "R2 F2 R U2 R U2 R' F R U R' U' R' F R2",
      "R2 u' R U' R U R' u R2 y R U' R'",
    ] },
  { id: 'Gd', shape: 'G', chance: 4, look: 'Headlights on the left, one block on the right, near you.',
    idea: 'Gc backwards.',
    algs: [
      "[R U R'] U' D [R2 U' R U'] [R' U R' U] R2 D'",
      "R U R' y' R2 u' R U' R' U R' u R2",
    ] },
  { id: 'H', shape: 'Edges', chance: 1, look: 'Headlights on every side, opposite colour between.',
    idea: 'M2 takes two edges down, the top turns, M2 brings them back.',
    algs: [
      'M2 U M2 U2 M2 U M2',
      "M2 U' M2 U2 M2 U' M2",
    ] },
  { id: 'Ja', shape: 'Bar', chance: 4, look: 'Bar on the left, block in front touching it.',
    algs: [
      "x R2 [F R F' R] U2 [r' U r] U2 x'",
      "R' U L' U2 R U' R' U2 R L",
      "L' U' L F L' U' L U L F' L2 U L",
    ] },
  { id: 'Jb', shape: 'Bar', chance: 4, look: 'Bar on the left, block in front away from it.',
    idea: 'T perm with its last four turns moved to the front.',
    algs: [
      "[R U R' F'] [R U R' U'] [R' F R2 U' R']",
      "R U2 R' U' R U2 L' U R' U' L",
    ] },
  { id: 'Na', shape: 'Across', chance: 1, look: 'A block on every side, at the right end.',
    idea: "R U R' U first, then Jb and U', then undo the start.",
    algs: [
      "[R U R' U] [R U R' F'] [R U R' U'] [R' F R2 U' R'] U2 [R U' R']",
      "F' R U R' U' R' F R2 F U' R' U' R U F' R'",
    ] },
  { id: 'Nb', shape: 'Across', chance: 1, look: 'A block on every side, at the left end.',
    algs: [
      "[R' U R] U' [R' F' U' F] [R U R'] [F R' F' R] U' R",
      "r' D' F r U' r' F' D r2 U r' U' r' F r F'",
    ] },
  { id: 'Ra', shape: 'One block', chance: 4, look: 'Headlights on the left, one block in front, touching them.',
    algs: [
      "[R U' R' U'] [R U R] D [R' U' R] D' [R' U2 R']",
      "R U R' F' R U2 R' U2 R' F R U R U2 R'",
    ] },
  { id: 'Rb', shape: 'One block', chance: 4, look: 'Headlights in front, one block on the left, touching them.',
    algs: [
      "[R' U2 R] U2 R' F [R U R' U'] R' F' R2",
      "R2 F R U R U' R' F' R U2 R' U2 R",
    ] },
  { id: 'T', shape: 'Two blocks', chance: 4, look: 'Headlights on the left, blocks touching them in front and at the back.',
    idea: 'The sexy move takes the front-right pair out, the rest puts it back.',
    algs: [
      "[R U R' U'] [R' F R2 U' R' U'] [R U R' F']",
      "R U R' U' R' F R2 U' R' U F' L' U L",
      "R2 U R2 U' R2 U' D R2 U' R2 U R2 D'",
    ] },
  { id: 'Ua', shape: 'Edges', chance: 4, look: 'Bar at the back, headlights in front. The front edge belongs on the right.',
    idea: "The front edge goes right, so U both times. If it goes left, U'.",
    algs: [
      "M2 U M U2 M' U M2",
      "R U' R U R U R U' R' U' R2",
      "R2 U' R' U' R U R U R U' R",
      "R U R' U R' U' R2 U' R' U R' U R",
    ] },
  { id: 'Ub', shape: 'Edges', chance: 4, look: 'Bar at the back, headlights in front. The front edge belongs on the left.',
    idea: "The front edge goes left, so U' both times. If it goes right, U.",
    algs: [
      "M2 U' M U2 M' U' M2",
      "R2 U R U R' U' R' U' R' U R'",
      "R' U R' U' R' U' R' U R U R2",
    ] },
  { id: 'V', shape: 'Across', chance: 4, look: 'No headlights, two blocks meeting front-left.',
    algs: [
      "[R' U R' U'] y [R' F' R2] [U' R' U R'] F R F",
      "R' U R U' R' f' U' R U2 R' U' R U' R' f R",
      "R U' R U R' D R D' R U' D R2 U R2 D' R2",
    ] },
  { id: 'Y', shape: 'Across', chance: 4, look: 'No headlights, blocks in front and on the right that don’t touch.',
    idea: "Two halves. The first ends at F'.",
    algs: [
      "F [R U' R' U'] [R U R'] F' [R U R' U'] [R' F R F']",
      "F R' F R2 U' R' U' R U R' F' R U R' U' F'",
    ] },
  { id: 'Z', shape: 'Edges', chance: 2, look: 'Headlights on every side, front and right edges swapped.',
    idea: "The front edge goes right, so U both times. If it goes left, U'.",
    algs: [
      "M2 U M2 U M' U2 M2 U2 M'",
      "M2 U' M2 U' M' U2 M2 U2 M'",
      "M' U' M2 U' M2 U' M' U2 M2",
      "M' U M2 U M2 U M' U2 M2",
    ] },
];

const turnsFrom = (alg: Written) => FRONTS.map((hold) => signature(turnsOf(alg, hold)));
/** Marks the algorithms that only hold the cube another way for the same turns. */
const markGrips = (list: Written[]): Alg[] => list.map((alg, n) => {
  const [turns] = turnsFrom(alg);
  return { ...alg, sameTurns: list.slice(0, n).some((earlier) => turnsFrom(earlier).includes(turns)) };
});

const build = (rows: Row[], step: Case['step'], outOf: Case['outOf']): Case[] =>
  rows.map((row) => ({ ...row, name: row.name ?? row.id, step, outOf, algs: markGrips(row.algs.map(readChunks)) }));

export const OLL: readonly Case[] = build(OLL_ROWS, 'oll', 216);
export const PLL: readonly Case[] = build(PLL_ROWS, 'pll', 72);
export const CASES: readonly Case[] = [...PLL, ...OLL];

const BY_ID = new Map(CASES.map((c) => [c.id, c]));
export const caseOf = (id: CaseId): Case => BY_ID.get(id)!;

/** Works something out about a case once, the first time it's asked for. */
export function perCase<T>(work: (c: Case) => T): (c: Case) => T {
  const done = new Map<CaseId, T>();
  return (c) => {
    if (!done.has(c.id)) done.set(c.id, work(c));
    return done.get(c.id)!;
  };
}

/** What a 2-look last layer needs. The two moves for the edges are named after what they solve. */
export const LINE_MOVE: CaseId = 'OLL 45';
export const L_MOVE: CaseId = 'OLL 44';
export const DOT_MOVE: CaseId = 'OLL 2';
export const TWO_LOOK_OLL: readonly CaseId[] = [
  LINE_MOVE, L_MOVE, DOT_MOVE, 'OLL 27', 'OLL 26', 'OLL 23', 'OLL 24', 'OLL 25', 'OLL 22', 'OLL 21',
];
export const TWO_LOOK_PLL: readonly CaseId[] = ['T', 'Ua', 'Ub', 'Y', 'Z', 'H'];

/** What an `idea` calls the cases it leans on. A single letter would be mistaken for a turn, so those say "perm". */
const CALLED = new Map<string, CaseId>([
  ...CASES.filter((c) => c.id.length > 1).map((c): [string, CaseId] => [c.name, c.id]),
  ['T perm', 'T'], ['Y perm', 'Y'], ['line move', LINE_MOVE], ['L move', L_MOVE],
]);
const CALL = new RegExp(`(?<![Bb]ack )\\b(?:${[...CALLED.keys()].join('|')})(?![\\w'-])`, 'g');

/** The cases a case's `idea` mentions, so their pictures can go with it. */
export const mentions = perCase((c): readonly CaseId[] =>
  [...new Set([...(c.idea ?? '').matchAll(CALL)].map(([name]) => CALLED.get(name)!))].filter((id) => id !== c.id));
