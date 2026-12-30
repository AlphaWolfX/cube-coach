import type { Vec } from '../cube/state';

/** A rotation. The same shape as gyro readings and three.js quaternions, so either can be passed in. */
export interface Quat { x: number; y: number; z: number; w: number }

export const STILL: Quat = { x: 0, y: 0, z: 0, w: 1 };
export const DEGREE = Math.PI / 180;

export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Does b first, then a. */
export const multiply = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});

export const invert = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

export function around(axis: Vec, angle: number): Quat {
  const s = Math.sin(angle / 2);
  return { x: axis[0] * s, y: axis[1] * s, z: axis[2] * s, w: Math.cos(angle / 2) };
}

export function rotate(q: Quat, v: Vec): Vec {
  const u: Vec = [q.x, q.y, q.z];
  const t = cross(u, v);
  const c = cross(u, t);
  return [v[0] + 2 * (q.w * t[0] + c[0]), v[1] + 2 * (q.w * t[1] + c[1]), v[2] + 2 * (q.w * t[2] + c[2])];
}

export function normalise(q: Quat): Quat {
  const l = Math.hypot(q.x, q.y, q.z, q.w);
  return l ? { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l } : STILL;
}

/** Radians between two rotations. */
export function angleBetween(a: Quat, b: Quat): number {
  const d = multiply(invert(a), b);
  return 2 * Math.atan2(Math.hypot(d.x, d.y, d.z), Math.abs(d.w));
}

/** Part of the way from a to b, the short way round. */
export function between(a: Quat, b: Quat, share: number): Quat {
  if (share <= 0) return a;
  if (share >= 1) return b;
  const d = multiply(b, invert(a));
  const flip = d.w < 0 ? -1 : 1;
  const s = Math.hypot(d.x, d.y, d.z);
  if (s < 1e-9) return b;
  const half = Math.atan2(s, d.w * flip) * share;
  const k = (Math.sin(half) / s) * flip;
  return multiply({ x: d.x * k, y: d.y * k, z: d.z * k, w: Math.cos(half) }, a);
}

/** The rotation that takes x to the first direction, y to the second and z to the third. */
export function fromAxes(x: Vec, y: Vec, z: Vec): Quat {
  const trace = x[0] + y[1] + z[2];
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    return { w: s / 4, x: (y[2] - z[1]) / s, y: (z[0] - x[2]) / s, z: (x[1] - y[0]) / s };
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]);
    return { w: (y[2] - z[1]) / s, x: s / 4, y: (y[0] + x[1]) / s, z: (z[0] + x[2]) / s };
  }
  if (y[1] > z[2]) {
    const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]);
    return { w: (z[0] - x[2]) / s, x: (y[0] + x[1]) / s, y: s / 4, z: (z[1] + y[2]) / s };
  }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
  return { w: (x[1] - y[0]) / s, x: (z[0] + x[2]) / s, y: (z[1] + y[2]) / s, z: s / 4 };
}
