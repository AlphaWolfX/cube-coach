export interface Quat { x: number; y: number; z: number; w: number }

/** Any kind of quaternion as a plain one of its own. Spreading one with getters would copy none of them. */
export const plain = ({ x, y, z, w }: Quat): Quat => ({ x, y, z, w });

/** Radians between two ways of holding something. */
export const angleBetween = (a: Quat, b: Quat): number =>
  2 * Math.acos(Math.min(1, Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w)));

/** `q`, and then turned by `by`. */
export const turnedBy = (by: Quat, q: Quat): Quat => ({
  x: by.w * q.x + by.x * q.w + by.y * q.z - by.z * q.y,
  y: by.w * q.y - by.x * q.z + by.y * q.w + by.z * q.x,
  z: by.w * q.z + by.x * q.y - by.y * q.x + by.z * q.w,
  w: by.w * q.w - by.x * q.x - by.y * q.y - by.z * q.z,
});

const EVERY_MS = 33;
/** Smaller movements than this (about 1.5 degrees) aren't worth a sample... */
const STILL = Math.cos((0.75 * Math.PI) / 180);
/** ...unless this long has passed. */
const AT_LEAST_EVERY_MS = 1_000;

/** Records how the cube is held, skipping readings that say nothing new. */
export class TiltLog {
  private samples: { at: number; q: Quat }[] = [];

  add(at: number, q: Quat): void {
    const last = this.samples[this.samples.length - 1];
    if (last) {
      const gap = at - last.at;
      const same = Math.abs(q.x * last.q.x + q.y * last.q.y + q.z * last.q.z + q.w * last.q.w) > STILL;
      if (gap < EVERY_MS || (same && gap < AT_LEAST_EVERY_MS)) return;
    }
    this.samples.push({ at, q: plain(q) });
  }

  /** What was recorded was seen from the wrong side, by this much. */
  correct(by: Quat): void {
    for (const sample of this.samples) sample.q = turnedBy(by, sample.q);
  }

  forgetBefore(at: number): void {
    const keep = this.samples.findIndex((sample) => sample.at >= at);
    // Keep the last one before the cut, because it still says how the cube was held.
    if (keep > 1) this.samples.splice(0, keep - 1);
  }

  /** Flat and in whole numbers, to keep saved solves small. With `from`, without what was before. */
  pack(zero: number, from = -Infinity): number[] {
    const thousandths = (v: number) => Math.round(v * 1_000);
    // The last one before it still says how the cube was held then.
    const kept = this.samples.filter(({ at }, i) => at >= from || !(this.samples[i + 1]?.at <= from));
    return kept.flatMap(({ at, q }) =>
      [Math.round(at - zero), thousandths(q.x), thousandths(q.y), thousandths(q.z), thousandths(q.w)]);
  }
}
