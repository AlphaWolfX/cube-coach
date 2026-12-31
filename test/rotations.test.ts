import { describe, expect, it, vi } from 'vitest';
import { SOLVING_HOLD, algTurns, heldText, rotateHold } from '../src/cube/hold';
import { SOLVED, applyTurns, formatTurns } from '../src/cube/state';
import { reviewSolve, summarise } from '../src/review';
import { type Manner, type Part, perform, randomScramble, seeded, solution, solvedBy } from '../src/review/synthetic';

// Making up a solve takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

type Gyro = NonNullable<Manner['gyro']>;

/** Made-up solves with rotations planted in them, read back: how many were planted, how many of those were found in the step they were in, and how many were seen that weren't there. */
function readBack(count: number, gyro: Gyro, seed = 57) {
  const random = seeded(seed);
  let [planted, found, extra, solves, exact] = [0, 0, 0, 0, 0];
  for (let i = 0; i < count; i++) {
    const start = applyTurns(SOLVED, randomScramble(random));
    const { solve, recording, truth } = perform(start, solution(start, random), random, { gyro });
    const review = reviewSolve(solve, recording)!;
    // The made-up solve's parts are the review's steps, but for the yellow turn at the end, which belongs to PLL.
    const read = review.steps.map(({ rotations }) => rotations ?? 0);
    const meant = truth.rotations.slice(0, read.length);
    meant[meant.length - 1] += truth.rotations.slice(read.length).reduce((a, b) => a + b, 0);
    meant.forEach((there, step) => {
      planted += there;
      found += Math.min(there, read[step]);
      extra += Math.max(0, read[step] - there);
    });
    solves++;
    if (review.rotations === truth.rotations.reduce((a, b) => a + b, 0)) exact++;
  }
  return { planted, found, extra, solves, exact };
}

const line = (name: string, { planted, found, extra, solves, exact }: ReturnType<typeof readBack>) =>
  `${name.padEnd(46)} planted ${String(planted).padStart(3)}  found ${String(found).padStart(3)}  seen but not there ${String(extra).padStart(2)}  solves right ${exact}/${solves}`;

describe('counting rotations', () => {
  it('finds every rotation that was made, in the step it was made in, and none that wasn’t', () => {
    // The last one is the cube that was measured: eleven readings a second, in hands that hold it loosely.
    for (const gyro of [{}, { wobble: 14, lean: 25 }, { driftPerMinute: 25 }, { lateMs: 80 }, { everyMs: 90, wobble: 12, lean: 25 }]) {
      const { planted, found, extra } = readBack(10, gyro);
      expect(planted).toBeGreaterThan(8);
      expect([found, extra]).toEqual([planted, 0]);
    }
  });

  it('takes no look at another side for one, however far the cube is tilted', () => {
    for (const degrees of [45, 90]) {
      for (const around of ['x', 'y'] as const) {
        const { planted, found, extra } = readBack(6, { peek: { degrees, around } });
        expect([found, extra], `${degrees} ${around}`).toEqual([planted, 0]);
      }
    }
  });

  it('doesn’t count a cube that’s leant halfway to reach a slot, but does count one that’s all but turned', () => {
    const lean = (degrees: number, moves: number) => readBack(10, { peek: { degrees, around: 'y', moves, chance: 0.3 } });
    expect(lean(45, 1).extra).toBe(0);
    expect(lean(45, 2).extra).toBe(0);
    // There and back are two.
    const { extra, solves } = lean(75, 2);
    expect(extra / solves).toBeGreaterThan(2);
  });

  it('counts none for slices and wide turns', () => {
    const parts: Part[] = [
      { kind: 'oll', alg: "f R U R' U' f'" }, { kind: 'oll', alg: "U r U R' U' r' F R F'" },
      { kind: 'pll', alg: "M2 U M U2 M' U M2" }, { kind: 'pll', alg: "M2 U M2 U2 M2 U M2" }, { kind: 'lineUp', alg: "U'" },
    ];
    const start = solvedBy(parts.map(({ alg }) => alg).join(' '));
    for (let seed = 1; seed < 7; seed++) {
      const { solve, recording } = perform(start, parts, seeded(seed));
      const review = reviewSolve(solve, recording)!;
      expect(review.rotations).toBe(0);
      expect(review.steps.map(({ rotations }) => rotations)).toEqual(review.steps.map(() => 0));
    }
  });

  it('doesn’t count turning the cube over after a cross made with white up', () => {
    const random = seeded(8);
    const whiteUp = rotateHold(SOLVING_HOLD, 'z', 2);
    for (let i = 0; i < 4; i++) {
      const start = applyTurns(SOLVED, randomScramble(random));
      const [cross, first, ...rest] = solution(start, random);
      const parts: Part[] = [
        { ...cross, alg: `z2 ${heldText(whiteUp, formatTurns(algTurns(cross.alg, SOLVING_HOLD)))}` }, { ...first, alg: `z2 ${first.alg}` }, ...rest,
      ];
      const { solve, recording, truth } = perform(start, parts, random);
      const review = reviewSolve(solve, recording)!;
      // As it was made, the way back to yellow up is on the way to the first pair's first turn.
      expect(truth.rotations[1]).toBeGreaterThan(0);
      expect(review.steps[1].rotations).toBe(truth.rotations[1] - 1);
      expect(review.rotations).toBe(truth.rotations.reduce((a, b) => a + b, 0) - 1);
      // The picture still turns it over.
      expect(review.moves.find(({ from }) => from >= review.steps[0].to)!.rotation).toBeTruthy();
    }
  });

  it('has nothing to say without a gyro, which isn’t the same as none', () => {
    const random = seeded(3);
    const start = applyTurns(SOLVED, randomScramble(random));
    const { solve, recording } = perform(start, solution(start, random), random, { gyro: null });
    const review = reviewSolve(solve, recording)!;
    expect(review.rotations).toBeNull();
    expect(review.steps.every(({ rotations }) => rotations === null)).toBe(true);
    const steps = summarise(solve, recording)!;
    expect(steps.f2l.rotations).toBeUndefined();
    expect(steps.pairs.every((pair) => !('rotations' in pair))).toBe(true);
  });

  it('gives progress the same count for each step as the review has', () => {
    const random = seeded(12);
    for (let i = 0; i < 6; i++) {
      const start = applyTurns(SOLVED, randomScramble(random));
      const { solve, recording } = perform(start, solution(start, random), random);
      const review = reviewSolve(solve, recording)!;
      const steps = summarise(solve, recording)!;
      const of = (kind: string) => review.steps.filter((step) => step.kind === kind).map(({ rotations }) => rotations);
      expect(steps.pairs.map(({ rotations }) => rotations)).toEqual(of('pair'));
      expect(steps.f2l.rotations).toBe(of('pair').reduce<number>((a, b) => a + (b ?? 0), 0));
      expect([steps.cross.rotations, steps.oll.rotations, steps.pll.rotations]).toEqual([...of('cross'), ...of('oll'), ...of('pll')]);
    }
  });

  // The numbers the report has. Run with `-t measures --reporter=verbose` to see them.
  it.skipIf(!process.env.MEASURE)('measures', () => {
    const rows = [
      line('steady hands', readBack(20, {})),
      line('shaky, leaning 25°', readBack(12, { wobble: 14, lean: 25 })),
      line('gyro drifting 25° a minute', readBack(12, { driftPerMinute: 25 })),
      line('readings 80 ms late', readBack(12, { lateMs: 80 })),
      line('readings 80 ms early', readBack(12, { lateMs: -80 })),
      line('eleven readings a second, loose hands', readBack(20, { everyMs: 90, wobble: 12, lean: 25 })),
      ...[30, 45, 60, 90].flatMap((degrees) => (['x', 'y'] as const).map((around) =>
        line(`a look ${degrees}° ${around === 'x' ? 'forwards' : 'round'} and back`, readBack(8, { peek: { degrees, around } })))),
      ...[45, 60, 75].flatMap((degrees) => [1, 2, 4].map((moves) =>
        line(`held ${degrees}° round through ${moves} turn${moves > 1 ? 's' : ''}`, readBack(16, { peek: { degrees, around: 'y', moves, chance: 0.3 } })))),
    ];
    console.log(rows.join('\n'));
  });
});
