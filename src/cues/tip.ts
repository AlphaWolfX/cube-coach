export interface Quat { x: number; y: number; z: number; w: number }

const STILL_DEGREES = 10;
const STILL_FOR_MS = 300;
const OVER_DEGREES = 140;
const BACK_DEGREES = 35;
/** Turning it over to look at the bottom takes longer than this... */
const BACK_WITHIN_MS = 1_100;
/** ...or holds it still there for this long. */
const LOOKED_FOR_MS = 400;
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
 * Notices the cube being tipped over and straight back in one go.
 *
 * Only compares poses within that one movement, because the cube's idea of
 * where it points drifts. It works with as few as ten readings a second.
 */
export class TipOver {
  /** About where the cube is pointing now, and since when. */
  private spot: { q: Quat; since: number } | null = null;
  /** Where it was last held still, until when. Tipping it over starts and ends here. */
  private rest: { q: Quat; until: number } | null = null;
  private readings = 0;
  private furthest = 0;
  private backAt: number | null = null;

  /** When to call `check` if no reading comes first. */
  get dueAt(): number | null { return this.backAt === null ? null : this.backAt + HOLD_MS; }

  reset(): void {
    this.spot = null;
    this.restHere(null);
  }

  add(q: Quat, now: number): void {
    if (!this.spot || degreesBetween(this.spot.q, q) > STILL_DEGREES) this.spot = { q, since: now };
    // Tipping over starts from wherever it was last still, however it got there.
    const enough = this.furthest < OVER_DEGREES ? STILL_FOR_MS : LOOKED_FOR_MS;
    if (this.backAt === null && now - this.spot.since >= enough) this.restHere({ q: this.spot.q, until: now });
    const { rest } = this;
    if (!rest || rest.until === now) return;
    const away = degreesBetween(rest.q, q);
    this.readings++;
    this.furthest = Math.max(this.furthest, away);
    if (this.furthest < OVER_DEGREES || away > BACK_DEGREES) this.backAt = null;
    else this.backAt ??= now;
    if ((this.backAt ?? now) - rest.until > BACK_WITHIN_MS) this.restHere(null);
  }

  check(now: number): boolean {
    return this.dueAt !== null && now >= this.dueAt && this.readings >= FEWEST_READINGS;
  }

  private restHere(rest: typeof this.rest): void {
    this.rest = rest;
    this.readings = 0;
    this.furthest = 0;
    this.backAt = null;
  }
}
