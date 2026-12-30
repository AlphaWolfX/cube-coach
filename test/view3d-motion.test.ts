import { describe, expect, it } from 'vitest';
import { SCRAMBLE_HOLD, SOLVING_HOLD, readAlg } from '../src/cube/hold';
import { FACELETS, FACES, SOLVED, type Turn, applyTurn, applyTurns, parseTurn } from '../src/cube/state';
import { holdTurn } from '../src/view3d/look';
import { Motion, turnedPose } from '../src/view3d/motion';
import { PIECES, type Pose, pieceIndex, posesOf, stickersOf } from '../src/view3d/pieces';
import { DEGREE, angleBetween, around, multiply } from '../src/view3d/quat';

let seed = 7;
const random = (below: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % below; };
/** Turns that never repeat a side or its opposite, so each one waits for the last. */
function randomTurns(count: number): Turn[] {
  const turns: Turn[] = [];
  while (turns.length < count) {
    const face = FACES[random(6)];
    const last = turns.at(-1);
    if (last && FACES.indexOf(last.face) % 3 === FACES.indexOf(face) % 3) continue;
    turns.push({ face, quarters: random(2) ? 1 : 3 });
  }
  return turns;
}

/** Reads the 54 letters back from where the pieces are, without using the cube engine's piece code. */
function readBack(poses: readonly Pose[]): string {
  const letters = Array<string>(54).fill('?');
  for (const { colour, piece, normal } of stickersOf(poses)) {
    const near = (a: readonly number[], b: readonly number[]) => a.every((v, k) => Math.abs(v - b[k]) < 1e-3);
    const at = FACELETS.findIndex((f) => near(f.position, poses[piece].at) && near(f.normal, normal));
    letters[at] = colour;
  }
  return letters.join('');
}
const run = (motion: Motion, from: number, to: number, step = 8) => { for (let t = from; t <= to; t += step) motion.advance(t); };

describe('where the pieces are', () => {
  it('matches the state for 200 random states', () => {
    let state = SOLVED;
    for (const turn of randomTurns(200)) {
      state = applyTurn(state, turn);
      expect(readBack(posesOf(state))).toBe(state);
    }
  });

  it('names each of the 26 pieces once', () => {
    expect(new Set(PIECES.map(({ name }) => [...name].sort().join(''))).size).toBe(26);
  });
});

describe('turning', () => {
  it('ends exactly where the finished turn starts, for all 18 turns', () => {
    for (const face of FACES) {
      for (const quarters of [1, 2, 3] as const) {
        const motion = new Motion();
        const start = applyTurns(SOLVED, "R U2 F' L D B2");
        motion.show(start);
        motion.turn({ face, quarters }, 0, 100);
        motion.advance(99.9999);
        const almost = motion.pieces.map((pose) => turnedPose(pose, motion.turning(99.9999)));
        motion.advance(100);
        expect(readBack(motion.pieces)).toBe(applyTurn(start, { face, quarters }));
        almost.forEach((pose, i) => {
          // The logo turns too, although the state can't show it.
          expect(angleBetween(pose.turned, motion.pieces[i].turned)).toBeLessThan(1e-3);
          expect(Math.hypot(...pose.at.map((v, k) => v - motion.pieces[i].at[k]))).toBeLessThan(1e-3);
        });
      }
    }
  });

  it('keeps up with 15 turns a second for ten seconds', () => {
    const motion = new Motion();
    const turns = randomTurns(150);
    const states = [SOLVED];
    turns.forEach((turn) => states.push(applyTurn(states.at(-1)!, turn)));
    const every = 1000 / 15;
    let made = 0;
    for (let t = 0; t < 10_000; t += 8) {
      while (made < turns.length && made * every <= t) motion.turn(turns[made++], t);
      motion.advance(t);
      // Every turn made over 150 ms ago has finished.
      const old = Math.min(turns.length, Math.max(0, Math.floor((t - 150) / every) + 1));
      expect(states.slice(old, made + 1)).toContain(readBack(motion.pieces));
    }
    run(motion, 10_000, 10_300);
    expect(readBack(motion.pieces)).toBe(states.at(-1));
    expect(motion.advance(10_400)).toBe(false);
  });

  it('shows a burst of late turns within 200 ms', () => {
    const motion = new Motion();
    const turns = randomTurns(9);
    turns.forEach((turn) => motion.turn(turn, 1_000));
    const end = turns.reduce(applyTurn, SOLVED);
    expect(motion.state).toBe(end);
    run(motion, 1_000, 1_200);
    expect(readBack(motion.pieces)).toBe(end);
  });

  it('makes one long sweep of two quick turns, and reverses from where it is', () => {
    for (const second of ['U', "U'"]) {
      const motion = new Motion();
      motion.turn(parseTurn('U'), 0);
      let last = 0;
      for (let t = 0; t <= 400; t += 4) {
        if (t === 48) motion.turn(parseTurn(second), t);
        motion.advance(t);
        const angle = -motion.turning(t).angles[1];
        // Once finished, the angle starts again from 0.
        if (angle) {
          expect(Math.abs(angle - last)).toBeLessThan(0.36);
          last = angle;
        }
      }
      expect(readBack(motion.pieces)).toBe(applyTurns(SOLVED, `U ${second}`));
    }
  });

  it('turns opposite sides together', () => {
    const motion = new Motion();
    motion.turn(parseTurn('L'), 0);
    motion.turn(parseTurn("R'"), 5);
    const { angles } = motion.turning(50);
    expect(Math.abs(angles[0])).toBeGreaterThan(0.5);
    expect(Math.abs(angles[1])).toBeGreaterThan(0.5);
  });

  it('shows a slice as only the middle moving, however the cube was held', () => {
    for (const alg of ['M', "M'", 'E', 'S', 'M2']) {
      const [{ turns, hold }] = readAlg(alg, SOLVING_HOLD);
      const motion = new Motion();
      motion.holdAt(holdTurn(SOLVING_HOLD), true);
      motion.advance(0);
      const before = motion.pieces.map(({ turned }) => multiply(motion.orientation, turned));
      motion.holdAt(holdTurn(hold));
      turns.forEach((turn) => motion.turn(turn, 1));
      const outer = new Set(turns.map(({ face }) => face));
      let middle = 0;
      for (let t = 1; t < 200; t += 7) {
        motion.advance(t);
        if (!motion.turning(t).angles.some(Boolean)) continue;
        motion.pieces.forEach((pose, i) => {
          const now = multiply(motion.orientation, turnedPose(pose, motion.turning(t)).turned);
          const inOuterLayer = [...outer].some((face) => FACELETS[FACES.indexOf(face) * 9].normal.reduce((sum, v, k) => sum + v * pose.at[k], 0) > 0.5);
          if (inOuterLayer) expect(angleBetween(now, before[i])).toBeLessThan(1e-6);
          else middle = Math.max(middle, angleBetween(now, before[i]));
        });
      }
      expect(middle, alg).toBeGreaterThan(1);
      expect(angleBetween(motion.orientation, holdTurn(hold))).toBeLessThan(1e-6);
    }
  });

  it('holds a layer part way without ever changing the state', () => {
    const motion = new Motion();
    motion.setTurn('L', 0.5, 0);
    expect(motion.turning(0)).toEqual({ axis: 0, angles: [Math.PI / 4, 0] });
    expect(motion.state).toBe(SOLVED);
    motion.setTurn('L', 0, 0);
    expect(motion.turning(0).angles).toEqual([0, 0]);
    motion.setTurn('L', 2, 0);
    motion.turn(parseTurn('F'), 0);
    run(motion, 0, 200);
    expect(readBack(motion.pieces)).toBe(applyTurns(SOLVED, 'F'));
  });

  it('cuts straight to a corrected state', () => {
    const motion = new Motion();
    motion.turn(parseTurn('R'), 0);
    motion.advance(30);
    const truth = applyTurns(SOLVED, 'F2 D');
    motion.show(truth);
    expect(motion.advance(40)).toBe(false);
    expect(readBack(motion.pieces)).toBe(truth);
    expect(motion.show(truth)).toBe(false);
  });
});

describe('the centres', () => {
  const white = (motion: Motion, now: number) => turnedPose(motion.pieces[pieceIndex('U')], motion.turning(now)).turned;

  it('stay as they are when a replay hands over from one turn to the next', () => {
    const motion = new Motion();
    let state = SOLVED;
    let now = 0;
    for (const text of ['U', 'R', "U'", 'U2', 'F', 'U']) {
      const turn = parseTurn(text);
      motion.setTurn(turn.face, turn.quarters === 3 ? -1 : turn.quarters, now);
      motion.advance(now);
      const before = white(motion, now);
      state = applyTurn(state, turn);
      motion.show(state);
      motion.advance((now += 16));
      expect(readBack(motion.pieces)).toBe(state);
      expect(angleBetween(white(motion, now), before), text).toBeLessThan(1e-6);
    }
  });

  it('count the turns that a corrected state cuts short', () => {
    const motion = new Motion();
    motion.advance(0);
    for (const text of ['U', 'R', 'U']) motion.turn(parseTurn(text), 1);
    motion.show(applyTurns(SOLVED, 'U R U'));
    expect(angleBetween(white(motion, 2), around([0, 1, 0], Math.PI))).toBeLessThan(1e-6);
  });

  it('are upright in the first state shown', () => {
    const motion = new Motion();
    motion.show(applyTurns(SOLVED, 'U'));
    expect(angleBetween(white(motion, 0), around([0, 1, 0], 0))).toBeLessThan(1e-6);
  });
});

describe('tilting', () => {
  const [solving, scrambling] = [holdTurn(SOLVING_HOLD), holdTurn(SCRAMBLE_HOLD)];
  /** Two turns waiting, with a new hold joined to the last one. */
  const waiting = () => {
    const motion = new Motion();
    motion.holdAt(scrambling, true);
    motion.advance(0);
    motion.turn(parseTurn('U'), 10);
    motion.turn(parseTurn('R'), 12);
    motion.holdAt(solving);
    motion.advance(16);
    expect(motion.goal).toBe(solving);
    return motion;
  };

  it('keeps a hold that was waiting for a turn when the state is corrected', () => {
    const motion = waiting();
    motion.show(applyTurns(SOLVED, 'U R'));
    run(motion, 20, 2_000);
    expect(angleBetween(motion.orientation, solving)).toBeLessThan(1e-6);
  });

  it('ends in the latest hold or tilt, whatever was waiting', () => {
    const atOnce = waiting();
    expect(atOnce.holdAt(scrambling, true)).toBe(false);
    run(atOnce, 20, 2_000);
    expect(angleBetween(atOnce.orientation, scrambling)).toBeLessThan(1e-6);
    const gyro = waiting();
    const tilt = around([0, 1, 0], 1);
    gyro.follow(tilt, 18);
    run(gyro, 20, 2_000);
    expect(angleBetween(gyro.orientation, tilt)).toBeLessThan(1e-6);
  });

  it('leaves the gyro for a fixed hold, also half way', () => {
    const motion = new Motion();
    motion.follow(solving, 0);
    run(motion, 0, 48);
    expect(motion.holdAt(solving)).toBe(true);
    run(motion, 56, 1_000);
    expect(angleBetween(motion.orientation, solving)).toBeLessThan(1e-6);
    expect(motion.holdAt(solving)).toBe(false);
  });

  it('is not fooled by a gyro that sends the same object again', () => {
    const motion = new Motion();
    const reading = { ...around([1, 0, 0], 0.5) };
    motion.follow(reading, 0);
    run(motion, 0, 1_000);
    Object.assign(reading, around([1, 0, 0], 1.5));
    expect(motion.follow(reading, 1_010)).toBe(true);
    run(motion, 1_016, 2_000);
    expect(angleBetween(motion.orientation, around([1, 0, 0], 1.5))).toBeLessThan(1e-6);
  });

  it('ignores jitter, follows real movement and then rests', () => {
    const motion = new Motion();
    const tilt = (degrees: number) => around([0, 1, 0], degrees * DEGREE);
    expect(motion.follow(tilt(30), 1_000)).toBe(true);
    run(motion, 1_000, 1_800);
    expect(angleBetween(motion.orientation, tilt(30))).toBeLessThan(1e-6);
    expect(motion.advance(1_900)).toBe(false);
    for (let i = 0; i < 50; i++) expect(motion.follow(tilt(30 + (i % 2 ? 0.2 : -0.2)), 2_000 + i * 20)).toBe(false);
    expect(motion.follow(tilt(31), 3_000)).toBe(true);
  });

  it('smooths by time, not by frame', () => {
    const after = (step: number) => {
      const motion = new Motion();
      motion.follow(around([1, 0, 0], 1), 0);
      run(motion, 0, 96, step);
      return angleBetween(motion.orientation, around([1, 0, 0], 1));
    };
    expect(after(8)).toBeCloseTo(after(32), 6);
    expect(after(8)).toBeCloseTo(Math.exp(-96 / 60), 3);
  });
});
