/**
 * The shape of the three kinds of piece, as distance functions, and the meshes made from them.
 * Measured from photos of a GAN16 ui MagLev MAX. One piece is 1 unit wide and centred on 0.
 *
 * A corner's coloured sides face +x, +y and +z, an edge's +x and +z, a centre's +z.
 * Only the bake uses this file; the app loads the finished meshes.
 */
export type Kind = 'corner' | 'edge' | 'centre';
export type Point = [number, number, number];

/** Half the width of a piece. The rest of the half unit is the hairline gap. */
export const HALF = 0.4945;
/** Radius where two faces of a piece meet. */
const SOFT = 0.04;
/** Radius of the corner piece's inner edges, which face the centres. */
const INNER_SOFT = 0.07;
/** How much a face bulges, so that reflections slide over it. */
const CROWN = 0.014;
/** Edge piece: the two rounded corners of the D, as radius and squareness (2 is a circle). */
const TONGUE = { radius: 0.39, power: 2.4 };
const CAP = { half: 0.4895, radius: 0.4, power: 2.25, top: 0.503, dome: 0.045, soft: 0.05, depth: 0.42 };

/** The inside of several planes at once, rounded where they meet. */
function join(radius: number, ...planes: number[]): number {
  let outside = 0;
  let most = -Infinity;
  for (const plane of planes) {
    const d = plane + radius;
    if (d > 0) outside += d * d;
    if (d > most) most = d;
  }
  return Math.sqrt(outside) + Math.min(most, 0) - radius;
}

/** Two planes meeting in a squarish curve. */
function joinPower(a: number, b: number, radius: number, power: number): number {
  const u = a + radius;
  const v = b + radius;
  return (Math.max(u, 0) ** power + Math.max(v, 0) ** power + 1e-12) ** (1 / power)
    + Math.min(Math.max(u, v), 0) - radius;
}

/** Distance from a piece's surface: negative inside. */
export function distance(kind: Kind, x: number, y: number, z: number): number {
  const crown = (out: number, a: number, b: number) => out - HALF + CROWN * (a * a + b * b);
  if (kind === 'corner') {
    return join(SOFT, crown(x, y, z), crown(y, x, z), crown(z, x, y),
      join(INNER_SOFT, -x - HALF, -y - HALF, -z - HALF));
  }
  if (kind === 'edge') {
    const side = Math.abs(y) - HALF;
    const tongue = (a: number) => joinPower(-a - HALF, side, TONGUE.radius, TONGUE.power);
    return join(SOFT, crown(z, x, y), crown(x, y, z), Math.max(tongue(x), tongue(z)));
  }
  const side = joinPower(Math.abs(x) - CAP.half, Math.abs(y) - CAP.half, CAP.radius, CAP.power);
  return Math.max(join(CAP.soft, z - CAP.top + CAP.dome * (x * x + y * y), side), -z - CAP.depth);
}

export function slope(kind: Kind, [x, y, z]: Point): Point {
  const e = 4e-4;
  const g: Point = [
    distance(kind, x + e, y, z) - distance(kind, x - e, y, z),
    distance(kind, x, y + e, z) - distance(kind, x, y - e, z),
    distance(kind, x, y, z + e) - distance(kind, x, y, z - e),
  ];
  const length = Math.hypot(...g) || 1;
  return [g[0] / length, g[1] / length, g[2] / length];
}

/** Grid lines that put `steps` even angles into a rounding of this radius, then the given lines, measured from the rim in. */
const rim = (radius: number, steps: number): number[] =>
  Array.from({ length: steps + 1 }, (_, i) => radius * (1 - Math.tan(((steps - i) * Math.PI) / 4 / steps)));

function lines(low: number[], middle: number[], high: number[]): number[] {
  return [...low.map((d) => d - HALF), ...middle, ...high.map((d) => HALF - d).reverse()];
}

const OUTER = [...rim(SOFT, 3), 0.085, 0.15];
const mirror = (half: number[]): number[] => [...half.map((v) => -v).reverse(), ...half];
const GRID: Record<Kind, readonly [number[], number[], number[]]> = (() => {
  const corner = lines([...rim(INNER_SOFT, 2), 0.13, 0.26], [0, 0.2], OUTER);
  const tongue = lines([...rim(SOFT, 2), 0.1, 0.19, 0.3], [0, 0.2], OUTER);
  const across = mirror([0, 0.12, 0.22, 0.32, 0.4, ...rim(SOFT, 2).map((d) => HALF - d).reverse()]).filter((v, i, all) => i === 0 || v !== all[i - 1]);
  const cap = mirror([0, 0.12, 0.22, 0.32, 0.39, ...rim(CAP.soft, 2).map((d) => CAP.half - d).reverse()]).filter((v, i, all) => i === 0 || v !== all[i - 1]);
  const height = [-CAP.depth, -0.1, 0.12, 0.27, 0.36, 0.42, ...rim(CAP.soft, 3).map((d) => 0.4945 - d).reverse()];
  return { corner: [corner, corner, corner], edge: [tongue, across, tongue], centre: [cap, cap, height] };
})();

/** Pulls the square corner of a grid onto a squarish curve. */
function pull(a: number, b: number, radius: number, power: number): [number, number] {
  const u = Math.max(a + radius, 0);
  const v = Math.max(b + radius, 0);
  if (!u || !v) return [a, b];
  const scale = Math.max(u, v) / (u ** power + v ** power) ** (1 / power);
  return [u * scale - radius, v * scale - radius];
}

function place(kind: Kind, grid: Point): Point {
  let [x, y, z] = grid;
  if (kind === 'centre') {
    const [a, b] = pull(Math.abs(x) - CAP.half, Math.abs(y) - CAP.half, CAP.radius, CAP.power);
    [x, y] = [Math.sign(x) * (a + CAP.half), Math.sign(y) * (b + CAP.half)];
  } else if (kind === 'edge') {
    const [a, b] = pull(-x - HALF, Math.abs(y) - HALF, TONGUE.radius, TONGUE.power);
    const [c, d] = pull(-z - HALF, Math.abs(y) - HALF, TONGUE.radius, TONGUE.power);
    [x, z] = [-(a + HALF), -(c + HALF)];
    y = Math.sign(y) * (Math.min(b, d) + HALF);
  }
  const point: Point = [x, y, z];
  for (let i = 0; i < 8; i++) {
    const d = distance(kind, ...point);
    const n = slope(kind, point);
    for (let k = 0; k < 3; k++) point[k] -= d * n[k];
  }
  return point;
}

export interface Mesh { points: Point[]; normals: Point[]; triangles: number[] }

/** A box grid moved onto the surface. Lines crowd where the surface curves, so few triangles look smooth. */
export function mesh(kind: Kind): Mesh {
  const grid = GRID[kind];
  const points: Point[] = [];
  const triangles: number[] = [];
  const seen = new Map<string, number>();
  const vertex = (axis: number, side: number, i: number, j: number): number => {
    const at = [0, 0, 0];
    at[axis] = side ? grid[axis].length - 1 : 0;
    at[(axis + 1) % 3] = i;
    at[(axis + 2) % 3] = j;
    const key = at.join();
    let index = seen.get(key);
    if (index === undefined) {
      index = points.length;
      seen.set(key, index);
      points.push(place(kind, at.map((line, k) => grid[k][line]) as Point));
    }
    return index;
  };
  const apart = (a: number, b: number) => Math.hypot(...points[a].map((v, k) => v - points[b][k]));
  for (let axis = 0; axis < 3; axis++) {
    for (const side of [0, 1]) {
      // The underside of a centre can never be seen.
      if (kind === 'centre' && axis === 2 && !side) continue;
      for (let i = 0; i < grid[(axis + 1) % 3].length - 1; i++) {
        for (let j = 0; j < grid[(axis + 2) % 3].length - 1; j++) {
          const quad = [vertex(axis, side, i, j), vertex(axis, side, i + 1, j), vertex(axis, side, i + 1, j + 1), vertex(axis, side, i, j + 1)];
          if (!side) quad.reverse();
          const [a, b, c, d] = quad;
          triangles.push(...(apart(a, c) <= apart(b, d) ? [a, b, c, a, c, d] : [a, b, d, b, c, d]));
        }
      }
    }
  }
  return { points, normals: points.map((p) => slope(kind, p)), triangles };
}
