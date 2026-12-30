import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HALF, KINDS, SCALE, read } from '../src/view3d/model/file';
import { distance, mesh } from '../src/view3d/model/shape';

const bytes = readFileSync(new URL('../src/view3d/model/pieces.bin', import.meta.url));
const model = read(new Uint8Array(bytes).buffer);
const COUNT = { corner: 8, edge: 12, centre: 6 };
/** The sides of each piece that show when the cube is solved, and one that can't. */
const SHOWN = { corner: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], edge: [[1, 0, 0], [0, 0, 1]], centre: [[0, 0, 1]] };

describe('the model', () => {
  it('is small enough for a phone', () => {
    const triangles = KINDS.reduce((sum, kind) => sum + (model[kind].index.length / 3) * COUNT[kind], 0);
    expect(triangles).toBeLessThan(60_000);
    expect(bytes.length).toBeLessThan(120_000);
  });

  it('has rims round enough to catch the light', () => {
    // On the diagonal between two flat sides, a rounding of this radius starts 0.41 of it before the sharp corner would be.
    const radius = (from: (v: number) => number) => {
      let v = HALF;
      while (from(v) > 0) v -= 1e-4;
      return ((HALF - v) * Math.SQRT2) / (Math.SQRT2 - 1);
    };
    expect(radius((v) => distance('corner', v, 0, v))).toBeGreaterThan(0.065);
    expect(radius((v) => distance('edge', v, 0, v))).toBeGreaterThan(0.065);
  });

  for (const kind of KINDS) {
    const { position, normal, index, seen, light, gaps } = model[kind];
    const point = (i: number) => [0, 1, 2].map((k) => position[i * 3 + k] / SCALE);
    const out = (i: number) => [0, 1, 2].map((k) => normal[i * 3 + k] / 32_767);
    const all = Array.from({ length: light.length }, (_, i) => i);

    it(`has a ${kind} made from the current shape`, () => {
      const { points, triangles } = mesh(kind);
      const sorted = (corners: ArrayLike<number>) => Array.from({ length: corners.length / 3 }, (_, t) => [0, 1, 2].map((k) => corners[t * 3 + k]).join()).sort();
      expect(sorted(index)).toEqual(sorted(triangles));
      points.forEach((p, i) => p.forEach((v, k) => expect(Math.abs(v - point(i)[k])).toBeLessThan(1e-4)));
    });

    it(`has a ${kind} that keeps inside its own space, facing outwards`, () => {
      for (const i of all) {
        // Only a centre's cap may stand a hair above the rest.
        point(i).forEach((v, k) => expect(Math.abs(v)).toBeLessThan(kind === 'centre' && k === 2 ? 0.504 : 0.5));
        expect(Math.hypot(...out(i))).toBeCloseTo(1, 3);
      }
      for (let t = 0; t < index.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => point(index[t + k]));
        const [u, v] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        expect(n.reduce((sum, x, k) => sum + x * out(index[t])[k], 0)).toBeGreaterThan(0);
      }
    });

    it(`has a ${kind} with its hidden triangles last`, () => {
      const lit = (t: number) => [0, 1, 2].some((k) => light[index[t + k]] > 0);
      for (let t = seen; t < index.length; t += 3) expect(lit(t)).toBe(false);
      expect(seen).toBeLessThan(index.length);
      // Every coloured side is among the ones drawn.
      for (const way of SHOWN[kind]) {
        for (let t = seen; t < index.length; t += 3) {
          expect(point(index[t]).reduce((sum, v, k) => sum + v * way[k], 0)).toBeLessThan(0.47);
        }
      }
    });

    it(`has a ${kind} lit where it shows and dark in the gaps, until a layer turns away`, () => {
      const along = (i: number, way: number[]) => out(i).reduce((sum, v, k) => sum + v * way[k], 0);
      for (const way of SHOWN[kind]) {
        const flat = all.filter((i) => along(i, way) > 0.9995);
        expect(flat.length).toBeGreaterThan(12);
        for (const i of flat) expect(light[i] / 255).toBeGreaterThan(0.97);
      }
      const inside = kind === 'centre' ? [1, 0, 0] : [-1, 0, 0];
      // Deep between two pieces, away from the openings.
      const deep = all.filter((i) => along(i, inside) > 0.999 && Math.abs(point(i)[1]) < 0.29 && point(i)[2] < 0.29);
      expect(deep.length).toBeGreaterThan(3);
      for (const i of deep) {
        expect(light[i] / 255).toBeLessThan(0.1);
        expect(gaps[i * 4]).toBeGreaterThanOrEqual(light[i]);
      }
      expect(Math.max(...deep.map((i) => gaps[i * 4] / 255))).toBeGreaterThan(0.5);
    });
  }
});
