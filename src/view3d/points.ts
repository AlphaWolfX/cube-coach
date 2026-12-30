/** Where a piece's way goes: from the sticker that shows, close over the cube, to the one of the place it goes to. */
import type { Vec } from '../cube/state';
import type { Path } from './painter';
import { around, cross, dot, rotate } from './quat';

/** How far it floats above the stickers, and how much further halfway. */
const LIFT = 0.13;
const RISE = 0.2;

const scale = (v: Vec, by: number): Vec => [v[0] * by, v[1] * by, v[2] * by];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const unit = (v: Vec): Vec => scale(v, 1 / Math.hypot(...v));
/** How far the outside of the cube is in this direction, as if its edges were well rounded. */
const outside = (d: Vec): number => 1.5 / d.reduce((sum, v) => sum + Math.abs(v) ** 8, 0) ** (1 / 8);

/** The points it goes through, evenly spread between two stickers' middles. */
export function pathPoints({ from, to, over }: Pick<Path, 'from' | 'to' | 'over'>, count: number): Vec[] {
  // Between two sides of the same outer layer it stays in that layer, going round it.
  const level = [0, 1, 2].find((k) => Math.abs(from[k]) === 1 && from[k] === to[k]
    && [from, to].every((end) => end.every((v, i) => i === k || v === 0 || Math.abs(v) === 1.5)));
  const height = [0, 1, 2].map((k) => (k === level ? from[k] : 0)) as unknown as Vec;
  const [start, end] = [from, to].map((point) => add(point, scale(height, -1)));
  const [a, b] = [unit(start), unit(end)];
  const angle = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
  const isOpposite = angle > Math.PI - 0.01;
  // Straight up and down there's no way past that is nearer than another, but any will do.
  const side = level === undefined ? over : add(over, scale(height, -dot(over, height)));
  const axes = [cross(a, isOpposite ? side : b), cross(a, [0, 1, 0]), cross(a, [1, 0, 0])];
  const axis = unit(axes.find((one) => Math.hypot(...one) > 0.05) ?? axes[2]);
  return Array.from({ length: count }, (_, i) => {
    const p = i / (count - 1);
    const d = rotate(around(axis, p * angle), a);
    // Its ends lie on the stickers, wherever those are on their sides.
    const ends = (1 - p) * (Math.hypot(...start) - outside(a)) + p * (Math.hypot(...end) - outside(b));
    return add(height, scale(d, outside(d) + ends + LIFT + RISE * Math.sin(Math.PI * p) * Math.min(1, angle)));
  });
}
