import { describe, expect, it } from 'vitest';
import { coachFor } from '../src/app/coaches';
import { reportOf } from '../src/app/training';
import { planFor } from '../src/app/walks';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurns } from '../src/cube/state';
import { SLOTS, crossDone, isBack, pairSolved, waysToSolve } from '../src/f2l';
import { summarise } from '../src/review';
import { perform, randomScramble, seeded, solution } from '../src/review/synthetic';
import { FAIR_ROTATIONS, ROTATION_MS } from '../src/review/takeaway';
import { type Attempt, BACK_SLOTS, type SolveReport, type StepReport, kindOf, tasksFor } from '../src/training';
import { howTo } from '../src/training/say';
import { ROTATIONS, everySpot, progressText, rotationSpot, spotTarget, weakSpots } from '../src/training/targets';

/** A solve within a 40 s goal, with the whole cube turned this often in each pair. Undefined: no gyro saw it. */
function solve(i: number, turned: readonly number[] | undefined, day = 0): SolveReport {
  let end = 0;
  const step = (name: StepReport['step'], seeing: number, turning: number, turns: number, rotations?: number): StepReport =>
    ({ step: name, end: end += seeing + turning, seeing, turning, turns, ...(rotations !== undefined && { rotations }) });
  const steps = [step('cross', 300, 4_000, 8), ...[0, 1, 2, 3].map((pair) => step('pair', 1_600, 3_400, 8, turned?.[pair])), step('oll', 2_000, 4_000, 12), step('pll', 2_200, 4_600, 14)];
  return { id: `s${i}`, at: new Date(2026, 5, 1 + day, 12, 0, i).toISOString(), time: end, steps };
}
const many = (count: number, turned: readonly number[] | undefined, from = 0, day = 0) => Array.from({ length: count }, (_, i) => solve(from + i, turned, day));

describe('turning the cube as a weak spot', () => {
  it('costs what the review says a rotation does', () => {
    expect([ROTATIONS.fair, ROTATIONS.ms]).toEqual([FAIR_ROTATIONS, ROTATION_MS]);
    expect(spotTarget('rotations', 40_000)).toBe(1_200);
  });

  it('is there only for solves a gyro saw, and from five of them', () => {
    expect(rotationSpot(many(12, undefined))).toBeNull();
    expect(rotationSpot([...many(12, undefined), ...many(4, [2, 1, 1, 1], 12)])).toBeNull();
    const spot = rotationSpot([...many(12, undefined), ...many(6, [2, 1, 1, 1], 12)])!;
    // Five in a solve: three more than is fair, at 0.6 s each.
    expect(spot).toMatchObject({ spot: 'rotations', why: 'You turn the cube 5 times in F2L. Fill the back slots where they are.' });
    expect([spot.ms, spot.over].map(Math.round)).toEqual([3_000, 1_800]);
    // Never turning it is a figure too, and nothing to work on.
    expect(rotationSpot(many(6, [0, 0, 0, 0]))!.over).toBeCloseTo(-1_200);
  });

  it('stops being weak once the latest solves are without it, and isn’t one of the parts of a solve', () => {
    const better = [...many(20, [2, 2, 1, 1]), ...many(12, [1, 0, 1, 0], 20, 1)];
    expect(rotationSpot(better)!.over).toBeLessThanOrEqual(0);
    expect(weakSpots(better, 40_000).map(({ spot }) => spot)).not.toContain('rotations');
    expect(everySpot(better, 40_000).map(({ spot }) => spot)).toContain('rotations');
    expect(everySpot(many(8, undefined), 40_000).map(({ spot }) => spot)).not.toContain('rotations');
  });

  it('says what got better', () => {
    const now = rotationSpot(many(8, [1, 1, 1, 0]))!;
    expect(progressText(now, 5.1)).toBe('Rotations in F2L: 3.0, was 5.1.');
    expect(progressText(now, 3.3)).toBe('');
  });

  it('comes from the review of a solve, and not at all without a gyro', () => {
    const random = seeded(4);
    const start = applyTurns(SOLVED, randomScramble(random));
    const made = perform(start, solution(start, random), random);
    const steps = summarise(made.solve, made.recording)!;
    const report = reportOf({ solve: made.solve, steps });
    expect(report.steps.filter(({ step }) => step === 'pair').map(({ rotations }) => rotations)).toEqual(steps.pairs.map(({ rotations }) => rotations));
    expect(report.steps.every(({ rotations }) => rotations !== undefined)).toBe(true);
    const blind = reportOf({ solve: made.solve, steps: summarise(made.solve, { ...made.recording, tilt: [] })! });
    expect(blind.steps.some((step) => 'rotations' in step)).toBe(false);
  });
});

describe('a pair for a back slot, without turning the cube', () => {
  const coach = coachFor(BACK_SLOTS);
  const backs = SLOTS.filter((slot) => isBack(slot, SOLVING_HOLD));

  it('sets up one pair that belongs at the back, and is done when that’s in', () => {
    expect(backs).toHaveLength(2);
    for (let i = 0; i < 12; i++) {
      const start = coach.start(BACK_SLOTS);
      const open = SLOTS.filter((slot) => !pairSolved(start, slot));
      expect(crossDone(start)).toBe(true);
      expect(open.some((slot) => backs.includes(slot))).toBe(true);
      const goal = coach.goal(BACK_SLOTS, start);
      expect(goal(start)).toBe(false);
      const ways = coach.solutions(BACK_SLOTS, start);
      expect(ways.length).toBeGreaterThan(0);
      for (const way of ways) {
        // No turn of the whole cube in any of them.
        expect(way).not.toMatch(/[xyz]/);
        expect(goal(applyTurns(start, algTurns(way, SOLVING_HOLD).map(({ face, quarters }) => `${face}${['', '', '2', "'"][quarters]}`).join(' ')))).toBe(true);
      }
    }
  });

  it('teaches the way in from where the cube is held, where the usual way would turn it', () => {
    let turned = 0;
    for (let i = 0; i < 40; i++) {
      const start = coach.start(BACK_SLOTS);
      const slot = SLOTS.find((one) => backs.includes(one) && !pairSolved(start, one))!;
      if (waysToSolve(start, slot, SOLVING_HOLD, 1)[0].rotation) turned++;
      const plan = planFor(BACK_SLOTS, start, start, SOLVING_HOLD, {})!;
      const steps = plan.walk.ideas.flatMap(({ turns }) => turns);
      expect(steps.length).toBeGreaterThan(0);
      expect(steps.every(({ text, turns }) => turns.length > 0 && !/^[xyz]/.test(text))).toBe(true);
      expect(plan.walk.ideas.every(({ text }) => !/turn the (whole )?cube/i.test(text))).toBe(true);
    }
    // Otherwise there would be nothing to learn here.
    expect(turned).toBeGreaterThan(0);
  });

  it('sets it up from a cube that’s scrambled or has other pairs open, cross first', () => {
    const [turns] = coach.setups(BACK_SLOTS, applyTurns(SOLVED, "R U F' L2 D B"));
    const start = applyTurns(applyTurns(SOLVED, "R U F' L2 D B"), turns);
    expect(crossDone(start)).toBe(true);
    expect(backs.some((slot) => !pairSolved(start, slot))).toBe(true);
  });

  it('runs like a pair, one after another for as many goes as there are, and says once what it’s about', () => {
    expect(kindOf(BACK_SLOTS)).toBe('f2l');
    const next = tasksFor({ part: 'weak', items: [BACK_SLOTS], goes: 3, seconds: 60, why: '', spot: 'rotations' }, { now: Date.now(), skills: new Map(), attempts: [], bpm: 60 });
    const done: Attempt[] = [];
    const go = (): Attempt => ({ item: BACK_SLOTS, at: new Date().toISOString(), day: 0, source: 'drill', mode: 'test', ok: true, helped: false, firstMs: 900, seeMs: 1_500, turnMs: 3_000, turns: 8, slips: 0, pauses: 0 });
    for (let task = next(done); task; task = next(done)) {
      expect(task).toEqual({ item: BACK_SLOTS, mode: 'test' });
      done.push(go());
    }
    expect(done).toHaveLength(3);
    expect(howTo({ item: BACK_SLOTS, mode: 'test' }, [{ ...go(), item: 'f2l:in/in-flipped' }])).toBe('Leave the cube as it is. This pair goes in at the back.');
    expect(howTo({ item: BACK_SLOTS, mode: 'test' }, done)).toBe('');
    // And a go at it says nothing about pairs in general.
    expect(howTo({ item: 'f2l:in/in-flipped', mode: 'test' }, done)).toBe('Bring the two together, then slide them in.');
  });
});
