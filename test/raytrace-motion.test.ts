import { describe, expect, it } from 'vitest';
import { FACES, SOLVED, applyTurn, applyTurns, type Turn } from '../src/cube/state';
import { HOLDS, OPPOSITE } from '../src/cube/hold';
import { Motion, holdRotation, toQuaternion, type Quaternion } from '../src/view3d/raytrace/motion';

const FRAME = 1000 / 120;
const TURNS: Turn[] = FACES.flatMap((face) => ([1, 2, 3] as const).map((quarters) => ({ face, quarters })));
const same = (a: Quaternion, b: Quaternion) => Math.abs(a.reduce((sum, v, i) => sum + v * b[i], 0));
/** The angle between two ways of holding the cube, in degrees. */
const apart = (a: Quaternion, b: Quaternion) => (Math.acos(Math.min(1, same(a, b))) * 360) / Math.PI;

/** Runs until all is still, checking that nothing jumps on the way. */
function settle(motion: Motion): void {
  for (let frame = 0; frame < 200; frame++) {
    const before = new Map(motion.turning.map((l) => [l.face, l.quarters]));
    const { state, held } = motion;
    const moving = motion.step(FRAME);
    if (motion.state === state) {
      for (const { face, quarters } of motion.turning) {
        expect(Math.abs(quarters - (before.get(face) ?? quarters))).toBeLessThan(0.75);
      }
    }
    expect(apart(held, motion.held)).toBeLessThan(35);
    if (!moving) return;
  }
  throw new Error('Never stopped');
}

describe('how the traced cube moves', () => {
  it('reaches every hold from every other, exactly, and stops', () => {
    const holds = HOLDS.map((hold) => toQuaternion(holdRotation(hold)));
    for (const from of HOLDS) for (const to of holds) for (const sign of [1, -1]) {
      const motion = new Motion();
      motion.jumpTo(from);
      motion.hold(to.map((v) => v * sign) as Quaternion);
      settle(motion);
      expect(same(motion.held, to)).toBeCloseTo(1, 12);
      expect(motion.step(FRAME)).toBe(false);
    }
  });

  it('reaches holds half a turn away about any axis, or as good as', () => {
    for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.6, 0.8, 0], [0.48, 0.6, 0.64]]) for (const off of [0, 1e-9, -1e-9, 1e-3, -1e-3]) {
      const motion = new Motion();
      motion.jumpTo({ up: 'U', front: 'F' });
      motion.hold([...axis.map((v) => v * Math.cos(off)), Math.sin(off)] as Quaternion);
      settle(motion);
      expect(motion.step(FRAME)).toBe(false);
    }
  });

  it('follows a hold that keeps changing to the opposite one', () => {
    const motion = new Motion();
    for (let i = 0; i < 40; i++) {
      motion.hold(i % 2 ? [1, 0, 0, 0] : [0, 0, 0, 1]);
      motion.step(FRAME);
    }
    motion.hold([0, 1, 0, 0]);
    settle(motion);
    expect(motion.held).toEqual([0, 1, 0, 0]);
  });

  it('plays any two turns, the second at any moment of the first, without a jump', () => {
    for (const first of TURNS.filter(({ face }) => 'UR'.includes(face))) for (const second of TURNS) for (const frames of [0, 1, 6, 12, 13, 14, 30]) {
      const motion = new Motion();
      motion.hold([1, 0, 0, 0]);
      motion.turn(first);
      for (let i = 0; i < frames; i++) motion.step(FRAME);
      const before = motion.turning.find((l) => l.face === second.face);
      motion.turn(second);
      motion.step(0.01);
      const after = motion.turning.find((l) => l.face === second.face);
      if (before && after) expect(after.quarters).toBeCloseTo(before.quarters, 2);
      settle(motion);
      expect(motion.state).toBe(applyTurn(applyTurn(SOLVED, first), second));
      expect(motion.turning).toEqual([]);
      const top = [first, second].reduce((n, { face, quarters }) => n + (face === 'U' ? quarters : 0), 0) % 4;
      expect(motion.markTurns).toBe(top);
    }
  });

  it('never shows more than two turning layers, and only opposite ones', () => {
    const motion = new Motion();
    const algorithm = "R L' R2 U D' U' D2 F B F' B' R R' U2 U2 L R";
    for (const text of algorithm.split(' ')) motion.turn({ face: text[0] as Turn['face'], quarters: text[1] === '2' ? 2 : text[1] ? 3 : 1 });
    for (let i = 0; motion.step(FRAME); i++) {
      expect(i).toBeLessThan(500);
      const [a, b] = motion.turning;
      if (b) expect(OPPOSITE[a.face]).toBe(b.face);
    }
    expect(motion.state).toBe(applyTurns(SOLVED, algorithm));
  });

  it('finishes a layer from where a finger left it', () => {
    const motion = new Motion();
    motion.setTurn('R', 0.6);
    motion.step(FRAME);
    motion.turn({ face: 'R', quarters: 1 });
    motion.step(FRAME);
    expect(motion.turning[0].quarters).toBeGreaterThan(0.6);
    settle(motion);
    expect(motion.state).toBe(applyTurns(SOLVED, 'R'));
    motion.setTurn('U', 0.3);
    motion.turn({ face: 'F', quarters: 2 });
    settle(motion);
    expect(motion.turning).toEqual([]);
  });

  it('goes to a half-turned layer that was asked for after a turn', () => {
    const motion = new Motion();
    motion.show(SOLVED);
    motion.turn({ face: 'U', quarters: 3 });
    motion.setTurn('U', 0.5);
    for (let i = 0; i < 100 && motion.step(16); i++);
    expect(motion.state).toBe(applyTurn(SOLVED, { face: 'U', quarters: 3 }));
    expect(motion.turning).toEqual([{ face: 'U', quarters: 0.5 }]);
  });

  it('forgets turns under way when it jumps to a state', () => {
    const motion = new Motion();
    motion.turn({ face: 'U', quarters: 2 });
    motion.turn({ face: 'R', quarters: 1 });
    motion.step(FRAME);
    const state = applyTurns(SOLVED, "F' L2");
    motion.show(state);
    expect(motion.step(FRAME)).toBe(false);
    expect(motion.state).toBe(state);
    expect(motion.markTurns).toBe(0);
  });

  it('copes with a frame that comes late', () => {
    const motion = new Motion();
    motion.hold([0, 0, 1, 0]);
    for (const turn of TURNS) motion.turn(turn);
    let state = SOLVED;
    for (const turn of TURNS) state = applyTurn(state, turn);
    for (let i = 0; motion.step(50); i++) expect(i).toBeLessThan(100);
    expect(motion.state).toBe(state);
  });
});
