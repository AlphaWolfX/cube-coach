import { describe, expect, it } from 'vitest';
import { SOLVING_HOLD } from '../src/cube/hold';
import { SOLVED, applyTurns, parseTurns } from '../src/cube/state';
import { SLOTS, tellTurns, waysToSolve } from '../src/f2l';

const countWords = (text: string) => text.split(/\s+/).length;

/** One pair taken out and mixed up with the top, in every way four short insertions can do it. */
function pairsToSolve() {
  const states = new Set<string>();
  const outs = ["R D R'", "R D' R'", "F' D F", "F' D' F", "R D2 R'", "L' D L", "B D' B'"];
  for (const one of outs) for (const top of ['', 'D', 'D2', "D'"]) for (const two of outs) states.add(applyTurns(SOLVED, `${one} ${top} ${two}`.replace('  ', ' ')));
  return [...states];
}

describe('what every turn of a pair is for', () => {
  const told = pairsToSolve().flatMap((state) => SLOTS.flatMap((slot) => waysToSolve(state, slot, SOLVING_HOLD, 3).map((way) => ({ way, lines: tellTurns(state, way) }))));

  it('has a short sentence for each, and never the same twice in a row', () => {
    expect(told.length).toBeGreaterThan(300);
    for (const { way, lines } of told) {
      expect(lines.map(({ length }) => length)).toEqual(way.steps.map(({ turns }) => parseTurns(turns).length));
      lines.flat().forEach((line, i, all) => {
        expect(line).toMatch(/^[A-Z].*\.$/);
        expect(line).not.toMatch(/undefined|null/);
        expect(countWords(line)).toBeLessThanOrEqual(13);
        expect(line).not.toBe(all[i - 1]);
      });
      expect(lines.flat().at(-1)).toMatch(/: the pair drops in\.$/);
    }
  });
});
