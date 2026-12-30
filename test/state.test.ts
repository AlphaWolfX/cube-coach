import { describe, expect, it } from 'vitest';
import { toKociembaFacelets } from '../src/bluetooth/gan/utils';
import { FACES, SOLVED, applyTurns, isSolved, toPieces } from '../src/cube/state';

const random = (count: number, seed: number) => {
  let s = seed;
  const next = (n: number) => (s = (s * 1103515245 + 12345) & 0x7fffffff) % n;
  return Array.from({ length: count }, () => FACES[next(6)] + ['', '2', "'"][next(3)]).join(' ');
};

describe('cube state', () => {
  it('matches the published example for F R', () => {
    expect(applyTurns(SOLVED, 'F R')).toBe('UUFUUFLLFUUURRRRRRFFRFFDFFDRRBDDBDDBLLDLLDLLDLBBUBBUBB');
  });

  it.each([...FACES])('comes back after four %s turns, and after a turn and its undo', (face) => {
    expect(isSolved(applyTurns(SOLVED, `${face} ${face}`))).toBe(false);
    expect(isSolved(applyTurns(SOLVED, `${face} ${face} ${face} ${face}`))).toBe(true);
    expect(isSolved(applyTurns(SOLVED, `${face} ${face}'`))).toBe(true);
    expect(applyTurns(SOLVED, `${face}2`)).toBe(applyTurns(SOLVED, `${face} ${face}`));
  });

  it('repeats known algorithms the right number of times', () => {
    const times = (alg: string, n: number) => applyTurns(SOLVED, Array(n).fill(alg).join(' '));
    expect(isSolved(times("R U R' U'", 6))).toBe(true);
    expect(isSolved(times("R U R' U'", 3))).toBe(false);
    expect(isSolved(times("R U R' U' R' F R2 U' R' U' R U R' F'", 2))).toBe(true); // T perm
  });

  it('agrees with the protocol library about pieces, for random cubes', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const state = applyTurns(SOLVED, random(30, seed));
      const { cp, co, ep, eo } = toPieces(state);
      expect(toKociembaFacelets(cp, co, ep, eo)).toBe(state);
    }
  });
});
