import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import { OPPOSITE } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns } from '../src/cube/state';
import {
  type Replay, advance, frameAt, makeReplay, moveStart, nextStep, nextTurn, previousStep, previousTurn, reviewSolve,
} from '../src/review';
import { PLL, perform, randomScramble, seeded, solution, solvedBy } from '../src/review/synthetic';

const random = seeded(99);
const replays: Replay[] = Array.from({ length: 3 }, () => {
  const start = applyTurns(SOLVED, randomScramble(random));
  const { solve, recording } = perform(start, solution(start, random), random);
  return makeReplay(reviewSolve(solve, recording)!);
});

describe('replaying a solve', () => {
  it('goes from the start to solved without skipping anything', () => {
    for (const replay of replays) {
      const { review } = replay;
      const wrong: string[] = [];
      const progress = new Map<number, number>();
      let before = 0;
      for (let time = replay.start; time <= replay.end; time += 11) {
        const { state, done, turning } = frameAt(replay, time);
        if (state !== review.states[done] || done < before) wrong.push(`state at ${time}`);
        before = done;
        turning.forEach(({ turn, progress: share }, i) => {
          if (turn !== review.turns[done + i]) wrong.push(`turn at ${time}`);
          if (!(share > (progress.get(done + i) ?? 0) && share <= 1)) wrong.push(`progress at ${time}`);
          progress.set(done + i, share);
        });
        // Only opposite sides can turn at once.
        const [one, other] = turning.map(({ turn }) => turn.face);
        if (turning.length > 2 || (other && OPPOSITE[one] !== other)) wrong.push(`sides at ${time}`);
      }
      expect(wrong).toEqual([]);
      expect(progress.size).toBe(review.turns.length);
      expect(frameAt(replay, replay.start)).toMatchObject({ state: review.states[0], turning: [], done: 0, step: 0, move: 0 });
      expect(frameAt(replay, replay.end)).toMatchObject({ state: SOLVED, turning: [], step: 6, move: review.moves.length });
    }
  });

  it('shows every turn ending when it arrived, and keeps the pauses', () => {
    for (const { review, from, to } of replays) {
      to.forEach((end, i) => {
        expect(end).toBeLessThanOrEqual(review.times[i]);
        expect(review.times[i] - end).toBeLessThan(150);
        expect(end - from[i]).toBeGreaterThan(0);
      });
      expect(to.at(-1)).toBe(review.time);
    }
  });

  it('moves the cube smoothly', () => {
    const angles: number[] = [];
    const [replay] = replays;
    let before: Quaternion | null = null;
    for (let time = replay.start; time <= replay.end; time += 16) {
      const { x, y, z, w } = frameAt(replay, time).orientation;
      const now = new Quaternion(x, y, z, w);
      if (before) angles.push((now.angleTo(before) * 180) / Math.PI);
      before = now;
    }
    // A quarter turn of the whole cube in a fifth of a second is about 7 degrees a frame.
    expect(Math.max(...angles)).toBeLessThan(20);
    expect(angles.every(Number.isFinite)).toBe(true);
  });

  it('knows the step at every moment', () => {
    const [replay] = replays;
    for (const [i, step] of replay.review.steps.entries()) {
      if (step.from === step.to) continue;
      expect(frameAt(replay, step.start + 1).step).toBe(i);
      expect(frameAt(replay, replay.from[step.to - 1] + 1).step).toBe(i);
    }
  });

  it('jumps by whole turns and steps, both ways', () => {
    for (const replay of replays) {
      const { review } = replay;
      const forwards = [replay.start];
      while (nextTurn(replay, forwards.at(-1)!) > forwards.at(-1)!) forwards.push(nextTurn(replay, forwards.at(-1)!));
      expect(forwards).toHaveLength(review.moves.length + 1);
      expect(forwards.map((time) => frameAt(replay, time).done)).toEqual([0, ...review.moves.map(({ to }) => to)]);
      const backwards = [forwards.at(-1)!];
      while (previousTurn(replay, backwards.at(-1)!) < backwards.at(-1)!) backwards.push(previousTurn(replay, backwards.at(-1)!));
      expect(backwards.reverse()).toEqual(forwards);

      let [time, steps] = [replay.start, 0];
      while (nextStep(replay, time) > time) {
        time = nextStep(replay, time);
        steps++;
        expect(frameAt(replay, time).done).toBe(review.steps.filter((step) => step.to > step.from)[steps - 1].to);
      }
      expect(steps).toBe(review.steps.filter(({ from, to }) => to > from).length);
      expect(previousStep(replay, time)).toBeLessThan(time);
      expect(previousStep(replay, replay.start)).toBe(replay.start);
      expect(moveStart(replay, review.moves[3])).toBeLessThan(review.moves[3].start);
    }
  });

  it('runs at any speed, and stops at the ends', () => {
    const [replay] = replays;
    expect(advance(replay, 1_000, 16)).toBe(1_016);
    expect(advance(replay, 1_000, 16, 0.5)).toBe(1_008);
    expect(advance(replay, 1_000, 16, -2)).toBe(968);
    expect(advance(replay, replay.end, 16)).toBe(replay.end);
    expect(advance(replay, replay.start, 16, -1)).toBe(replay.start);
  });

  it('turns both sides of a slice together', () => {
    const { solve, recording } = perform(solvedBy(PLL.Ua), [{ kind: 'pll', alg: PLL.Ua }], seeded(5));
    const replay = makeReplay(reviewSolve(solve, recording)!);
    const { review } = replay;
    const { start, end, to } = review.moves[2];
    const halfway = frameAt(replay, (start + end) / 2 - 75);
    expect(halfway.turning).toHaveLength(2);
    // Applying what's still turning gives the cube as it is after the slice.
    expect(halfway.turning.reduce((state, { turn }) => applyTurn(state, turn), halfway.state)).toBe(review.states[to]);
  });

  it('gives turns that arrived in one bunch room to be seen', () => {
    const { solve, recording } = perform(solvedBy(PLL.T), [{ kind: 'pll', alg: PLL.T }], seeded(5));
    const times = recording.times.map((time, i) => (i > 3 && i < 9 ? recording.times[8] : time));
    const { from, to } = makeReplay(reviewSolve(solve, { ...recording, times })!);
    to.forEach((end, i) => expect(end - from[i]).toBeGreaterThanOrEqual(i ? 40 : 1));
    expect([...to]).toEqual([...to].sort((a, b) => a - b));
  });
});
