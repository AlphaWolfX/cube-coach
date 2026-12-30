export interface Quat { x: number; y: number; z: number; w: number }

const STILL_DEGREES = 10;
const STILL_FOR_MS = 300;
const OVER_DEGREES = 140;
const BACK_DEGREES = 35;
const BACK_WITHIN_MS = 1_600;
const HOLD_MS = 200;
/** With fewer readings than this, a gap in the signal could look like a movement. */
const FEWEST_READINGS = 5;

/** Degrees between two ways of holding the cube, 0 to 180. A pose and its negative are the same pose. */
export function degreesBetween(a: Quat, b: Quat): number {
  const length = (q: Quat) => Math.hypot(q.x, q.y, q.z, q.w);
  const cos = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w) / (length(a) * length(b) || 1);
  return (2 * Math.acos(Math.min(1, cos)) * 180) / Math.PI;
}

/**
 * Notices the cube being tipped over and back in one go.
 *
 * Only compares poses within that one movement, because the cube's idea of
 * where it points drifts. It works with as few as ten readings a second.
 */
export class TipOver {
  /** The pose the cube is resting in, or was in before it moved. */
  private rest: { q: Quat; since: number; until: number } | null = null;
  private moving = false;
  private readings = 0;
  private furthest = 0;
  private backAt: number | null = null;

  /** When to call `check` if no reading comes first. */
  get dueAt(): number | null { return this.backAt === null ? null : this.backAt + HOLD_MS; }

  reset(): void {
    this.rest = null;
    this.stopMoving();
  }

  add(q: Quat, now: number): void {
    const { rest } = this;
    if (!rest) {
      this.restHere(q, now);
      return;
    }
    const away = degreesBetween(rest.q, q);
    if (!this.moving) {
      if (away <= STILL_DEGREES) {
        rest.until = now;
        return;
      }
      if (rest.until - rest.since < STILL_FOR_MS) {
        this.restHere(q, now);
        return;
      }
      this.moving = true;
    }
    this.readings++;
    this.furthest = Math.max(this.furthest, away);
    // Only a wobble: it's at rest again, and can be tipped over from here.
    if (this.furthest < OVER_DEGREES && away <= STILL_DEGREES) {
      this.restHere(rest.q, now);
      return;
    }
    if (this.furthest < OVER_DEGREES || away > BACK_DEGREES) this.backAt = null;
    else this.backAt ??= now;
    if ((this.backAt ?? now) - rest.until > BACK_WITHIN_MS) this.restHere(q, now);
  }

  check(now: number): boolean {
    return this.dueAt !== null && now >= this.dueAt && this.readings >= FEWEST_READINGS;
  }

  private restHere(q: Quat, now: number): void {
    this.rest = { q, since: now, until: now };
    this.stopMoving();
  }

  private stopMoving(): void {
    this.moving = false;
    this.readings = 0;
    this.furthest = 0;
    this.backAt = null;
  }
}
