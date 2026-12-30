import { Quaternion, Vector3 } from 'three';
import { FACES, NORMALS, type Face } from './state';

export interface RawQuaternion { x: number; y: number; z: number; w: number }

/** Which cube faces point up and towards you. */
export interface Grip { up: Face; front: Face }

/**
 * Turns the cube's gyro readings into "how the cube is held, as you see it".
 *
 * The cube only knows its rotation relative to an arbitrary start, so you hold
 * it white up, green front once and that reading becomes zero.
 */
export class Orientation {
  private zero: Quaternion | null = null;
  private latest: Quaternion | null = null;

  /** GAN axes (+X red, +Y blue, +Z white) to view axes (+x red, +y white, +z green). */
  private static fromGan(q: RawQuaternion): Quaternion {
    return new Quaternion(q.x, q.z, -q.y, q.w).normalize();
  }

  update(raw: RawQuaternion): Quaternion {
    this.latest = Orientation.fromGan(raw);
    this.zero ??= this.latest.clone();
    return this.current();
  }

  /** Call while the cube is held white up, green front. */
  recentre(): void {
    this.zero = this.latest?.clone() ?? null;
  }

  current(): Quaternion {
    if (!this.latest || !this.zero) return new Quaternion();
    return this.zero.clone().invert().multiply(this.latest);
  }

  grip(): Grip {
    const q = this.current();
    return { up: facing(q, new Vector3(0, 1, 0)), front: facing(q, new Vector3(0, 0, 1)) };
  }
}

function facing(q: Quaternion, direction: Vector3): Face {
  let best: Face = 'U';
  let score = -Infinity;
  for (const face of FACES) {
    const s = new Vector3(...NORMALS[face]).applyQuaternion(q).dot(direction);
    if (s > score) { score = s; best = face; }
  }
  return best;
}
