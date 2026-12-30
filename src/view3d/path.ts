/** The way a piece has to go, drawn like the arrow for a turn. */
import {
  BufferAttribute, BufferGeometry, GreaterDepth, Group, LessEqualDepth, Mesh, type ShaderMaterial, type Vector3,
} from 'three';
import type { Face, Vec } from '../cube/state';
import { arrowMaterial } from './arrow';
import { DISTANCE } from './look';
import type { Path } from './painter';
import { pathPoints } from './points';
import { type Quat, invert, rotate } from './quat';

const POINTS = 40;
/** Thinner than the arrow for a turn, and the shader draws in that one's measures. */
const SCALE = 0.7;
const HALF_WIDTH = 0.42;
/** It's straight over a stretch as long as the head, or that would bend. */
const STRAIGHT = 0.3;
/** Drawn this much nearer, or one of its rims would dip into a side that's seen from very flat. */
const NEARER = 0.4;
/** How much is left of it where it goes on behind the cube. */
const BEHIND = 0.34;

/** A strip along these points as they look from here, so that it's as wide everywhere, with distances along and across it for the shader to draw the arrow in. */
function strip(points: readonly Vec[], toCamera: Quat): { position: Float32Array; along: Float32Array; length: number } {
  const [position, along] = [new Float32Array(points.length * 6), new Float32Array(points.length * 4)];
  const back = invert(toCamera);
  const seen = points.map((point) => rotate(toCamera, point));
  /** On the glass, so to speak, as large as things are in the middle of the cube. */
  const flat = seen.map(([x, y, z]) => [x, y].map((v) => (v * DISTANCE) / (DISTANCE - z)));
  let total = 0;
  const at = flat.map(([x, y], i) => (total += i ? Math.hypot(x - flat[i - 1][0], y - flat[i - 1][1]) : 0));
  const reach = Math.min(STRAIGHT, total / 2);
  const pointAt = (length: number): number[] => {
    const i = Math.min(flat.length - 2, Math.max(0, at.findLastIndex((v) => v <= length)));
    const share = (length - at[i]) / (at[i + 1] - at[i] || 1);
    return flat[i].map((v, k) => v + (flat[i + 1][k] - v) * share);
  };
  flat.forEach(([x, y], i) => {
    const middle = Math.min(total - reach, Math.max(reach, at[i]));
    const [from, to] = [pointAt(middle - reach), pointAt(middle + reach)];
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const half = (HALF_WIDTH * SCALE) / (Math.hypot(dx, dy) || 1);
    const depth = seen[i][2] + NEARER;
    const smaller = (DISTANCE - depth) / DISTANCE;
    position.set([-half, half].flatMap((by) => rotate(back, [(x - dy * by) * smaller, (y + dx * by) * smaller, depth])), i * 6);
    along.set([at[i] / SCALE, -HALF_WIDTH, at[i] / SCALE, HALF_WIDTH], i * 4);
  });
  return { position, along, length: total / SCALE };
}

/** One for each piece, twice: as it is where nothing's in front of it, and faint where the cube is. */
export class Paths {
  readonly group = new Group();
  private readonly all: Mesh<BufferGeometry, ShaderMaterial>[][] = [];

  constructor(private readonly shared: Record<string, { value: unknown }>, private readonly colours: Record<Face, Vector3>) {}

  show(paths: readonly Path[], toCamera: Quat): void {
    while (this.all.length < paths.length) this.all.push(this.add());
    this.group.visible = paths.length > 0;
    this.all.forEach(([front, behind], i) => {
      const path = paths[i];
      front.visible = behind.visible = !!path;
      if (!path) return;
      const { position, along, length } = strip(pathPoints(path, POINTS), toCamera);
      const { geometry } = front;
      (geometry.getAttribute('position') as BufferAttribute).copyArray(position).needsUpdate = true;
      (geometry.getAttribute('along') as BufferAttribute).copyArray(along).needsUpdate = true;
      for (const { material: { uniforms } } of [front, behind]) {
        uniforms.uLength.value = length * path.reach;
        uniforms.uColour.value = this.colours[path.colour];
      }
      front.material.uniforms.uAlpha.value = path.strength;
      behind.material.uniforms.uAlpha.value = path.strength * BEHIND;
    });
  }

  dispose(): void {
    for (const { geometry, material } of this.all.flat()) { geometry.dispose(); material.dispose(); }
  }

  private add(): Mesh<BufferGeometry, ShaderMaterial>[] {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(POINTS * 6), 3));
    geometry.setAttribute('along', new BufferAttribute(new Float32Array(POINTS * 4), 2));
    geometry.setIndex(Array.from({ length: POINTS - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    return [LessEqualDepth, GreaterDepth].map((depthFunc) => {
      const mesh = new Mesh(geometry, Object.assign(arrowMaterial(this.shared), { depthFunc }));
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      this.group.add(mesh);
      return mesh;
    });
  }
}
