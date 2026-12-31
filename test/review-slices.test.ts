import { describe, expect, it } from 'vitest';
import { lessonsOf } from '../src/app/lessons';
import { type Turn, SOLVED, applyTurns, parseTurns } from '../src/cube/state';
import { reviewSolve } from '../src/review';
import { groupMoves } from '../src/review/moves';
import { type Manner, PLL, perform, randomScramble, seeded, solution, solvedBy } from '../src/review/synthetic';

/** A whole made-up solve that ends in this algorithm, with the two sides of its slices `gap` apart. */
function solved(last: string, gap: readonly [number, number], gyro: Manner['gyro'] = {}, seed = 7, oll?: string) {
  const random = seeded(seed);
  const scrambled = applyTurns(SOLVED, randomScramble(random));
  const parts = solution(scrambled, random);
  const until = parts.findIndex(({ kind }) => kind === (oll ? 'oll' : 'pll'));
  const whole = [...parts.slice(0, until), ...(oll ? [{ kind: 'oll' as const, alg: oll }] : []), { kind: 'pll' as const, alg: last }];
  const manner: Manner = { sliceGap: gap, stuck: 0, gyro };
  // The same turns from the cube they solve: only the last layer's pieces stand elsewhere than in the scramble.
  const made = perform(scrambled, whole, seeded(seed + 100), manner).recording.turns;
  const start = applyTurns(SOLVED, undo(made));
  const { solve, recording } = perform(start, whole, seeded(seed + 100), manner);
  expect(solve.penalty).toBe('');
  const review = reviewSolve(solve, recording)!;
  const pll = review.steps.find(({ kind }) => kind === (oll ? 'oll' : 'pll'))!;
  const moves = review.moves.filter(({ from, to }) => from >= pll.from && to <= pll.to);
  const yours = lessonsOf(review, [], {})[review.steps.indexOf(pll)].yours;
  return { review, pll, moves, line: yours?.groups.flat().join(' ') };
}
const undo = (turns: string) => turns.trim().split(/\s+/).filter(Boolean).reverse()
  .map((turn) => (turn.endsWith('2') ? turn : turn.endsWith("'") ? turn.slice(0, -1) : `${turn}'`)).join(' ');

const FAST = [0, 40] as const;
const TWO_HANDS = [150, 450] as const;

describe('a slice in the review', () => {
  it.each(['H', 'Ua', 'Ub', 'Z'])('is one turn by its own name in the %s perm, however far apart its two sides came', (name) => {
    for (const gap of [FAST, TWO_HANDS]) {
      for (const seed of [7, 8, 9]) {
        const { pll, moves, line, review } = solved(PLL[name], gap, {}, seed);
        const told = `${name} ${gap} ${seed}`;
        expect(review.holds.sure, told).toBe(true);
        expect(moves.map(({ text }) => text).join(' '), told).toBe(PLL[name]);
        expect(line, told).toBe(PLL[name]);
        expect(pll.turns, told).toBe(PLL[name].split(' ').length);
        expect(pll.rotations, told).toBe(0);
      }
    }
  });

  it('is written as a slice without a gyro too, and the top after it stays the top', () => {
    for (const gap of [FAST, TWO_HANDS]) {
      const { pll, line, review } = solved(PLL.H, gap, null);
      expect(review.holds.sure).toBe(false);
      expect(line).toBe('M2 U M2 U2 M2 U M2');
      expect(line).not.toMatch(/[RLD]/);
      expect(pll.turns).toBe(7);
    }
  });

  it('stays a side and a wide turn where the algorithm that was done has those', () => {
    const { pll: oll, moves } = solved(PLL.T, TWO_HANDS, {}, 7, "F R U R' U' F' f R U R' U' f'");
    expect(moves.map(({ text }) => text).join(' ')).toBe("F R U R' U' F' f R U R' U' f'");
    expect(oll.turns).toBe(12);
  });
});

describe('two opposite sides one after the other', () => {
  const at = (text: string, times: number[]): [Turn[], number[]] => [parseTurns(text), times];
  const sizes = (text: string, times: number[], asOne = true) => groupMoves(...at(text, times), new Set(), () => asOne).map(({ from, to }) => to - from);

  it('are one move if the middle went with them, and two if it did not', () => {
    expect(sizes("R L'", [0, 300])).toEqual([2]);
    expect(sizes("R L'", [0, 300], false)).toEqual([1, 1]);
    expect(sizes("R L'", [0, 600])).toEqual([1, 1]);
    // Close together they're one move whatever the middle did, as before.
    expect(sizes("R L'", [0, 60], false)).toEqual([2]);
  });

  it('are never asked about for the top and the bottom, between which the whole cube is turned', () => {
    expect(sizes("U D'", [0, 300])).toEqual([1, 1]);
  });

  it('are not a slice when both went the same way round, or across two steps', () => {
    expect(sizes('R L', [0, 300])).toEqual([1, 1]);
    expect(groupMoves(...at("R L'", [0, 300]), new Set([1]), () => true)).toHaveLength(2);
  });

  it('leave a slice that came together whole: the side before it is by itself', () => {
    expect(sizes("R L' R", [0, 200, 208])).toEqual([1, 2]);
  });

  it('make a half turn of the middle from four sides in any rhythm', () => {
    for (const times of [[0, 8, 265, 373], [0, 150, 158, 310], [0, 151, 303, 311]]) {
      const moves = groupMoves(...at("R L' R L'", times), new Set(), () => true);
      expect(moves, String(times)).toHaveLength(1);
      expect(moves[0].turns.map(({ quarters }) => quarters)).toEqual([2, 2]);
    }
  });
});
