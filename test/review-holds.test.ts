import { Quaternion, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HOLDS, type Hold, SOLVING_HOLD, cubeFace, rotateHold } from '../src/cube/hold';
import { Orientation } from '../src/cube/orientation';
import { NORMALS, SOLVED, applyTurns } from '../src/cube/state';
import { holdAt, holdRotation, poseOf, reviewSolve } from '../src/review';
import { type Manner, type Part, perform, randomScramble, seeded, solution, solvedBy } from '../src/review/synthetic';

// Making up a solve takes a while on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

type Gyro = NonNullable<Manner['gyro']>;

/** Several solves done with the cube centred, held and drifting in a certain way, and how well each was read. */
function readBack(count: number, gyro: (random: () => number) => Gyro) {
  const random = seeded(77);
  return Array.from({ length: count }, () => {
    const start = applyTurns(SOLVED, randomScramble(random));
    const { solve, recording, truth } = perform(start, solution(start, random), random, { gyro: gyro(random) });
    const review = reviewSolve(solve, recording)!;
    const meant = truth.steps.map(({ text }) => text);
    const read = review.holds.moves.map(({ text }) => text);
    return {
      review, truth,
      wrong: meant.filter((text, i) => text !== read[i]).length,
      rotations: truth.rotations.reduce((a, b) => a + b, 0),
    };
  });
}

function wholeSolve(centred: Hold, random: () => number) {
  const start = applyTurns(SOLVED, randomScramble(random));
  const { solve, recording } = perform(start, solution(start, random), random, { gyro: { centred } });
  return [solve, recording] as const;
}

describe('how the cube was held', () => {
  it('knows the rotation of every hold', () => {
    for (const hold of HOLDS) {
      const q = holdRotation(hold);
      const at = (held: 'U' | 'F' | 'R') =>
        new Vector3(...NORMALS[cubeFace(hold, held)]).applyQuaternion(q).round().toArray().map((v) => v + 0);
      expect([at('U'), at('F'), at('R')]).toEqual([[0, 1, 0], [0, 0, 1], [1, 0, 0]]);
    }
  });

  it('means the same by a rotation as the app does when it records one', () => {
    for (const hold of HOLDS) {
      const { x, y, z, w } = holdRotation(hold);
      const orientation = new Orientation();
      orientation.update({ x: 0, y: 0, z: 0, w: 1 });
      // The gyro's own axes: up is z, and y points away from you.
      orientation.update({ x, y: -z, z: y, w });
      expect(orientation.grip()).toEqual(hold);
    }
  });

  it('reads a solve that begins with white up as well as one with yellow up from the start', () => {
    const random = seeded(31);
    const start = applyTurns(SOLVED, randomScramble(random));
    const { solve, recording } = perform(start, solution(start, random), random, { gyro: {} });
    const named = (tilt: number[]) => reviewSolve(solve, { ...recording, tilt })!.holds;
    const now = named(recording.tilt);
    // Until the app asked for yellow up, the cube came from the scramble with white up, and was turned over before the first turn.
    const whiteUp = [-900, -600].flatMap((at) => [at, 0, 0, 0, 1_000]);
    const [first] = recording.times;
    const before = named([...whiteUp, ...recording.tilt.flatMap((_, i, all) => (i % 5 || all[i] < first - 300 ? [] : all.slice(i, i + 5)))]);
    expect([now.sure, before.sure]).toEqual([true, true]);
    expect([now.centre, before.centre]).toEqual([{ up: 'U', front: 'F' }, { up: 'U', front: 'F' }]);
    expect(before.moves.map(({ text }) => text)).toEqual(now.moves.map(({ text }) => text));
    expect(now.moves[0].before.up).toBe('D');
  });

  it('names every turn as it was meant, wide turns and slices included', () => {
    const solves = readBack(6, () => ({}));
    for (const { wrong, review, rotations, truth } of solves) {
      expect(wrong).toBe(0);
      expect(review.holds.sure).toBe(true);
      expect(review.rotations).toBe(rotations);
      review.holds.moves.forEach(({ before }, i) => expect(before).toEqual(truth.before[i]));
      // Rotations belong to the step they were made for.
      const inPairs = review.steps.filter(({ kind }) => kind === 'pair').reduce((sum, step) => sum + step.rotations!, 0);
      const parts = truth.rotations.slice(0, truth.ends.filter((end) => end <= review.steps[4].to).length);
      expect(inPairs).toBe(parts.reduce((a, b) => a + b, 0));
    }
    expect(solves.some(({ review }) => review.moves.some(({ text }) => text === 'f' || text === 'r'))).toBe(true);
    expect(solves.some(({ rotations }) => rotations > 0)).toBe(true);
  });

  it('copes with shaky hands, drift and readings that come early or late', () => {
    for (const gyro of [{ wobble: 14, lean: 25 }, { driftPerMinute: 25 }, { lateMs: 80 }]) {
      for (const { wrong, review, rotations } of readBack(2, () => gyro)) {
        expect(wrong).toBe(0);
        expect(review.rotations).toBe(rotations);
      }
    }
    // A gyro that runs ahead of the turns is harder: now and then a wide turn is misread.
    const early = readBack(5, () => ({ lateMs: -80 }));
    const moves = early.reduce((sum, { truth }) => sum + truth.steps.length, 0);
    expect(early.reduce((sum, { wrong }) => sum + wrong, 0) / moves).toBeLessThan(0.02);
  });

  it('works out the hold if the cube was centred the wrong way round, or says it isn’t sure', () => {
    const solves = readBack(8, (random) => ({ centred: HOLDS[Math.floor(random() * 24)] }));
    for (const { wrong, review } of solves) if (review.holds.sure) expect(wrong).toBe(0);
    expect(solves.filter(({ review }) => review.holds.sure).length).toBeGreaterThan(5);
  });

  it('is never sure and wrong about a solve that stopped early, whichever way the cube was centred', () => {
    const random = seeded(4242);
    const wrong = HOLDS.filter((hold) => hold.up !== 'U' || hold.front !== 'F');
    /** The first parts of a solve, and what's made of them once it's known how the cube was centred. */
    const stopped = (centred: Hold, parts: number) => {
      const start = applyTurns(SOLVED, randomScramble(random));
      const { solve, recording, truth } = perform(start, solution(start, random).slice(0, parts), random, { gyro: { centred } });
      return (centre: Hold | null = null) => {
        const { holds } = reviewSolve(solve, recording, [], centre)!;
        return { holds, misled: holds.sure && holds.moves.some(({ text }, i) => text !== truth.steps[i].text) };
      };
    };
    const solves = Array.from({ length: 48 }, (_, i) => stopped(wrong[(i * 5) % wrong.length], 2 + (i % 2)));
    expect(solves.filter((read) => read().misled)).toEqual([]);
    // Once a whole solve has shown how the cube was centred, a short one is enough.
    const again = [0, 7, 11, 16, 20].flatMap((hold) => {
      const whole = reviewSolve(...wholeSolve(wrong[hold], random))!;
      if (!whole.holds.sure) return [];
      expect(whole.holds.centre).toEqual(wrong[hold]);
      return [stopped(wrong[hold], 4), stopped(wrong[hold], 4)].map((read) => read(whole.holds.centre));
    });
    expect(again.length).toBeGreaterThan(5);
    expect(again.filter(({ misled }) => misled)).toEqual([]);
    expect(again.filter(({ holds }) => holds.sure).length / again.length).toBeGreaterThan(0.6);
  });

  it('never takes a slice or a wide turn for turning the whole cube', () => {
    const parts: Part[] = [
      { kind: 'oll', alg: "f R U R' U' f'" }, { kind: 'oll', alg: "U r U R' U' r' F R F'" },
      { kind: 'pll', alg: "M2 U M U2 M' U M2" }, { kind: 'lineUp', alg: "U'" },
    ];
    const start = solvedBy(parts.map(({ alg }) => alg).join(' '));
    for (let seed = 1; seed < 9; seed++) {
      const { solve, recording } = perform(start, parts, seeded(seed));
      const { rotations, holds, turnCount } = reviewSolve(solve, recording)!;
      expect(rotations).toBe(0);
      expect(holds.moves.map(({ text }) => text).join(' ')).toBe(parts.map(({ alg }) => alg).join(' '));
      expect(turnCount).toBe(23);
    }
  });

  it('straightens the picture whatever the gyro calls zero', () => {
    for (const { review, truth } of readBack(2, () => ({ centred: { up: 'U', front: 'R' }, lean: 20, wobble: 6 }))) {
      if (!review.holds.sure) continue;
      review.moves.forEach(({ start }, i) => {
        const off = poseOf(review.moves, review.holds.tilt)(start - 150).angleTo(holdRotation(truth.before[i]));
        expect((off * 180) / Math.PI).toBeLessThan(60);
      });
    }
  });

  it('shows which hold it was at any moment, changing once for each rotation', () => {
    const [{ review }] = readBack(1, () => ({}));
    const seen = new Set<string>();
    for (let time = 0; time <= review.time; time += 10) {
      const { up, front } = holdAt(review.moves, time);
      seen.add(up + front);
    }
    expect(seen).toEqual(new Set(review.holds.moves.flatMap(({ before, after }) => [before.up + before.front, after.up + after.front])));
  });

  it('says so when there’s no gyro, but still follows slices', () => {
    const parts: Part[] = [{ kind: 'pll', alg: "M2 U M U2 M' U M2" }];
    const { solve, recording } = perform(solvedBy(parts[0].alg), parts, seeded(3), { gyro: null });
    for (const tilt of [[], [-250, 0, 0, 0, 1_000]]) {
      const { holds, rotations, moves } = reviewSolve(solve, { ...recording, tilt })!;
      expect([holds.sure, rotations]).toEqual([false, null]);
      expect(moves.every(({ text }) => text === null)).toBe(true);
      expect(holds.moves.map(({ text }) => text).join(' ')).toBe(parts[0].alg);
      expect(holdAt(moves, -500)).toEqual(SOLVING_HOLD);
      expect(holds.moves[0].after).toEqual(rotateHold(SOLVING_HOLD, 'x', 2));
      const still = poseOf(moves, holds.tilt)(-500);
      expect(new Quaternion(still.x, still.y, still.z, still.w).angleTo(holdRotation(SOLVING_HOLD))).toBeLessThan(0.01);
    }
  });
});
