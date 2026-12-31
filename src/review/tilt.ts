import { Matrix4, Quaternion, Vector3 } from 'three';
import { HOLDS, type Hold, cubeFace } from '../cube/hold';
import { type Face, NORMALS } from '../cube/state';

/** The cube's rotation at any moment, from white up and green in front. */
export type Pose = (time: number) => Quaternion;

const ROTATIONS = new Map(HOLDS.map((hold) => {
  const axes = (['R', 'U', 'F'] as const).map((held) => new Vector3(...NORMALS[cubeFace(hold, held)]));
  return [hold.up + hold.front, new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(axes[0], axes[1], axes[2])).invert()];
}));

/** The rotation that brings a cube from white up and green in front to this hold. Don't change it: clone it. */
export const holdRotation = (hold: Hold): Quaternion => ROTATIONS.get(hold.up + hold.front)!;

/** Readings that say nothing new aren't stored, so after a gap the cube only moved just before the next one. */
const STILL_GAP_MS = 100;
const MOVED_BEFORE_MS = 50;
/** A reading is stored at least every second, so a longer silence means they stopped coming. */
const SILENT_MS = 1_500;
const SMOOTH_MS = 40;

/** How the cube was held at some moments, in order. */
export interface Tilt { times: number[]; poses: Quaternion[] }

/** Reads `Recording.tilt`. Null if the cube's tilt is missing for much of the first `length` milliseconds. */
export function readTilt(tilt: readonly number[], length: number): Tilt | null {
  const times: number[] = [];
  const poses: Quaternion[] = [];
  for (let i = 0; i + 4 < tilt.length; i += 5) {
    const pose = new Quaternion(tilt[i + 1], tilt[i + 2], tilt[i + 3], tilt[i + 4]);
    if (!pose.length() || tilt[i] < (times[times.length - 1] ?? -Infinity)) continue;
    pose.normalize();
    times.push(tilt[i]);
    poses.push(pose);
  }
  let silent = 0;
  for (let i = 0; i < times.length; i++) {
    const next = Math.min(times[i + 1] ?? Infinity, length);
    silent += Math.max(0, next - Math.max(0, times[i] + SILENT_MS));
  }
  return times.length < 2 || times[0] > SILENT_MS || silent > length / 5 ? null : { times, poses };
}

/** How it was held at any moment. */
export function poseBetween({ times, poses }: Tilt): Pose {
  const at = (time: number): Quaternion => {
    const after = firstAfter(times, time);
    if (after === 0) return poses[0].clone();
    if (after === times.length) return poses[after - 1].clone();
    const next = times[after];
    const from = next - times[after - 1] > STILL_GAP_MS ? next - MOVED_BEFORE_MS : times[after - 1];
    return poses[after - 1].clone().slerp(poses[after], Math.max(0, (time - from) / (next - from)));
  };
  // Evens out the jumps from standing still to moving.
  return (time) => at(time - SMOOTH_MS).slerp(at(time + SMOOTH_MS), 0.5).slerp(at(time), 0.5);
}

/** The middle of the cube goes with a slice. It has gone with one if it turned this far, in degrees: a quarter reads as 60 to 95. */
const WENT_ROUND = 55;
/** And round the line through the two sides that were turned, not some other way: this is how close to it, as a cosine. */
const ROUND_THOSE_SIDES = 0.9;
/** The gyro's readings come about every 90 ms and a little late, so look from before the first side to after the second, twice. */
const AROUND_MS = [[-200, 120], [-200, 200]];

/**
 * Whether the middle of the cube turned with two opposite sides, the first of which arrived at `first` and the other at
 * `second`: then that was a slice made with the fingers, and not one side after the other. `face` is either of the two.
 */
export function middleWentRound(pose: Pose, face: Face, first: number, second: number): boolean {
  const line = new Vector3(...NORMALS[face]);
  return AROUND_MS.some(([before, after]) => {
    const turned = pose(first + before).invert().multiply(pose(second + after));
    const degrees = (2 * Math.acos(Math.min(1, Math.abs(turned.w))) * 180) / Math.PI;
    return degrees >= WENT_ROUND && Math.abs(new Vector3(turned.x, turned.y, turned.z).normalize().dot(line)) >= ROUND_THOSE_SIDES;
  });
}

/** Place of the first number above `value` in a sorted list. */
export function firstAfter(sorted: readonly number[], value: number): number {
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] > value) high = middle;
    else low = middle + 1;
  }
  return low;
}

const EVERY_MS = 10_000;
const WINDOW_MS = 10_000;
const ENOUGH = 6;

/**
 * Finds what to put in front of every pose to straighten it: `correction(t) × pose(t)`.
 *
 * While turning, people hold the cube close to one of the 24 straight ways. If the cube was
 * centred at the wrong moment, or the gyro drifts, every pose is off by the same rotation,
 * so this looks for the one that brings the poses at `times` closest to straight, again and
 * again through the solve. It can't tell which of the 24 is the right one: see `readHolds`.
 */
export function straighten(pose: Pose, times: readonly number[]): Pose {
  const poses = times.map(pose);
  const last = times[times.length - 1] ?? 0;
  const centres: number[] = [];
  const corrections: Quaternion[] = [];
  let correction = new Quaternion();
  for (let centre = Math.min(EVERY_MS, last / 2); ; centre += EVERY_MS) {
    const near = poses.filter((_, i) => Math.abs(times[i] - centre) <= WINDOW_MS);
    if (near.length >= Math.min(ENOUGH, poses.length)) {
      correction = straightenAll(near, correction);
      centres.push(centre);
      corrections.push(correction);
    }
    if (centre + WINDOW_MS >= last) break;
  }
  if (!centres.length) return () => new Quaternion();
  return (time) => {
    const after = firstAfter(centres, time);
    if (after === 0) return corrections[0].clone();
    if (after === centres.length) return corrections[after - 1].clone();
    const share = (time - centres[after - 1]) / (centres[after] - centres[after - 1]);
    return corrections[after - 1].clone().slerp(corrections[after], share);
  };
}

function straightenAll(poses: readonly Quaternion[], start: Quaternion): Quaternion {
  let correction = start.clone();
  for (let round = 0; round < 15; round++) {
    let sum = { x: 0, y: 0, z: 0, w: 0 };
    for (const pose of poses) {
      const now = correction.clone().multiply(pose);
      const straight = nearest(now);
      // The further off, the less it says: the cube was probably on its way somewhere.
      const weight = Math.max(0.05, 1 - (now.angleTo(straight) / (Math.PI / 4)) ** 2);
      const needed = straight.clone().multiply(pose.clone().invert());
      const sign = needed.dot(correction) < 0 ? -weight : weight;
      sum = { x: sum.x + sign * needed.x, y: sum.y + sign * needed.y, z: sum.z + sign * needed.z, w: sum.w + sign * needed.w };
    }
    const next = new Quaternion(sum.x, sum.y, sum.z, sum.w).normalize();
    const moved = next.angleTo(correction);
    correction = next;
    if (moved < 0.001) break;
  }
  return correction;
}

const nearest = (pose: Quaternion): Quaternion => [...ROTATIONS.values()]
  .reduce((best, straight) => (Math.abs(straight.dot(pose)) > Math.abs(best.dot(pose)) ? straight : best));
