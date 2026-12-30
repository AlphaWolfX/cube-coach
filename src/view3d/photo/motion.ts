/** Turns and tilts over time. No clock of its own: callers pass the time in milliseconds. */
import { SOLVED, type Face, type Turn, applyTurn } from '../../cube/state';
import type { Quat } from './matrix';

/** A quarter turn takes this long, and less when more are waiting. */
const TURN_MS = 110;
/** The tilt closes most of the distance to a new reading in this time. */
const FOLLOW_MS = 50;

export const STILL: Quat = { x: 0, y: 0, z: 0, w: 1 };
const settle = (p: number) => 1 - (1 - p) ** 3;

function between(a: Quat, b: Quat, t: number): Quat {
  const near = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const q = { x: a.x + (b.x * near - a.x) * t, y: a.y + (b.y * near - a.y) * t, z: a.z + (b.z * near - a.z) * t, w: a.w + (b.w * near - a.w) * t };
  const l = Math.hypot(q.x, q.y, q.z, q.w);
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
}
const apart = (a: Quat, b: Quat) => 1 - Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);

export interface Pose {
  state: string;
  markTurns: number;
  /** The layer part-way through a turn, from 0 up to but not including 1 clockwise quarter past `state`. */
  face: Face | null;
  turned: number;
  held: Quat;
}

export class Motion {
  private state = SOLVED;
  private markTurns = 0;
  private playing: { face: Face; quarters: number; started: number } | null = null;
  private readonly waiting: Turn[] = [];
  private scrub: { face: Face; progress: number } | null = null;
  private held = STILL;
  private target = STILL;
  /** When things last moved, or null after a rest. */
  private last: number | null = null;

  /** `markTurns` is how far the white centre has twisted, if known. A state alone doesn't say. */
  show(state: string, markTurns = this.markTurns): void {
    this.playing = this.scrub = null;
    this.waiting.length = 0;
    this.state = state;
    this.markTurns = markTurns;
  }

  turn(turn: Turn): void {
    this.scrub = null;
    this.waiting.push(turn);
  }

  setTurn(face: Face, progress: number): void {
    this.finish();
    this.scrub = progress ? { face, progress } : null;
  }

  hold(to: Quat, atOnce = false): void {
    this.target = to;
    if (atOnce) this.held = to;
  }

  /** Moves everything to where it should be now. Returns whether anything is still moving. */
  advance(now: number): boolean {
    while (this.playing || this.waiting.length) {
      if (!this.playing) {
        const { face, quarters } = this.waiting.shift()!;
        this.playing = { face, quarters: quarters === 3 ? -1 : quarters, started: now };
      }
      if (now - this.playing.started < this.length) break;
      const started = this.playing.started + this.length;
      this.commit(this.playing.face, this.playing.quarters);
      this.playing = null;
      if (this.waiting.length) {
        const { face, quarters } = this.waiting.shift()!;
        this.playing = { face, quarters: quarters === 3 ? -1 : quarters, started };
      }
    }
    // After a rest there's no telling how long ago the new angle came in, so start gently.
    const gone = this.last === null ? 8 : Math.min(100, Math.max(0, now - this.last));
    if (this.held !== this.target) {
      this.held = between(this.held, this.target, 1 - Math.exp(-gone / FOLLOW_MS));
      if (apart(this.held, this.target) < 1e-8) this.held = this.target;
    }
    const moving = !!this.playing || this.held !== this.target;
    this.last = moving ? now : null;
    return moving;
  }

  pose(now: number): Pose {
    const { held } = this;
    const turning = this.scrub ?? (this.playing && {
      face: this.playing.face,
      progress: this.playing.quarters * settle(Math.max(0, Math.min(1, (now - this.playing.started) / this.length))),
    });
    if (!turning) return { state: this.state, markTurns: this.markTurns, face: null, turned: 0, held };
    // Whole quarters are part of the state. What's left is always a clockwise part, which is all the stored light covers.
    const { face, progress } = turning;
    let whole = Math.floor(progress + 1e-6);
    const turned = Math.max(0, progress - whole);
    whole = ((whole % 4) + 4) % 4;
    return {
      state: whole ? applyTurn(this.state, { face, quarters: whole as Turn['quarters'] }) : this.state,
      markTurns: (this.markTurns + (face === 'U' ? whole : 0)) % 4,
      face: turned > 1e-5 ? face : null, turned, held,
    };
  }

  private get length(): number {
    return (TURN_MS * (Math.abs(this.playing!.quarters) === 2 ? 1.4 : 1)) / (1 + this.waiting.length);
  }

  private commit(face: Face, quarters: number): void {
    const q = ((quarters % 4) + 4) % 4;
    this.state = applyTurn(this.state, { face, quarters: q as Turn['quarters'] });
    if (face === 'U') this.markTurns = (this.markTurns + q) % 4;
  }

  private finish(): void {
    if (this.playing) this.commit(this.playing.face, this.playing.quarters);
    for (const { face, quarters } of this.waiting) this.commit(face, quarters);
    this.playing = null;
    this.waiting.length = 0;
  }
}
