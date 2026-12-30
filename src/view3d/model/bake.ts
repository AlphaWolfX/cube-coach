/**
 * Works out, ahead of time, how much light reaches every point of every piece, and saves it with the
 * meshes in pieces.bin. Run it again after changing shape.ts: node src/view3d/model/bake.mjs
 *
 * For each point it sends out rays and sees which other pieces are in the way. Pieces beyond each
 * neighbouring layer are counted apart, so the light is also right once that layer has turned away.
 */
import { PIECE_GAPS } from '../pieces';
import { write } from './file';
import { type Kind, type Point, distance, mesh } from './shape';

const RAYS = 2048;
const CORE = 1.15;
const HOME: Record<Kind, Point> = { corner: [1, 1, 1], edge: [1, 0, 1], centre: [0, 0, 1] };

interface Neighbour { slot: Point; kind: Kind; toLocal(x: number, y: number, z: number): Point }

function neighbours(): Neighbour[] {
  const all: Neighbour[] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    const slot: Point = [x, y, z];
    const out = [0, 1, 2].filter((k) => slot[k]);
    const flat = [0, 1, 2].filter((k) => !slot[k]);
    if (!out.length) continue;
    // Which axis of the slot plays x, y and z for the piece. The shapes are symmetric, so mirroring is fine.
    const [a, b, c] = out.length === 3 ? [0, 1, 2] : out.length === 2 ? [out[0], flat[0], out[1]] : [flat[0], flat[1], out[0]];
    const s = slot.map((v) => v || 1);
    all.push({
      slot,
      kind: out.length === 3 ? 'corner' : out.length === 2 ? 'edge' : 'centre',
      toLocal: (...p) => { const q = p.map((v, k) => (v - slot[k]) * s[k]); return [q[a], q[b], q[c]]; },
    });
  }
  return all;
}
const ALL = neighbours();

/** Does a ray hit the piece? Steps along it by the distance to the surface. */
function hits(piece: Neighbour, from: Point, ray: Point): boolean {
  let near = 0;
  let far = 6;
  for (let k = 0; k < 3; k++) {
    const a = (piece.slot[k] - 0.51 - from[k]) / ray[k];
    const b = (piece.slot[k] + 0.51 - from[k]) / ray[k];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  for (let t = near, i = 0; t < far && i < 64; i++) {
    const d = distance(piece.kind, ...piece.toLocal(from[0] + ray[0] * t, from[1] + ray[1] * t, from[2] + ray[2] * t));
    if (d < 5e-4) return true;
    t += Math.max(d * 0.95, 1e-3);
  }
  return false;
}

function hitsCore(from: Point, ray: Point): boolean {
  const b = from[0] * ray[0] + from[1] * ray[1] + from[2] * ray[2];
  const c = from[0] ** 2 + from[1] ** 2 + from[2] ** 2 - CORE * CORE;
  return c < 0 || (b < 0 && b * b > c);
}

/** Evenly spread directions around the normal, more of them straight out, as light falls on a matte surface. */
function spread(n: Point): Point[] {
  const side: Point = Math.abs(n[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0];
  const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a: Point): Point => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
  const u = unit(cross(n, side));
  const v = cross(n, u);
  return Array.from({ length: RAYS }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / RAYS);
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const [a, b, c] = [r * Math.cos(angle), r * Math.sin(angle), Math.sqrt(1 - r * r)];
    return [0, 1, 2].map((k) => u[k] * a + v[k] * b + n[k] * c + 1e-9) as Point;
  });
}

function bake(kind: Kind) {
  const { points, normals, triangles } = mesh(kind);
  const home = HOME[kind];
  const others = ALL.filter(({ slot }) => slot.some((v, k) => v !== home[k]) && slot.every((v, k) => Math.abs(v - home[k]) < 2));
  const across = PIECE_GAPS[kind].map((gap) => others.map(({ slot }) => slot.some((v, k) => gap[k] && (v - home[k]) * gap[k] > 0)));
  const light: number[][] = [];
  const open: Point[] = [];
  points.forEach((p, i) => {
    const n = normals[i];
    const from = p.map((v, k) => v + home[k] + n[k] * 1e-3) as Point;
    let clear = 0;
    const clearWithout = PIECE_GAPS[kind].map(() => 0);
    const mean: Point = [0, 0, 0];
    for (const ray of spread(n)) {
      if (hitsCore(from, ray)) continue;
      const blockers = others.flatMap((piece, k) => (hits(piece, from, ray) ? [k] : []));
      if (!blockers.length) { clear++; ray.forEach((v, k) => { mean[k] += v; }); }
      across.forEach((gone, g) => { if (blockers.every((k) => gone[k])) clearWithout[g]++; });
    }
    light.push([clear, ...clearWithout, ...Array(4 - clearWithout.length).fill(clear)].map((v) => v / RAYS));
    const length = Math.hypot(...mean);
    open.push(length ? mean.map((v) => v / length) as Point : n);
  });
  // Triangles no light can reach can't be seen either, until a layer turns.
  const all = Array.from({ length: triangles.length / 3 }, (_, t) => triangles.slice(t * 3, t * 3 + 3));
  const seen = all.filter((corners) => corners.some((i) => light[i][0] > 0));
  const hidden = all.filter((corners) => corners.every((i) => light[i][0] === 0));
  return { points, normals, light, open, triangles: [...seen, ...hidden].flat(), seen: seen.length * 3 };
}

export const bakeAll = (): Uint8Array => write({ corner: bake('corner'), edge: bake('edge'), centre: bake('centre') });
