import { describe, expect, it } from 'vitest';
import {
  COLOUR, HOLDS, SCRAMBLE_HOLD, SOLVING_HOLD, algTurns, cubeFace, heldFace, heldText, middleOf, middleText, readAlg, rotateHold,
} from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, parseTurns } from '../src/cube/state';

const run = (alg: string, hold = SCRAMBLE_HOLD, state = SOLVED) => algTurns(alg, hold).reduce(applyTurn, state);

describe('holding the cube', () => {
  it('knows which colour is where', () => {
    expect(COLOUR[cubeFace(SOLVING_HOLD, 'R')]).toBe('orange');
    expect(COLOUR[cubeFace(SOLVING_HOLD, 'D')]).toBe('white');
    expect(COLOUR[cubeFace({ up: 'D', front: 'R' }, 'R')]).toBe('green');
    expect(HOLDS).toHaveLength(24);
    for (const hold of HOLDS) expect(cubeFace(hold, heldFace(hold, 'R'))).toBe('R');
  });

  it('turns the whole cube the usual way round', () => {
    // White up, green front, red right. y brings the right side to the front; x brings the front up.
    expect(rotateHold(SCRAMBLE_HOLD, 'y', 1)).toEqual({ up: 'U', front: 'R' });
    expect(rotateHold(SCRAMBLE_HOLD, 'x', 1)).toEqual({ up: 'F', front: 'D' });
    expect(rotateHold(SCRAMBLE_HOLD, 'z', 1)).toEqual({ up: 'L', front: 'F' });
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(rotateHold(rotateHold(SOLVING_HOLD, axis, 1), axis, 3)).toEqual(SOLVING_HOLD);
    }
  });

  it('names the cube’s own turns as they are held', () => {
    expect(heldText(SOLVING_HOLD, "R U' F2")).toBe("L D' F2");
    expect(heldText(SCRAMBLE_HOLD, "R U' F2")).toBe("R U' F2");
  });
});

describe('reading algorithms', () => {
  it('agrees with known identities', () => {
    expect(run('M2 E2 S2')).toBe(run("R2 L2 U2 D2 F2 B2"));
    expect(run("(R U R' U') (R U R' U') (R U R' U') (R U R' U') (R U R' U') (R U R' U')")).toBe(SOLVED);
    // Wide turns and slices are the same as their plain versions done after a rotation.
    expect(run("r U r'")).toBe(run("L F L'"));
    expect(run("M U M'")).toBe(run("R L' B R' L"));
    expect(run('Rw U2 Rw2')).toBe(run('r U2 r2'));
  });

  it('gets the same H and Z permutations from slices and from face turns', () => {
    const h = run('M2 U M2 U2 M2 U M2');
    expect(h).not.toBe(SOLVED);
    expect(run('M2 U M2 U2 M2 U M2', SCRAMBLE_HOLD, h)).toBe(SOLVED);
    // An H permutation only swaps opposite edges of the top layer.
    expect(h.slice(0, 9)).toBe('U'.repeat(9));
    expect(h.slice(9, 18)).toBe('RLRRRRRRR');
    expect(h.slice(18, 27)).toBe('FBFFFFFFF');
  });

  it('works the same from any hold', () => {
    for (const hold of HOLDS) {
      const sexy = "R U R' U'";
      expect(applyTurns(run(sexy, hold), '')).not.toBe(SOLVED);
      expect(run(`${sexy} `.repeat(6), hold)).toBe(SOLVED);
      const last = readAlg("x y' M z2", hold).at(-1)!;
      expect(HOLDS).toContainEqual(last.hold);
    }
  });
});

describe('the middle layer', () => {
  const [m2] = readAlg('M2', SCRAMBLE_HOLD);
  const due = (ahead: string) => { const turn = middleOf(m2, parseTurns(ahead)); return turn && middleText(SCRAMBLE_HOLD, turn); };

  it('is due as long as both sides have as much left', () => {
    expect([due('R2 L2 U'), due('L2 R2 U'), due("R L'"), due("L' R U")]).toEqual(['M2', 'M2', 'M', 'M']);
    // One side came first, or there's nothing left of it.
    expect([due('L2 U'), due('R L2'), due("L' U"), due('U R2'), due('')]).toEqual([null, null, null, null, null]);
    expect(middleOf(readAlg('R', SCRAMBLE_HOLD)[0], parseTurns('R'))).toBeNull();
  });

  it('is written as whoever holds the cube names it', () => {
    for (const hold of HOLDS) {
      for (const text of ['M', "M'", 'M2', 'E', "S'"]) {
        const [step] = readAlg(text, hold);
        expect(middleText(hold, middleOf(step, step.turns)!)).toBe(text);
      }
    }
  });
});
