import { describe, expect, it } from 'vitest';
import { FACELETS, FACES, SOLVED, applyTurn, applyTurns, isSolved, type Face } from '../src/cube/state';
import { HOLDS, cubeFace } from '../src/cube/hold';
import { whoIsWhere } from '../src/view3d/raytrace/index';
import { holdRotation } from '../src/view3d/raytrace/motion';
import {
  SceneData, about, apply, cellOf, compose, fitFlux, flux, fromQuaternion, kindOf, layers, seatOf, slotOf,
} from '../src/view3d/raytrace/scene';
import { chartPoint, distance, normal, type Kind, type P3 } from '../src/view3d/raytrace/shape';
import { STUDIO, type Triple } from '../src/view3d/raytrace/studio';

let seed = 11;
const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)];
const scramble = () => applyTurns(SOLVED, Array.from({ length: 20 }, () => pick(FACES) + pick(['', '2', "'"])).join(' '));
const near = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

/** The letter shown on each outside spot, read from where the pieces really are. */
function drawn(scene: SceneData): Map<string, string> {
  const seen = new Map<string, string>();
  const all = layers(scene.turning);
  for (let slot = 0; slot < 27; slot++) {
    const cell = cellOf(slot);
    const layer = all.find((l) => cell.every((v, i) => v >= l.low[i] && v <= l.high[i]))!;
    const { turned, sides } = seatOf(scene.state, slot);
    sides.forEach((facelet, side) => {
      if (facelet < 0) return;
      const place = [...apply(layer.turned, cell), ...apply(layer.turned, turned[side])];
      seen.set(place.map((v) => Math.round(v) + 0).join(), scene.state[facelet]);
    });
  }
  return seen;
}
const spot = (i: number) => [...FACELETS[i].position, ...FACELETS[i].normal].map((v) => v + 0).join();

describe('the traced cube', () => {
  it('shows every sticker where the cube says it is', () => {
    for (const state of [SOLVED, scramble(), scramble()]) {
      const scene = new SceneData(4);
      scene.state = state;
      const seen = drawn(scene);
      expect(seen.size).toBe(54);
      for (let i = 0; i < 54; i++) expect(seen.get(spot(i))).toBe(state[i]);
    }
  });

  it('ends every turn where the cube says it does', () => {
    for (const face of FACES) {
      const scene = new SceneData(4);
      scene.state = scramble();
      scene.turning = [{ face, quarters: 1 }];
      const after = applyTurn(scene.state, { face, quarters: 1 });
      const seen = drawn(scene);
      for (let i = 0; i < 54; i++) expect(seen.get(spot(i))).toBe(after[i]);
    }
  });

  it('sits every edge and corner so that it stays itself through a turn', () => {
    for (const face of FACES) {
      const before = scramble();
      const after = applyTurn(before, { face, quarters: 1 });
      const layer = layers([{ face, quarters: 1 }])[1];
      for (let slot = 0; slot < 27; slot++) {
        const cell = cellOf(slot);
        if (kindOf(slot) < 2 || !cell.every((v, i) => v >= layer.low[i] && v <= layer.high[i])) continue;
        const then = slotOf(apply(layer.turned, cell));
        const [a, b] = [seatOf(before, slot), seatOf(after, then)];
        expect(a.sides.map((i) => before[i])).toEqual(b.sides.map((i) => after[i]));
        for (let i = 0; i < 3; i++) expect(near(apply(layer.turned, a.turned[i]), b.turned[i])).toBe(true);
      }
    }
  });

  it('puts the held faces up and in front', () => {
    for (const hold of HOLDS) {
      const r = holdRotation(hold);
      for (const [held, to] of [['U', [0, 1, 0]], ['F', [0, 0, 1]], ['R', [1, 0, 0]]] as const) {
        const { normal: n } = FACELETS.find((_, i) => i === FACES.indexOf(cubeFace(hold, held)) * 9)!;
        expect(near(apply(r, n as Triple), to)).toBe(true);
      }
    }
  });

  it('knows which piece is in each slot', () => {
    const home = whoIsWhere(SOLVED);
    expect(home.size).toBe(26);
    expect(home.get(slotOf([0, 1, 1]))).toBe('FU');
    const state = applyTurns(SOLVED, 'F');
    expect(isSolved(state)).toBe(false);
    expect(whoIsWhere(state).get(slotOf([1, 0, 1]))).toBe('FU');
    expect([...whoIsWhere(scramble()).values()].sort()).toEqual([...home.values()].sort());
  });

  it('lights a cube the same whatever it showed before', () => {
    const pose = (scene: SceneData) => {
      scene.state = applyTurns(SOLVED, "R U2 F' L");
      scene.hold = about([1, 0, 0], 0.4);
      scene.turning = [{ face: 'R', quarters: 0.3 }];
      scene.coloured = null;
      scene.update(400, 400);
      return [...scene.block.data, scene.lit, scene.seen, ...scene.tiles.slice(0, scene.lit * 4)];
    };
    const straight = pose(new SceneData(4));
    const used = new SceneData(4);
    for (let i = 0; i < 6; i++) {
      used.state = scramble();
      used.hold = compose(about([0, 1, 0], random() * 6), about([1, 0, 0], random() * 6));
      const face: Face = pick(FACES);
      used.turning = i % 2 ? [{ face, quarters: random() }] : [];
      used.coloured = i % 3 ? new Set([1, 5, 9]) : null;
      used.update(300, 500);
    }
    expect(pose(used)).toEqual(straight);
  });
});

describe('the shapes behind it', () => {
  it('has its light map points on the surface, and normals that point out', () => {
    for (const kind of [1, 2, 3] as Kind[]) {
      for (let i = 0; i < 60; i++) {
        const p = chartPoint(kind, Math.floor(random() * 6), random() * 2 - 1, random() * 2 - 1);
        expect(Math.abs(distance(kind, p))).toBeLessThan(1e-5);
        const n = normal(kind, p);
        expect(distance(kind, p.map((v, k) => v + n[k] * 0.02) as P3)).toBeGreaterThan(0.01);
      }
    }
  });

  it('is convex, which the exact tracing relies on', () => {
    const at = (): P3 => [random() * 1.6 - 0.8, random() * 1.6 - 0.8, random() * 1.6 - 0.8];
    for (const kind of [1, 2, 3] as Kind[]) {
      for (let i = 0; i < 400; i++) {
        const a = at();
        const b = at();
        if (distance(kind, a) > 0 || distance(kind, b) > 0) continue;
        expect(distance(kind, a.map((v, k) => (v + b[k]) / 2) as P3)).toBeLessThan(0.002);
      }
    }
  });

  it('gives every slot a piece of its own kind, sitting square', () => {
    for (let slot = 0; slot < 27; slot++) {
      expect(slotOf(cellOf(slot))).toBe(slot);
      const { turned, sides } = seatOf(SOLVED, slot);
      expect(sides.filter((f) => f >= 0).length).toBe(kindOf(slot));
      expect(near(apply(turned, [1, 1, 1]).map(Math.abs), [1, 1, 1])).toBe(true);
    }
  });

  it('keeps rotations as rotations', () => {
    const r = fromQuaternion({ x: 0.2, y: -0.4, z: 0.1, w: 0.9 });
    expect(near(apply(compose(r, r), [1, 2, 3]), apply(r, apply(r, [1, 2, 3])))).toBe(true);
    expect(near(apply(about([0, 1, 0], Math.PI / 2), [0, 0, 1]), [1, 0, 0])).toBe(true);
  });

  it('works out panel light closely enough from its short formula', () => {
    for (const { at, size } of STUDIO.light.panels) {
      const l = Math.hypot(...at);
      const across = Math.hypot(at[0], at[2]);
      const u: Triple = [(at[2] / across) * (size[0] / 2), 0, (-at[0] / across) * (size[0] / 2)];
      const back = at.map((v) => v / l) as unknown as Triple;
      const half = size[1] / size[0];
      const v: Triple = [
        (back[1] * u[2] - back[2] * u[1]) * half, (back[2] * u[0] - back[0] * u[2]) * half, (back[0] * u[1] - back[1] * u[0]) * half,
      ];
      const fit = fitFlux(at, u, v);
      for (let i = 0; i < 40; i++) {
        const p: Triple = [random() * 3 - 1.5, random() * 3 - 1.5, random() * 3 - 1.5];
        const [x, y, z] = p;
        const t = [1, x, y, z, x * x, y * y, z * z, x * y, y * z, z * x];
        const exact = flux(p, at, u, v);
        const quick = [0, 1, 2].map((c) => fit.reduce((s, row, k) => s + row[c] * t[k], 0));
        expect(Math.hypot(...quick.map((q, c) => q - exact[c]))).toBeLessThan(0.03 * Math.hypot(...exact));
      }
    }
  });
});
