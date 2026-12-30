/** Which stickers belong to which piece, and how a cube is held. */
import { type Hold, cubeFace } from '../../cube/hold';
import { CORNER_SLOTS, EDGE_SLOTS, NORMALS } from '../../cube/state';
import type { Quat } from './matrix';

const SLOTS = [...CORNER_SLOTS, ...EDGE_SLOTS, ...[4, 13, 22, 31, 40, 49].map((i) => [i])];
/** The same piece, whatever order its letters come in. */
const sorted = (faces: string) => [...faces].sort().join('');

/** 1 for each of the 54 stickers that keeps its colour. `what` names pieces by home faces, or says it for each sticker. */
export function litStickers(state: string, what: readonly string[] | readonly boolean[] | null): Float32Array {
  const lit = new Float32Array(54);
  if (!what) return lit.fill(1);
  if (what.length === 54 && typeof what[0] === 'boolean') return lit.map((_, i) => (what[i] ? 1 : 0));
  const wanted = new Set((what as readonly string[]).map(sorted));
  for (const slot of SLOTS) {
    if (wanted.has(sorted(slot.map((i) => state[i]).join('')))) for (const i of slot) lit[i] = 1;
  }
  return lit;
}

/** The rotation that brings the held up face to the top and the held front face towards you. */
export function holdQuat(hold: Hold): Quat {
  // The rows of the matrix are the held directions, in the cube's own axes.
  const [a, b, c] = [NORMALS[cubeFace(hold, 'R')], NORMALS[hold.up], NORMALS[hold.front]];
  const candidates: [number, number, number, number][] = [
    [c[1] - b[2], a[2] - c[0], b[0] - a[1], 1 + a[0] + b[1] + c[2]],
    [1 + a[0] - b[1] - c[2], b[0] + a[1], a[2] + c[0], c[1] - b[2]],
    [b[0] + a[1], 1 - a[0] + b[1] - c[2], c[1] + b[2], a[2] - c[0]],
    [a[2] + c[0], c[1] + b[2], 1 - a[0] - b[1] + c[2], b[0] - a[1]],
  ];
  const [x, y, z, w] = candidates.reduce((best, q) => (Math.hypot(...q) > Math.hypot(...best) ? q : best));
  const l = Math.hypot(x, y, z, w);
  return { x: x / l, y: y / l, z: z / l, w: w / l };
}
