import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOLVED, applyTurns, formatTurns, invertTurns, isSolved, parseTurns } from '../src/cube/state';
import { seeded } from '../src/review/synthetic';
import { goesOwnWay } from '../src/solve/own';
import { Stage, between, follow, randomTurns, scramble, scrambled, solve } from './own-people';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const stage = async (seed: number, way = '') => {
  const random = seeded(seed);
  const made = new Stage(way && scrambled(random), random, formatTurns(randomTurns(20, random)));
  await made.begin();
  return made;
};
const doAll = async (s: Stage, turns: string, gap = 300) => { for (const turn of parseTurns(turns)) await s.turn(turn, gap); };

describe('their own solve', () => {
  it('of a cube that was already scrambled is timed from its first turn, and can be done again', async () => {
    const s = await stage(3, 'scrambled');
    const { start, at } = await solve(s, { whole: true, look: 4_000 });
    expect(s.saved).toHaveLength(1);
    const [{ solve: made, recording }] = s.saved;
    expect(recording.start).toBe(start);
    expect(made).toMatchObject({ penalty: '', complete: true, turns: expect.any(Number) });
    expect(Math.abs(made.time - (performance.now() - at))).toBeLessThan(5);
    expect(applyTurns(SOLVED, made.scramble)).toBe(start);
    await s.wait(1);
    // The scramble that nobody followed is still there.
    expect([s.flow.phase, s.flow.isOwn, s.flow.guide.todo.length]).toEqual(['scrambling', false, 20]);
  });

  it('after their own scramble is ready once they stop, and keeps that scramble', async () => {
    const s = await stage(5);
    await scramble(s, { turns: 18 });
    expect(s.flow.phase).toBe('own');
    await s.wait(2_100);
    expect([s.flow.phase, s.flow.target]).toEqual(['ready', s.state]);
    const { start } = await solve(s, { whole: true, look: 5_000 });
    expect(s.saved.map(({ recording }) => recording.start)).toEqual([start]);
    expect(applyTurns(SOLVED, s.saved[0].solve.scramble)).toBe(start);
    expect(parseTurns(s.saved[0].solve.scramble)).toHaveLength(18);
  });

  it('isn’t one if they take their turns back, or play with a solved cube', async () => {
    const s = await stage(7);
    const turns = formatTurns(randomTurns(14, s.random));
    await doAll(s, turns);
    await s.wait(3_000);
    await doAll(s, invertTurns(turns));
    await s.wait(1);
    expect([isSolved(s.state), s.saved.length, s.kept, s.flow.phase]).toEqual([true, 0, null, 'scrambling']);
    await doAll(s, "R U R' U' R' F R2 U' R' U' R U R' F'");
    await s.wait(3_000);
    await doAll(s, "R U R' U' R' F R2 U' R' U' R U R' F'");
    expect([isSolved(s.state), s.saved.length]).toEqual([true, 0]);
  });

  it('is there at once when they say so', async () => {
    const s = await stage(9, 'scrambled');
    await s.wait(1_000);
    const start = s.state;
    const at = performance.now() + 300;
    await doAll(s, "R U'");
    if (s.flow.guide.wrong < 2) throw new Error('Choose another seed');
    s.flow.goOwnWay();
    expect([s.flow.phase, s.flow.target, Math.round(s.flow.elapsed)]).toEqual(['solving', start, Math.round(performance.now() - at)]);
  });

  it('can be given up for the scramble on screen', async () => {
    const s = await stage(5);
    await scramble(s, { turns: 12 });
    s.flow.follow();
    await s.wait(1);
    expect([s.flow.phase, s.flow.isOwn]).toEqual(['scrambling', false]);
    expect(applyTurns(s.state, formatTurns(s.flow.guide.todo))).toBe(s.flow.target);
  });
});

describe('many people', () => {
  const people = Array.from({ length: 30 }, (_, i) => i);

  it('who make a few slips are still shown the way back', async () => {
    for (const i of people) {
      const s = await stage(100 + i, i % 2 ? 'scrambled' : '');
      await follow(s, { slips: 1 + (i % 3), readsOn: 2 });
      expect(s.seen.map(({ phase }) => phase), `person ${i}`).not.toContain('own');
      expect([s.flow.phase, s.flow.isOwn], `person ${i}`).toEqual(['ready', false]);
    }
  });

  it('who solve it as it is are timed from the right turn', async () => {
    let right = 0;
    for (const i of people) {
      const s = await stage(200 + i, 'scrambled');
      const { start } = await solve(s, { look: between(1_000, 12_000, s.random) });
      if (s.flow.phase === 'solving' && s.flow.target === start) right++;
    }
    expect(right).toBeGreaterThanOrEqual(28);
  });

  it('who scramble it themselves are timed from the right turn', async () => {
    let right = 0;
    for (const i of people) {
      const s = await stage(300 + i);
      await s.wait(1_000);
      await scramble(s, { turns: 10 + (i % 20) });
      const { start } = await solve(s, { look: between(3_000, 15_000, s.random) });
      if (s.flow.phase === 'solving' && s.flow.target === start) right++;
    }
    expect(right).toBeGreaterThanOrEqual(26);
  });
});

it('tells their own turns from slips', () => {
  const asked = parseTurns("R U2 F' L D2 B' R2 U");
  expect(goesOwnWay(parseTurns("L U2 F' L D2"), asked)).toBe(false);
  // The same with yellow up instead of white.
  expect(goesOwnWay(parseTurns("L D2 F' R U2"), asked)).toBe(false);
  const random = seeded(4);
  const noticed = Array.from({ length: 200 }, () => goesOwnWay(randomTurns(5, random), randomTurns(20, random))).filter(Boolean);
  expect(noticed.length).toBeGreaterThan(180);
});
