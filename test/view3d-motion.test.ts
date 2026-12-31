import { describe, expect, it } from 'vitest';
import { WHITE_UP, SOLVING_HOLD, readAlg } from '../src/cube/hold';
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
  const [solving, scrambling] = [holdTurn(SOLVING_HOLD), holdTurn(WHITE_UP)];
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

describe('turns that the hand makes with the core', () => {
  const HELD = holdTurn(SOLVING_HOLD);
  const axisOfFace = (face: Turn['face']) => ({ L: 0, R: 0, D: 1, U: 1, B: 2, F: 2 } as const)[face];
  const vector = (axis: 0 | 1 | 2) => [0, 1, 2].map((k) => (k === axis ? 1 : 0)) as unknown as [number, number, number];
  /** How far the cube's core goes round, in radians about the axis, when the hand keeps these reported sides still. */
  const twistFor = ({ face, quarters }: Turn) => -(['R', 'U', 'F'].includes(face) ? -1 : 1) * (quarters === 3 ? -1 : quarters) * (Math.PI / 2);

  interface Hands { due?: Parameters<Motion['expect']>[0]; /** None is due, but a slice may well come. */ likely?: boolean; /** The gyro goes round this far. Left out: as far as the hand's turn takes it. */ twist?: number; ms?: number; /** When each quarter is reported, as a share of the way. */ at?: number[]; gyroLate?: boolean }
  /** A real cube in real hands: its gyro goes round little by little from the first moment, and the sides are reported late, one after the other. */
  function hands(text: string, { due = null, likely = false, twist, ms = 180, at, gyroLate = false }: Hands = {}) {
    const motion = new Motion();
    const start = applyTurns(SOLVED, "R U F' L2 D B");
    motion.show(start);
    motion.follow(HELD, 0);
    motion.advance(0);
    motion.expect(due, likely);
    // Half a turn is two quarters, each side going the way it does in one.
    const [step] = readAlg(text.replace('2', ''), SOLVING_HOLD);
    const quarters = Array.from({ length: text.includes('2') ? 2 : 1 }, () => step.turns).flat();
    const axis = step.turns.length ? axisOfFace(step.turns[0].face) : (/x/.test(text) ? 0 : /y/.test(text) ? 1 : 2);
    const whole = twist ?? (step.turns.length ? twistFor(step.turns[0]) * (text.includes('2') ? 2 : 1) : Math.PI / 2);
    // Each side's first quarter comes after about half of its way, the other side's a moment later.
    const when = at ?? (quarters.length === 4 ? [0.3, 0.36, 0.75, 0.81] : quarters.length === 2 ? [0.55, 0.68] : [0.6]);
    const events = quarters.map((turn, i) => ({ turn, at: 500 + when[i] * ms })).sort((a, b) => a.at - b.at);
    const gyro = (t: number) => multiply(HELD, around(vector(axis), whole * Math.min(1, Math.max(0, gyroLate ? (t >= 500 + ms + 30 ? 1 : 0) : (t - 500) / ms))));
    const side = PIECES.map((_, i) => i).filter((i) => Math.abs(posesOf(start)[i].at[axis]) > 0.5);
    const where = (t: number) => {
      const turning = motion.turning(t);
      return motion.pieces.map((pose) => multiply(motion.orientation, turnedPose(pose, turning).turned));
    };
    // By now the picture is where the gyro says.
    for (let t = 4; t < 480; t += 4) motion.advance(t);
    const first = where(476);
    /** For each end of the axis: how far its layer has ever been from where it was, and the most it moved from one picture to the next, in degrees. */
    const off = [0, 0];
    const jump = [0, 0];
    let before = first;
    let turned = false;
    for (let t = 480; t <= 2_200 + ms; t += 4) {
      if (t % 20 === 0) motion.follow(gyro(t), t);
      while (events.length && events[0].at <= t) motion.turn(events.shift()!.turn, t);
      motion.advance(t);
      const now = where(t);
      turned ||= motion.turning(t).angles.some(Boolean);
      for (const i of side) {
        const end = posesOf(start)[i].at[axis] > 0 ? 1 : 0;
        off[end] = Math.max(off[end], angleBetween(first[i], now[i]) / DEGREE);
        jump[end] = Math.max(jump[end], angleBetween(before[i], now[i]) / DEGREE);
      }
      before = now;
    }
    const state = quarters.reduce(applyTurn, start);
    return {
      off, jump, turned,
      // In the end the picture is the cube as it says it is, held as its gyro says.
      isRight: readBack(motion.pieces) === state && motion.state === state && angleBetween(motion.orientation, gyro(9_999)) < 0.01 && !motion.turning(9_999).angles.some(Boolean) && !motion.busy,
      away: angleBetween(HELD, motion.orientation) / DEGREE,
    };
  }
  const M = { face: 'L', quarters: 1, middle: true } as const;

  it('keeps both sides still through an M that is due, and turns only the middle', () => {
    // From a flick to a beginner's careful four seconds.
    for (const ms of [90, 180, 400, 1_200, 4_000]) {
      const { off, jump, isRight, away } = hands('M', { due: { ...M, face: readAlg('M', SOLVING_HOLD)[0].middle!.face }, ms });
      // The first few degrees could be anything, so the picture has followed them, and takes them back.
      expect([Math.max(...off) < 4, Math.max(...jump) < 2, isRight, Math.round(away)], `${ms} ms: ${off} ${jump}`).toEqual([true, true, true, 90]);
    }
  });

  it('does the same for M2, in one go or with a stop half way', () => {
    const due = { ...M, face: readAlg('M', SOLVING_HOLD)[0].middle!.face, quarters: 2 as const };
    for (const at of [undefined, [0.2, 0.24, 0.7, 0.74], [0.3, 0.8, 0.36, 0.86]]) {
      const { off, jump, isRight, away } = hands('M2', { due, ms: 320, at });
      expect([Math.max(...off) < 3, Math.max(...jump) < 2, isRight, Math.round(away)], `${off} ${jump}`).toEqual([true, true, true, 180]);
    }
  });

  it('knows an M that nobody asked for by its two sides and the gyro, and takes the sides back without a jump', () => {
    for (const text of ['M', "M'", 'S', "E'"]) {
      for (const ms of [120, 200, 500]) {
        const { off, jump, isRight } = hands(text, { ms });
        // By the time the first side is reported the picture has followed the gyro about half of the way.
        expect([Math.max(...off) < 62, Math.max(...jump) < 9, isRight], `${text} in ${ms} ms: ${off} ${jump}`).toEqual([true, true, true]);
      }
    }
  });

  it('draws two layers in one hand as two layers: the side opposite stays', () => {
    for (const text of ['f', "f'", 'r', "u'", 'l', 'f2']) {
      const [step] = readAlg(text, SOLVING_HOLD);
      const stays = ['R', 'U', 'F'].includes(step.turns[0].face) ? 1 : 0;
      const due = hands(text, { due: { ...step.wide!, wide: true }, ms: text.endsWith('2') ? 320 : 180 });
      expect([due.off[stays] < 3, due.jump[stays] < 2, due.off[1 - stays] > 80, due.isRight], `${text}, due: ${due.off} ${due.jump}`).toEqual([true, true, true, true]);
      if (text.endsWith('2')) continue;
      const free = hands(text);
      expect([free.off[stays] < 62, free.jump[stays] < 9, free.off[1 - stays] > 80, free.isRight], `${text}: ${free.off} ${free.jump}`).toEqual([true, true, true, true]);
    }
  });

  it('ends right when the gyro says nothing until both sides are reported, and draws the middle for one side of a slice that is due', () => {
    // Two hands may be turning two sides. A real cube's gyro says that the core went round within one reading of the first
    // side's report, so a side waits for that reading and no longer: with readings that say nothing, both are drawn turning
    // until the gyro says otherwise, whether a slice is likely or not. The picture ends right all the same.
    for (const likely of [true, false]) {
      const late = hands('M', { gyroLate: true, likely });
      expect([Math.max(...late.off) <= 91, late.isRight], `${late.off}`).toEqual([true, true]);
    }
    const due = hands('M', { gyroLate: true, due: { ...M, face: readAlg('M', SOLVING_HOLD)[0].middle!.face }, at: [0.2, 0.9] });
    expect([Math.max(...due.off) < 3, due.isRight], `${due.off}`).toEqual([true, true]);
  });

  it('shows two sides turned by two hands as that, once the gyro has not moved', () => {
    const { off, isRight, away } = hands('M', { twist: 0 });
    expect([Math.min(...off) > 80, isRight, Math.round(away)]).toEqual([true, true, 0]);
    // With one of them due, as in a scramble, they're never taken for the middle.
    const asked = hands('M', { twist: 0, due: { face: 'R', quarters: 1 } });
    expect([Math.max(...asked.jump) < 30, asked.isRight]).toEqual([true, true]);
  });

  it('turns the whole cube when that is what the hand does, and a side when that is all', () => {
    const whole = hands('x', { ms: 220 });
    expect([whole.turned, whole.isRight, Math.round(whole.away)]).toEqual([false, true, 90]);
    // A slice was due, but they turned the cube: it shows as a slice for a moment and then as what it was.
    const instead = hands('x', { ms: 220, due: M });
    expect([instead.isRight, Math.round(instead.away), Math.max(...instead.jump) < 9]).toEqual([true, 90, true]);
    const side = hands('R', { twist: 0 });
    expect([Math.max(...side.off) > 80, Math.min(...side.off) < 1, side.isRight]).toEqual([true, true, true]);
    // A side, and the cube tilted a little while it turns.
    const tilted = hands('R', { twist: 12 * DEGREE });
    expect([Math.max(...tilted.off) > 80, Math.min(...tilted.off) < 13, tilted.isRight]).toEqual([true, true, true]);
  });
});
