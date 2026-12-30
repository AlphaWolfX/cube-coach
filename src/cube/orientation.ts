import { Matrix4, Quaternion, Vector3 } from 'three';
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

  /** The nearest of the 24 ways to hold a cube. */
  grip(): Grip {
    const q = this.current();
    const up = facing(q, new Vector3(0, 1, 0), FACES);
    // Held at an angle, one side can be nearest to both.
    return { up, front: facing(q, new Vector3(0, 0, 1), FACES.filter((face) => Math.abs(dot(face, up)) < 0.5)) };
  }
}

/** How a cube held exactly this way is drawn. */
export function drawnAs({ up, front }: Grip): Quaternion {
  const [y, z] = [new Vector3(...NORMALS[up]), new Vector3(...NORMALS[front])];
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z), y, z).transpose());
}

const dot = (a: Face, b: Face): number => new Vector3(...NORMALS[a]).dot(new Vector3(...NORMALS[b]));

function facing(q: Quaternion, direction: Vector3, faces: readonly Face[]): Face {
  const score = (face: Face) => new Vector3(...NORMALS[face]).applyQuaternion(q).dot(direction);
  return faces.reduce((best, face) => (score(face) > score(best) ? face : best));
}
