import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import { OPPOSITE } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns } from '../src/cube/state';
import {
  type Replay, advance, frameAt, makeReplay, moveStart, nextStep, nextTurn, previousStep, previousTurn, reviewSolve,
} from '../src/review';
import { PLL, doing, perform, randomScramble, seeded, solution, solvedBy } from '../src/review/synthetic';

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

  it('never jumps the wrong way, not even from just after the last turn', () => {
    for (const replay of replays) {
      const last = replay.review.time;
      for (const time of [last - 1, last, last + 1, last + 250, replay.end]) {
        expect(nextTurn(replay, time)).toBe(Math.max(time, last));
        expect(nextStep(replay, time)).toBe(Math.max(time, last));
      }
      // Just after the last turn is as good as at it, so going back means the turn before.
      for (const back of [previousTurn, previousStep]) expect(back(replay, replay.end)).toBe(back(replay, last));
      expect(frameAt(replay, previousTurn(replay, replay.end)).done).toBe(replay.review.moves.at(-1)!.from);
    }
  });

  it('shows a solve that was given up until that moment', () => {
    const { solve, recording } = perform(solvedBy(PLL.T), [{ kind: 'pll', alg: PLL.T }], seeded(5), { gyro: null });
    const turns = recording.turns.split(' ').slice(0, 9).join(' ');
    const times = recording.times.slice(0, 9);
    const review = reviewSolve({ ...solve, penalty: 'DNF', time: times[8] + 20_000 }, { ...recording, turns, times })!;
    const replay = makeReplay(review);
    expect(replay.end).toBeGreaterThan(times[8] + 20_000);
    expect(frameAt(replay, replay.end)).toMatchObject({ state: review.states.at(-1), step: 6, done: 9 });
    expect(review.steps[6]).toMatchObject({ kind: 'pll', done: false, end: times[8] + 20_000 });
    expect(nextTurn(replay, times[8])).toBe(times[8] + 20_000);
    expect(previousTurn(replay, replay.end)).toBe(times[8]);
  });

  it('knows whose turns they are when a pair is put back after another', () => {
    const { solve, recording } = doing("U R U' R' R U R' L' U2 L R U R'", 200, { 11: 1_500 });
    const replay = makeReplay(reviewSolve(solve, recording)!);
    const slots = replay.to.map((time) => replay.review.steps[frameAt(replay, time - 1).step]).map(({ kind, slot }) => slot ?? kind);
    expect(slots).toEqual([...Array(4).fill('green-orange'), ...Array(7).fill('red-green'), ...Array(3).fill('mistake')]);
    // Every one ends somewhere to jump to.
    let time = replay.start;
    const stops: number[] = [];
    while (nextStep(replay, time) > time) stops.push(time = nextStep(replay, time));
    expect(stops.map((at) => frameAt(replay, at).done)).toEqual([4, 11, 14]);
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
