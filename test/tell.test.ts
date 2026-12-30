import { describe, expect, it } from 'vitest';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurn, invertTurn } from '../src/cube/state';
import { CASES, tellAlgorithm } from '../src/lastlayer';

const countWords = (text: string) => text.split(/\s+/).length;

describe('an algorithm in patterns', () => {
  const all = CASES.flatMap((it) => it.algs.map((alg) => ({ it, alg, told: tellAlgorithm(alg) })));

  it('has every turn once, in pieces small enough to remember', () => {
    for (const { alg, told } of all) {
      const text = told.map((part) => part.text).join(' ');
      const undone = (turns: string) => algTurns(turns, SOLVING_HOLD).toReversed().map(invertTurn).reduce(applyTurn, SOLVED);
      expect(undone(text)).toBe(undone(alg.text));
      for (const { text: turns, pattern, turns: does } of told) {
        expect(does).toHaveLength(turns.split(' ').length);
        expect(does.length).toBeLessThanOrEqual(8);
        expect(pattern.startsWith(does.length > 1 ? `(${turns})` : '')).toBe(true);
      }
    }
  });

  it('says something short and true about each turn, and never the same twice in a row', () => {
    for (const { told } of all) {
      const lines = told.flatMap(({ goal, turns }) => turns.map((turn, i) => (!i && goal) || turn));
      lines.forEach((line, i) => {
        expect(line).toMatch(/^[A-Z].*\.$/);
        expect(line).not.toMatch(/undefined|null|NaN/);
        expect(countWords(line)).toBeLessThanOrEqual(20);
        expect(line).not.toBe(lines[i - 1]);
      });
    }
  });

  it('names what they know, and says what repeats', () => {
    const patterns = (id: string, index = 0) => tellAlgorithm(CASES.find((it) => it.id === id)!.algs[index]).map(({ pattern, goal }) => [pattern, goal]);
    expect(patterns('OLL 45').map(([pattern]) => pattern)).toContain("(R U R' U') sexy move");
    expect(patterns('Ua')).toEqual([
      ['(M2 U) middle flip, left', ''], ['(M U2) middle down, top twice', ''], ["(M' U) middle up, left", ''], ['', ''],
    ]);
    expect(patterns('H')[2]).toEqual(['(M2 U) middle flip, left', 'The same as before.']);
    expect(patterns('OLL 22')[2]).toEqual(["(R2 U') flip, right", 'The same again.']);
  });
});
