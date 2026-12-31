import { type Alg, type Written, readChunks, turnsOf } from './algs';
import { HANDLES } from './handles';
import { FRONTS } from './top';
import { signature } from './turns';

export type OllId = `OLL ${number}`;
export type PllId = 'Aa' | 'Ab' | 'E' | 'F' | 'Ga' | 'Gb' | 'Gc' | 'Gd' | 'H' | 'Ja' | 'Jb' | 'Na' | 'Nb' | 'Ra' | 'Rb'
  | 'T' | 'Ua' | 'Ub' | 'V' | 'Y' | 'Z';
export type CaseId = OllId | PllId;

export interface Case {
  id: CaseId;
  /** What to call it: its usual name if it has one, such as Sune, otherwise its shape. */
  name: string;
  step: 'oll' | 'pll';
  /** What the yellow stickers look like, or what kind of PLL it is. */
  shape: string;
  /** How often it comes up: `chance` times in `outOf`. The rest are skips. */
  chance: number;
  outOf: 216 | 72;
  /** What to look for, held ready for the first algorithm. */
  look: string;
  /**
   * The stickers that decide it, held the same way. For a PLL each side with its stickers from the left: "L13 F12".
   * For an OLL with all four edges the corners, by the place they're at. Left out where the whole top decides.
   */
  tells?: string;
  /** What the first algorithm is like, in one breath. */
  idea: string;
  /** For a right-hander, the one to learn first. */
  algs: readonly Alg[];
}

interface Row extends Omit<Case, 'name' | 'step' | 'outOf' | 'idea' | 'algs'> { name?: string; algs: string[] }

/*
 * `look` only says what the usual view shows: the top, the front and the right side. Two short parts at most.
 * OLL: first the shape on top and where its corner or square is. Where only corners are named, all four edges are
 * yellow. Then the yellows on the front, or on the right side where that says more: "one on the left", "two on the
 * right", "middle only", blank, a bar (three), or headlights (two without the middle).
 * PLL: headlights are two corners that match without the edge, a block is a corner that matches the edge
 * beside it, and a bar is all three.
 * [ ] marks the chunks of an algorithm.
 */

const OLL_ROWS: Row[] = [
  { id: 'OLL 1', shape: 'Dot', chance: 2, look: 'Dot. Front: middle only, bar on the right.',
    algs: [
      "[R U2 R'] [R' F R F'] U2 [R' F R F']",
      "R U' R2 D' r U' r' D R2 U R'",
    ] },
  { id: 'OLL 2', shape: 'Dot', chance: 4, look: 'Dot. Front: two on the right.',
    algs: [
      "F R U R' U' F' f R U R' U' f'",
      "F [R U R' U'] S [R U R' U'] f'",
      "r U r' U2 R U2 R' U2 r U' r'",
    ] },
  { id: 'OLL 3', shape: 'Dot', chance: 4, look: 'Dot, one corner front-right. Front: middle only.',
    algs: [
      "f [R U R' U'] f' U' F [R U R' U'] F'",
      "r' R2 U R' U r U2 r' U M'",
    ] },
  { id: 'OLL 4', shape: 'Dot', chance: 4, look: 'Dot, one corner back-right. Front: two on the left.',
    algs: [
      "f [R U R' U'] f' U F [R U R' U'] F'",
      "M U' r U2 r' U' R U' R' M'",
    ] },
  { id: 'OLL 5', shape: 'Square', chance: 4, look: 'Square front-right. Front blank.',
    algs: [
      "r' U2 R U R' U r",
      "R' F2 L F L' F R",
    ] },
  { id: 'OLL 6', name: 'Fat Antisune', shape: 'Square', chance: 4, look: 'Square back-right. Front: two on the left.',
    algs: [
      "r U2 R' U' R U' r'",
      "L F2 R' F' R F' L'",
    ] },
  { id: 'OLL 7', name: 'Fat Sune', shape: 'Small lightning', chance: 4, look: 'Small lightning, corner front-left. Front: two on the right.',
    algs: [
      "r U R' U R U2 r'",
      "F R' F' R U2 R U2 R'",
    ] },
  { id: 'OLL 8', shape: 'Small lightning', chance: 4, look: 'Small lightning, corner back-left. Front: one on the left.',
    algs: [
      "r' U' R U' R' U2 r",
      "R U2 R' U2 R' F R F'",
    ] },
  { id: 'OLL 9', shape: 'Small fish', chance: 4, look: 'Small fish, corner front-right. Front: two on the left.',
    algs: [
      "[R U R' U'] [R' F R] [R U R' U'] F'",
      "R U2 R' U' S' R U' R' S",
    ] },
  { id: 'OLL 10', shape: 'Small fish', chance: 4, look: 'Small fish, corner back-right. Front: one on the right.',
    algs: [
      "[R U R' U] [R' F R F'] [R U2 R']",
      "F U F' R' F R U' R' F' R",
    ] },
  { id: 'OLL 11', shape: 'Small lightning', chance: 4, look: 'Small lightning, corner front-left. Front: one on the right.',
    algs: [
      "M [R U R' U R U2 R'] U M'",
      "r U R' U R' F R F' R U2 r'",
    ] },
  { id: 'OLL 12', shape: 'Small lightning', chance: 4, look: 'Small lightning, corner back-left. Front: two on the left.',
    algs: [
      "M' [R' U' R U' R' U2 R] U' M",
      "F R U R' U' F' U F R U R' U' F'",
    ] },
  { id: 'OLL 13', shape: 'Line and corner', chance: 4, look: 'Line, corner front-left. Front: two on the right.',
    algs: [
      "F [U R U' R'] [R' F' R] [U R U' R']",
      "F U R U2 R' U' R U R' F'",
      "r U' r' U' r U r' F' U F",
    ] },
  { id: 'OLL 14', shape: 'Line and corner', chance: 4, look: 'Line, corner front-right. Front: two on the left.',
    algs: [
      "[R' F R] U [R' F' R] [F U' F']",
      "R' F R U R' F' R y' R U' R'",
    ] },
  { id: 'OLL 15', shape: 'Line and corner', chance: 4, look: 'Line, corner front-right. Front: middle only.',
    algs: [
      "[r' U' r] [R' U' R] U [r' U r]",
      "l' U' l L' U' L U l' U l",
      "R' F' R L' U' L U R' F R",
    ] },
  { id: 'OLL 16', shape: 'Line and corner', chance: 4, look: 'Line, corner back-right. Front: two on the left.',
    algs: [
      "[r U r'] [R U R' U'] [r U' r']",
      "L F L' R U R' U' L F' L'",
    ] },
  { id: 'OLL 17', shape: 'Dot', chance: 4, look: 'Dot, corners front-right and back-left. Front: middle only.',
    algs: [
      "[R U R' U] [R' F R F'] U2 [R' F R F']",
      "F R' F' R2 r' U R U' R' U' M'",
    ] },
  { id: 'OLL 18', shape: 'Dot', chance: 4, look: 'Dot, two corners at the back. Front: bar.',
    algs: [
      "[r U R' U R U2 r'] [r' U' R U' R' U2 r]",
      "R U2 R2 F R F' U2 M' U R U' r'",
    ] },
  { id: 'OLL 19', shape: 'Dot', chance: 4, look: 'Dot, two corners at the back. Front: middle only.',
    algs: [
      "M U [R U R' U'] M' [R' F R F']",
      "r' U2 R U R' U r2 U2 R' U' R U' r'",
      "S' R U R' S U' R' F R F'",
    ] },
  { id: 'OLL 20', shape: 'Dot', chance: 1, look: 'Dot, all four corners.',
    algs: [
      "[r U R' U'] M2 [U R U' R'] U' M'",
      "M U R U R' U' M2 U R U' r'",
    ] },
  { id: 'OLL 21', name: 'H corners', shape: 'Cross', chance: 2, look: 'No corners. Front blank, headlights on the right.', tells: 'front-right back-right',
    algs: [
      "[R U R' U] [R U' R' U] [R U2 R']",
      "R U2 R' U' R U R' U' R U' R'",
      "F R U R' U' R U R' U' R U R' U' F'",
    ] },
  { id: 'OLL 22', name: 'Pi', shape: 'Cross', chance: 4, look: 'No corners. Front: one on the right.', tells: 'front-right',
    algs: [
      "R U2 R2 U' R2 U' R2 U2 R",
      "f R U R' U' f' F R U R' U' F'",
    ] },
  { id: 'OLL 23', name: 'Headlights', shape: 'Cross', chance: 4, look: 'Two corners at the back. Headlights in front.', tells: 'front-left front-right',
    algs: [
      "[R2 D R'] U2 [R D' R'] U2 R'",
      "R2 D' R U2 R' D R U2 R",
    ] },
  { id: 'OLL 24', name: 'T corners', shape: 'Cross', chance: 4, look: 'Two corners on the right. Front: one on the left.', tells: 'front-right back-right front-left',
    algs: [
      "[r U R' U'] [r' F R F']",
      "x' R U R' D R U' R' D' x",
    ] },
  { id: 'OLL 25', name: 'Bowtie', shape: 'Cross', chance: 4, look: 'Two corners, across. Front: one on the right.', tells: 'front-left back-right front-right',
    algs: [
      "F' [r U R' U'] [r' F R]",
      "F R' F' r U R U' r'",
      "x' R U' R' D R U R' D' x",
    ] },
  { id: 'OLL 26', name: 'Antisune', shape: 'Cross', chance: 4, look: 'One corner, back-right. Front: one on the left.', tells: 'back-right front-left',
    algs: [
      "R U2 R' U' R U' R'",
      "R' U' R U' R' U2 R",
      "L' U' L U' L' U2 L",
    ] },
  { id: 'OLL 27', name: 'Sune', shape: 'Cross', chance: 4, look: 'One corner, front-left. Front: one on the right.', tells: 'front-left front-right',
    algs: [
      "R U R' U R U2 R'",
      "R' U2 R U R' U R",
      "L' U2 L U L' U L",
    ] },
  { id: 'OLL 28', shape: 'Two edges', chance: 4, look: 'All but the front and right edges.',
    algs: [
      "[r U R' U'] M [U R U' R']",
      "R' F R S R' F' R S'",
      "M' U' M U2 M' U' M",
    ] },
  { id: 'OLL 29', shape: 'L and corners', chance: 4, look: 'L back and left, corners on the right. Front: two on the left.',
    algs: [
      "[R U R' U'] [R U' R'] [F' U' F] [R U R']",
      "r2 D' r U r' D r2 U' r' U' r",
      "S' R U R' U' R' F R F' U S",
    ] },
  { id: 'OLL 30', shape: 'L and corners', chance: 4, look: 'L back and left, corners in front. Right side: two.',
    algs: [
      "F R' F R2 [U' R' U' R] U R' F2",
      "r' D' r U' r' D r2 U' r' U r U r'",
      "F U R U2 R' U' R U2 R' U' F'",
    ] },
  { id: 'OLL 31', shape: 'P', chance: 4, look: 'P, square back-right. Front: two on the left.',
    algs: [
      "R' U' F [U R U' R'] F' R",
      "S' L' U' L U L F' L' f",
    ] },
  { id: 'OLL 32', shape: 'P', chance: 4, look: 'P, square front-right. Front: one on the left.',
    algs: [
      "S [R U R' U'] [R' F R f']",
      "L U F' U' L' U L F L'",
      "R U B' U' R' U R B R'",
    ] },
  { id: 'OLL 33', shape: 'T', chance: 4, look: 'T, stem left. Front: two on the left.',
    algs: [
      "[R U R' U'] [R' F R F']",
      "F R U' R' U R U R' F'",
    ] },
  { id: 'OLL 34', shape: 'C', chance: 4, look: 'C, open in front. Right side: one, at the back.',
    algs: [
      "[R U R'] [R' U' R'] F [R U R U'] F'",
      "f R f' U' r' U' R U M'",
      "R U R' U' B' R' F R F' B",
    ] },
  { id: 'OLL 35', shape: 'Fish', chance: 4, look: 'Fish, square front-right. Front: one on the left.',
    algs: [
      "[R U2 R'] [R' F R F'] [R U2 R']",
      "L' U2 L2 F' L' F L' U2 L",
    ] },
  { id: 'OLL 36', shape: 'W', chance: 4, look: 'W, back-left to front-right. Front: middle only.',
    algs: [
      "[L' U' L U'] [L' U L U] [L F' L' F]",
      "R' F' U' F2 U R U' R' F' R",
      "R U R' F' R U R' U' R' F R U' R' F R F'",
    ] },
  { id: 'OLL 37', shape: 'Fish', chance: 4, look: 'Fish, square back-left. Front: two on the left.',
    algs: [
      "F [R U' R' U'] [R U R'] F'",
      "F R' F' R U R U' R'",
    ] },
  { id: 'OLL 38', shape: 'W', chance: 4, look: 'W, back-right to front-left. Front: middle only.',
    algs: [
      "[R U R' U] [R U' R' U'] [R' F R F']",
      "F R U' R' S U' R U R' f'",
    ] },
  { id: 'OLL 39', shape: 'Big lightning', chance: 4, look: 'Big lightning, front-left to back-right. Front: middle only.',
    algs: [
      "[L F' L'] [U' L U] [F U' L']",
      "R U R' F' U' F U R U2 R'",
      "f' r U r' U' r' F r S",
    ] },
  { id: 'OLL 40', shape: 'Big lightning', chance: 4, look: 'Big lightning, back-left to front-right. Front: middle only.',
    algs: [
      "R' F [R U R' U'] F' U R",
      "f R' F' R U R U' R' S'",
    ] },
  { id: 'OLL 41', shape: 'L and corners', chance: 4, look: 'L back and left, corners in front. Right side: middle only.',
    algs: [
      "[R U R' U R U2 R'] F [R U R' U'] F'",
      "R U' R' U2 R U y R U' R' U' F'",
    ] },
  { id: 'OLL 42', shape: 'L and corners', chance: 4, look: 'L front and left, corners at the back. Headlights in front.',
    algs: [
      "[R' U' R U' R' U2 R] F [R U R' U'] F'",
      "F S' R U R' U' F' U S",
    ] },
  { id: 'OLL 43', shape: 'P', chance: 4, look: 'P, square back-left. Front: bar.',
    algs: [
      "R' U' [F' U F] R",
      "f' L' U' L U f",
      "F' U' L' U L F",
    ] },
  { id: 'OLL 44', shape: 'P', chance: 4, look: 'P, three along the right. Front blank.',
    algs: [
      "f [R U R' U'] f'",
      "F U R U' R' F'",
    ] },
  { id: 'OLL 45', shape: 'T', chance: 4, look: 'T, stem left. Front: middle only.',
    algs: [
      "F [R U R' U'] F'",
      "F' L' U' L U F",
      "R' F' U' F U R",
    ] },
  { id: 'OLL 46', shape: 'C', chance: 4, look: 'C, open on the left. Front blank.',
    algs: [
      "R' U' [R' F R F'] U R",
      "L U L F' L' F U' L'",
    ] },
  { id: 'OLL 47', shape: 'Small L', chance: 4, look: 'Small L, back and right. Front: two on the left.',
    algs: [
      "R' U' [R' F R F'] [R' F R F'] U R",
      "F' L' U' L U L' U' L U F",
    ] },
  { id: 'OLL 48', shape: 'Small L', chance: 4, look: 'Small L, back and left. Front: two on the right.',
    algs: [
      "F [R U R' U'] [R U R' U'] F'",
      "f U R U' R' U R U' R' f'",
    ] },
  { id: 'OLL 49', shape: 'Small L', chance: 4, look: 'Small L, back and right. Front: two on the right.',
    algs: [
      "r U' r2 U r2 U r2 U' r",
      "R B' R2 F R2 B R2 F' R",
    ] },
  { id: 'OLL 50', shape: 'Small L', chance: 4, look: 'Small L, front and right. Front: one on the right.',
    algs: [
      "r' U r2 U' r2 U' r2 U r'",
      "R' F R2 B' R2 F' R2 B R'",
    ] },
  { id: 'OLL 51', shape: 'Line', chance: 4, look: 'Line left to right. Front: two on the right.',
    algs: [
      "f [R U R' U'] [R U R' U'] f'",
      "F U R U' R' U R U' R' F'",
    ] },
  { id: 'OLL 52', shape: 'Line', chance: 4, look: 'Line front to back. Front: one on the right.',
    algs: [
      "R' [F' U' F] U' [R U R'] U R",
      "R U R' U R U' B U' B' R'",
    ] },
  { id: 'OLL 53', shape: 'Small L', chance: 4, look: 'Small L, front and right. Front blank, headlights on the right.',
    algs: [
      "[r' U' R U'] [R' U R U'] [R' U2 r]",
      "l' U' L U' L' U L U' L' U2 l",
      "r' U2 R U R' U' R U R' U r",
    ] },
  { id: 'OLL 54', shape: 'Small L', chance: 4, look: 'Small L, back and right. Front: middle only, headlights on the right.',
    algs: [
      "[r U R' U] [R U' R' U] [R U2 r']",
      "r U2 R' U' R U R' U' R U' r'",
    ] },
  { id: 'OLL 55', shape: 'Line', chance: 2, look: 'Line front to back. Front blank, bar on the right.',
    algs: [
      "[R U2 R'] [R' U' R U' R'] U2 [F R F']",
      "R' F R U R U' R2 F' R2 U' R' U R U R'",
    ] },
  { id: 'OLL 56', shape: 'Line', chance: 2, look: 'Line left to right. Front: middle only, headlights on the right.',
    algs: [
      "F [R U R' U'] F' [r U R' U'] [r' F R F']",
      "r U r' U R U' R' U R U' R' r U' r'",
      "F R U R' U' R F' r U R' U' r'",
    ] },
  { id: 'OLL 57', shape: 'Two edges', chance: 2, look: 'All but the front and back edges.',
    algs: [
      "[R U R' U'] M' [U R U' r']",
      "S R' F R S' R' F' R",
    ] },
];

const PLL_ROWS: Row[] = [
  { id: 'Aa', shape: 'Corners', chance: 4, look: 'Two blocks meet front-left. Headlights at the back.', tells: 'L123 F123 B13',
    algs: [
      "x [R' U R'] D2 [R U' R'] D2 R2 x'",
      "R' F R' B2 R F' R' B2 R2",
      "x' R2 D2 R' U' R D2 R' U R' x",
    ] },
  { id: 'Ab', shape: 'Corners', chance: 4, look: 'Two blocks meet front-left. Headlights on the right.', tells: 'L123 F123 R13',
    algs: [
      "x R2 D2 [R U R'] D2 [R U' R] x'",
      "R2 B2 R F R' B2 R F' R",
      "x' R U' R D2 R' U R D2 R2 x",
    ] },
  { id: 'E', shape: 'Across', chance: 2, look: 'Nothing matches. The front’s left sticker matches the left edge.', tells: 'F1 L2',
    algs: [
      "x' [R U' R'] D [R U R'] D' [R U R'] D [R U' R'] D' x",
      "R' U' R' D' R U' R' D R U R' D' R U R' D R2",
    ] },
  { id: 'F', shape: 'Bar', chance: 4, look: 'Bar on the left. Nothing else matches.', tells: 'L123',
    algs: [
      "R' U' F' [R U R' U'] [R' F R2 U' R' U'] [R U R'] U R",
      "R' U R U' R2 F' U' F U R F R' F' R2",
    ] },
  { id: 'Ga', shape: 'G', chance: 4, look: 'Headlights on the left. One block, in front, not touching.', tells: 'L13 F23',
    algs: [
      "[R2 U R' U] [R' U' R U'] R2 D U' [R' U R] D'",
      "R2 u R' U R' U' R u' R2 y' R' U R",
    ] },
  { id: 'Gb', shape: 'G', chance: 4, look: 'Headlights on the left. One block, on the right, far end.', tells: 'L13 R23',
    algs: [
      "[R' U' R] U D' [R2 U R' U] [R U' R U'] R2 D",
      "R' U' R y R2 u R' U R U' R u' R2",
    ] },
  { id: 'Gc', shape: 'G', chance: 4, look: 'Headlights on the left. One block, at the back, not touching.', tells: 'L13 B12',
    algs: [
      "[R2 U' R U'] [R U R' U] R2 D' U [R U' R'] D",
      "R2 F2 R U2 R U2 R' F R U R' U' R' F R2",
      "R2 u' R U' R U R' u R2 y R U' R'",
    ] },
  { id: 'Gd', shape: 'G', chance: 4, look: 'Headlights on the left. One block, on the right, near you.', tells: 'L13 R12',
    algs: [
      "[R U R'] U' D [R2 U' R U'] [R' U R' U] R2 D'",
      "R U R' y' R2 u' R U' R' U R' u R2",
    ] },
  { id: 'H', shape: 'Edges', chance: 1, look: 'Headlights all around, opposite color between.', tells: 'F123 R123 B123 L123',
    algs: [
      'M2 U M2 U2 M2 U M2',
      "M2 U' M2 U2 M2 U' M2",
    ] },
  { id: 'Ja', shape: 'Bar', chance: 4, look: 'Bar on the left. The front block touches it.', tells: 'L123 F12',
    algs: [
      "x R2 [F R F' R] U2 [r' U r] U2 x'",
      "R' U L' U2 R U' R' U2 R L",
      "L' U' L F L' U' L U L F' L2 U L",
    ] },
  { id: 'Jb', shape: 'Bar', chance: 4, look: 'Bar on the left. The front block doesn’t touch it.', tells: 'L123 F23',
    algs: [
      "[R U R' F'] [R U R' U'] [R' F R2 U' R']",
      "R U2 R' U' R U2 L' U R' U' L",
    ] },
  { id: 'Na', shape: 'Across', chance: 1, look: 'A block on every side, always at the right end.', tells: 'F23 R23 B23 L23',
    algs: [
      "[R U R' U] [R U R' F'] [R U R' U'] [R' F R2 U' R'] U2 [R U' R']",
      "F' R U R' U' R' F R2 F U' R' U' R U F' R'",
    ] },
  { id: 'Nb', shape: 'Across', chance: 1, look: 'A block on every side, always at the left end.', tells: 'F12 R12 B12 L12',
    algs: [
      "[R' U R] U' [R' F' U' F] [R U R'] [F R' F' R] U' R",
      "r' D' F r U' r' F' D r2 U r' U' r' F r F'",
    ] },
  { id: 'Ra', shape: 'One block', chance: 4, look: 'Headlights on the left. One block, touching in front.', tells: 'L13 F12',
    algs: [
      "[R U' R' U'] [R U R] D [R' U' R] D' [R' U2 R']",
      "R U R' F' R U2 R' U2 R' F R U R U2 R'",
    ] },
  { id: 'Rb', shape: 'One block', chance: 4, look: 'Headlights in front. One block, touching on the left.', tells: 'F13 L23',
    algs: [
      "[R' U2 R] U2 R' F [R U R' U'] R' F' R2",
      "R2 F R U R U' R' F' R U2 R' U2 R",
    ] },
  { id: 'T', shape: 'Two blocks', chance: 4, look: 'Headlights on the left. A block touches each end.', tells: 'L13 F12 B23',
    algs: [
      "[R U R' U'] [R' F R2 U' R' U'] [R U R' F']",
      "R U R' U' R' F R2 U' R' U F' L' U L",
      "R2 U R2 U' R2 U' D R2 U' R2 U R2 D'",
    ] },
  { id: 'Ua', shape: 'Edges', chance: 4, look: 'Bar at the back. The front edge matches the right side.', tells: 'F123 R123 B123',
    algs: [
      "M2 U M U2 M' U M2",
      "R U' R U R U R U' R' U' R2",
      "R2 U' R' U' R U R U R U' R",
      "R U R' U R' U' R2 U' R' U R' U R",
      "R2 U' [F B'] R2 [F' B] U' R2",
    ] },
  { id: 'Ub', shape: 'Edges', chance: 4, look: 'Bar at the back. The front edge matches the left side.', tells: 'L123 F123 B123',
    algs: [
      "M2 U' M U2 M' U' M2",
      "R2 U R U R' U' R' U' R' U R'",
      "R' U R' U' R' U' R' U R U R2",
      "R2 U [F B'] R2 [F' B] U R2",
    ] },
  { id: 'V', shape: 'Across', chance: 4, look: 'Two blocks meet front-left. No headlights.', tells: 'L123 F123',
    algs: [
      "[R' U R' U'] y [R' F' R2] [U' R' U R'] F R F",
      "R' U R U' R' f' U' R U2 R' U' R U' R' f R",
      "R U' R U R' D R D' R U' D R2 U R2 D' R2",
    ] },
  { id: 'Y', shape: 'Across', chance: 4, look: 'Two blocks that don’t meet, in front and on the right. No headlights.', tells: 'F12 R23',
    algs: [
      "F [R U' R' U'] [R U R'] F' [R U R' U'] [R' F R F']",
      "F R' F R2 U' R' U' R U R' F' R U R' U' F'",
    ] },
  { id: 'Z', shape: 'Edges', chance: 2, look: 'Headlights all around, front and right edges swapped.', tells: 'F123 R123 B123 L123',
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
  rows.map((row) => ({ ...row, name: row.name ?? (step === 'pll' ? row.id : row.shape), idea: HANDLES[row.id].idea, step, outOf, algs: markGrips(row.algs.map(readChunks)) }));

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

/** What an idea calls the cases it leans on. */
const CALLED: Readonly<Record<string, CaseId>> = {
  'T perm': 'T', 'Jb perm': 'Jb', Sune: 'OLL 27', Antisune: 'OLL 26', 'H corners': 'OLL 21', 'T corners': 'OLL 24', 'line’s moves': LINE_MOVE,
};
/** The cases that someone has to know to make something of these words. */
export const casesIn = (text: string): CaseId[] => Object.entries(CALLED).flatMap(([name, id]) => (text.includes(name) ? [id] : []));
/** The same for what's said about a whole algorithm. */
export const mentions = perCase((c): readonly CaseId[] =>
  [...new Set([c.idea, ...HANDLES[c.id].parts.map(([, idea]) => idea)].flatMap(casesIn))].filter((id) => id !== c.id));
