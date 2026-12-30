/** Small 3 x 3 matrices, stored by column, and the 24 ways a cube can lie. */
import { FACELETS, NORMALS, type Face, type Vec } from '../../cube/state';

export type Triple = readonly [number, number, number];
/** Three columns: where x, y and z end up. */
export type Matrix = readonly [Triple, Triple, Triple];
export interface Quat { x: number; y: number; z: number; w: number }

export const IDENTITY: Matrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export const apply = ([a, b, c]: Matrix, [x, y, z]: Triple): Triple => [
  a[0] * x + b[0] * y + c[0] * z, a[1] * x + b[1] * y + c[1] * z, a[2] * x + b[2] * y + c[2] * z,
];
export const times = (m: Matrix, [a, b, c]: Matrix): Matrix => [apply(m, a), apply(m, b), apply(m, c)];
/** The way back: for a rotation, the same as its transpose. */
export const inverse = ([a, b, c]: Matrix): Matrix => [[a[0], b[0], c[0]], [a[1], b[1], c[1]], [a[2], b[2], c[2]]];
export const dot = (a: Triple, b: Triple): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Triple, b: Triple): Triple =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const scale = ([x, y, z]: Triple, k: number): Triple => [x * k, y * k, z * k];
export const plus = (a: Triple, b: Triple): Triple => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const unit = (v: Triple): Triple => scale(v, 1 / Math.hypot(...v));

/** Rotation about an axis, anticlockwise when the axis points at you. */
export function about(axis: Triple, angle: number): Matrix {
  const [x, y, z] = unit(axis);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    [t * x * x + c, t * x * y + s * z, t * x * z - s * y],
    [t * x * y - s * z, t * y * y + c, t * y * z + s * x],
    [t * x * z + s * y, t * y * z - s * x, t * z * z + c],
  ];
}

export function fromQuat({ x, y, z, w }: Quat): Matrix {
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)],
    [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)],
    [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)],
  ];
}

/** A layer turned clockwise, seen from outside, by this many quarter turns. */
export function spin(face: Face, quarters: number): Matrix {
  const m = about(NORMALS[face], -quarters * Math.PI / 2);
  return Number.isInteger(quarters) ? rounded(m) : m;
}

const tidy = (v: number) => Math.round(v) + 0;
export const rounded = ([a, b, c]: Matrix): Matrix =>
  [a, b, c].map((v) => [tidy(v[0]), tidy(v[1]), tidy(v[2])] as const) as unknown as Matrix;

const AXES = (['R', 'L', 'U', 'D', 'F', 'B'] as const).map((f) => NORMALS[f]);
/** Every rotation that brings a cube back onto itself. The same order as ROTATIONS in tools/photo/shape.py. */
export const ROTATIONS: readonly Matrix[] = AXES.flatMap((a) =>
  AXES.filter((b) => dot(a, b) === 0).map((b): Matrix => [a, b, rounded([cross(a, b), a, b])[0]]));

/** A number for each of the 27 directions to a piece, a side or an edge. */
const code = ([x, y, z]: Triple) => (Math.round(x) + 1) * 9 + (Math.round(y) + 1) * 3 + Math.round(z) + 1;
const INDEX = new Int8Array(27 * 27).fill(-1);
FACELETS.forEach(({ position, normal }, i) => { INDEX[code(position) * 27 + code(normal)] = i; });
/** The facelet at this place facing this way, or -1. */
export const faceletAt = (position: Triple, normal: Triple): number => INDEX[code(position) * 27 + code(normal)];

export const same = (a: Triple, b: Triple): boolean => code(a) === code(b);
export type { Vec };
