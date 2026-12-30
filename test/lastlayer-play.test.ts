import { describe, expect, it } from 'vitest';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurn, invertTurn } from '../src/cube/state';
import { CASES, afterTop, algorithms, caseOf, f2lSolved, moving, oriented, readyState, telling } from '../src/lastlayer';

const LINED_UP = [0, 1, 2, 3].map((top) => Array.from({ length: top }, () => ({ face: 'D', quarters: 1 } as const)).reduce(applyTurn, SOLVED));

describe('playing an algorithm', () => {
  it('solves the case it was looked at as, whichever algorithm is chosen', () => {
    for (const c of CASES) for (const alg of algorithms(c)) {
      const end = algTurns(alg.text, SOLVING_HOLD).reduce(applyTurn, readyState(c));
      expect([c.id, alg.text, c.step === 'oll' ? f2lSolved(end) && oriented(end) : LINED_UP.includes(end)]).toEqual([c.id, alg.text, true]);
    }
  });

  it('begins with a top turn where an algorithm starts from another side', () => {
    const [first, second] = algorithms(caseOf('OLL 21'));
    expect(first.chunks[0].text[0]).not.toBe('U');
    expect(second.chunks[0].text).toMatch(/^U['2]?$/);
    // One more before it is joined to that one.
    expect(afterTop(afterTop(first, 1), 1).chunks.slice(0, 2).map(({ text }) => text)).toEqual(['U2', first.chunks[0].text]);
    expect(afterTop(afterTop(first, 1), 3).text).toBe(first.text);
  });

  it('puts the chosen one first, also one of their own', () => {
    for (const c of CASES) for (const choice of algorithms(c)) {
      const list = algorithms(c, choice.key);
      expect(list[0]).toEqual(choice);
      expect(list).toHaveLength(algorithms(c).length);
    }
    const c = caseOf('T');
    const own = "R U R' U' R' F R2 U' R' U' R U R' F' U";
    expect(algorithms(c, own).map(({ text }) => text)).toEqual([own, ...algorithms(c).map(({ text }) => text)]);
    // Nonsense from an old backup is left out.
    expect(algorithms(c, 'R U')).toEqual(algorithms(c));
  });

  it('never asks for more than eight turns at once', () => {
    for (const c of CASES) for (const { chunks, text } of algorithms(c)) expect([text, Math.max(...chunks.map((chunk) => chunk.text.split(' ').length)) <= 8]).toEqual([text, true]);
  });

  it('goes from any cube, and says how far the top is left to turn', () => {
    const c = caseOf('T');
    for (const top of [0, 1, 2, 3]) for (const before of [0, 1, 2, 3]) {
      const turned = (state: string, by: number) => Array.from({ length: by }, () => ({ face: 'D', quarters: 1 } as const)).reduce(applyTurn, state);
      // The same case, turned as a whole, and with the rest of the cube turned below it.
      const start = turned(algTurns(c.algs[0].text, SOLVING_HOLD).toReversed().map(invertTurn).reduce(applyTurn, turned(SOLVED, top)), before);
      const [{ text, after }] = algorithms(c, undefined, start);
      expect(turned(algTurns(text, SOLVING_HOLD).reduce(applyTurn, start), after)).toBe(SOLVED);
    }
  });
});

describe('what to light', () => {
  it('shows only what a PLL is known by', () => {
    // Headlights on the left with a block touching them on either side.
    expect(telling(readyState(caseOf('T')))).toHaveLength(1 + 2 + 2);
    expect(telling(readyState(caseOf('E')))).toHaveLength(9);
    expect(telling(readyState(caseOf('H')))).toHaveLength(1 + 4);
  });
  it('lights the pairs an algorithm takes out', () => {
    expect(moving(algorithms(caseOf('Ua'))[0])).toHaveLength(9);
    expect(moving(algorithms(caseOf('OLL 45'))[0])).toEqual(expect.arrayContaining(['UFL', 'FL']));
  });
});
