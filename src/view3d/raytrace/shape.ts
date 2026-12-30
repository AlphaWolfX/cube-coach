/**
 * The exact shape of the three kinds of piece, and grids of points on them.
 *
 * Every piece is one unit wide and centred on its own origin, in its own axes:
 * a corner points out along +x +y +z, an edge along +x +z, a centre along +z.
 * All three are convex (dimples aside), which is what makes the tracing in
 * `trace.ts` exact: distance along a ray is then a convex function, so
 * Newton's method walks straight to the surface without ever overshooting.
 */
export const HALF = 0.4945;
export const ROUND = 0.05;
export const CROWN = 0.014;
export const TONGUE = { radius: 0.39, power: 2.4 };
export const CAP = {
  half: 0.4895, radius: 0.4, power: 2.25, top: 0.503, round: 0.06, dome: 0.045, bottom: 0.42,
  dimple: 0.31, dimpleRadius: 0.065, dimpleRound: 0.012,
};
export const CORE_RADIUS = 1.15;

/** 0 is the core in the middle; otherwise the number of outward sides. */
export type Kind = 0 | 1 | 2 | 3;
export type P3 = [number, number, number];

/** Rounded meeting of several flat or curved sides, each given as "how far outside". */
function rounded(sides: number[], r: number): number {
  let sum = 0;
  let most = -Infinity;
  for (const s of sides) {
    sum += Math.max(s + r, 0) ** 2;
    most = Math.max(most, s + r);
  }
  return Math.sqrt(sum) + Math.min(most, 0) - r;
}

function superRound(a: number, b: number, r: number, p: number): number {
  const u = a + r;
  const v = b + r;
  return (Math.max(u, 0) ** p + Math.max(v, 0) ** p + 1e-12) ** (1 / p) + Math.min(Math.max(u, v), 0) - r;
}

/** Signed distance (close to it) from a point to a piece, without the centre's dimples. */
export function distance(kind: Kind, [x, y, z]: P3): number {
  if (kind === 0) return Math.hypot(x, y, z) - CORE_RADIUS;
  if (kind === 3) {
    return rounded([
      z - HALF + CROWN * (x * x + y * y), x - HALF + CROWN * (y * y + z * z), y - HALF + CROWN * (x * x + z * z),
      -x - HALF, -y - HALF, -z - HALF,
    ], ROUND);
  }
  if (kind === 2) {
    const tongue = (a: number) => superRound(-a - HALF, Math.abs(y) - HALF, TONGUE.radius, TONGUE.power);
    return rounded([
      z - HALF + CROWN * (x * x + y * y), x - HALF + CROWN * (y * y + z * z), Math.max(tongue(x), tongue(z)),
    ], ROUND);
  }
  const side = superRound(Math.abs(x) - CAP.half, Math.abs(y) - CAP.half, CAP.radius, CAP.power);
  return Math.max(rounded([z - CAP.top + CAP.dome * (x * x + y * y), side], CAP.round), -z - CAP.bottom);
}

export function normal(kind: Kind, p: P3): P3 {
  const e = 1e-4;
  const g = [0, 1, 2].map((i) => {
    const a: P3 = [...p];
    const b: P3 = [...p];
    a[i] += e;
    b[i] -= e;
    return distance(kind, a) - distance(kind, b);
  });
  const l = Math.hypot(...g) || 1;
  return [g[0] / l, g[1] / l, g[2] / l];
}

/**
 * Each piece is wrapped in six square charts, one per axis direction, like a
 * globe drawn on a die. `s` runs -1..1 across a chart and is packed towards the
 * rounded rims, where light changes fastest. The shaders use the same formula.
 */
export const WARP = 0.75;
export const pack = (u: number): number => u * (WARP + (1 - WARP) * u ** 8);
export function unpack(s: number): number {
  let u = s;
  for (let i = 0; i < 12; i++) u -= (pack(u) - s) / (WARP + (1 - WARP) * 9 * u ** 8);
  return u;
}

/** Charts in the order +x -x +y -y +z -z. */
export function chartPoint(kind: Kind, chart: number, s: number, t: number): P3 {
  const axis = chart >> 1;
  const d: P3 = [0, 0, 0];
  d[axis] = chart & 1 ? -1 : 1;
  d[(axis + 1) % 3] = unpack(s);
  d[(axis + 2) % 3] = unpack(t);
  // Newton from outside a convex shape never overshoots.
  let k = kind === 0 ? 3 : 1.2;
  for (let i = 0; i < 30; i++) {
    const at = (m: number) => distance(kind, [d[0] * m, d[1] * m, d[2] * m]);
    const f = at(k);
    const slope = (at(k + 1e-5) - at(k - 1e-5)) / 2e-5;
    const step = f / Math.max(slope, 0.05);
    k -= step;
    if (Math.abs(step) < 1e-7) break;
  }
  return [d[0] * k, d[1] * k, d[2] * k];
}

/**
 * Points and normals for every kind and chart, laid out as 6 charts across and 4 kinds down.
 * `spot` says where the points sit along a chart; by default they're evenly spread, as texels are.
 */
export function pointGrid(size: number, spot = (_: number, i: number) => (2 * i) / (size - 1) - 1): { points: Float32Array; normals: Float32Array; width: number; height: number;
} {
  const width = 6 * size;
  const height = 4 * size;
  const points = new Float32Array(width * height * 4);
  const normals = new Float32Array(width * height * 4);
  for (let kind = 0; kind < 4; kind++) {
    for (let chart = 0; chart < 6; chart++) {
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          const p = chartPoint(kind as Kind, chart, spot(kind, i), spot(kind, j));
          const at = ((kind * size + j) * width + chart * size + i) * 4;
          points.set(p, at);
          normals.set(normal(kind as Kind, p), at);
        }
      }
    }
  }
  return { points, normals, width, height };
}

/**
 * The mesh only finds which pixels a piece covers; the shader then slides each one onto the
 * exact surface. So it needs few triangles, placed where an outline can bend: with these it's
 * never more than a quarter of a pixel out, and usually a twentieth. Few and large ones are also quicker to fill.
 */
const FLAT = [0, 0, 0, 0, 0, 0.3, 0.6, 0.9, 0.925, 0.95, 0.975, 1];
const OVAL = [0, 0.275, 0.355, 0.445, 0.53, 0.615, 0.7, 0.77, 0.84, 0.9, 0.95, 1];
export const MESH_STEPS = 2 * (OVAL.length - 1);
export const meshGrid = () => pointGrid(MESH_STEPS + 1, (kind, i) => {
  const k = i - MESH_STEPS / 2;
  return Math.sign(k) * pack((kind === 3 ? FLAT : OVAL)[Math.abs(k)]);
});
