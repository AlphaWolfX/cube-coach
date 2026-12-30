import { NORMALS, SOLVED, applyTurn, type Face, type Turn } from '../../cube/state';
import { OPPOSITE, SOLVING_HOLD, type Hold } from '../../cube/hold';
import type { Turned } from './scene';
import type { Triple } from './studio';

const TURN_MS = 110;
const GLIDE_MS = 45;
/** Close enough to have arrived: the outermost corner is then a fifth of a pixel away. */
const ARRIVED = 1 - 2e-8;

export type Quaternion = [number, number, number, number];
type Layer = { face: Face; quarters: number };
/** A turn on its way from one angle to another, in quarters; `done` runs from 0 to 1. */
interface Playing { face: Face; from: number; to: number; done: number }

/** The rotation that takes the held up face to the top and the front face towards you. */
export function holdRotation({ up, front }: Hold): Turned {
  const u = NORMALS[up];
  const f = NORMALS[front];
  const r: Triple = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
  return [[r[0], u[0], f[0]], [r[1], u[1], f[1]], [r[2], u[2], f[2]]];
}

export function toQuaternion(m: Turned): Quaternion {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const q: Quaternion[] = [
    [1 + a - e - i, b + d, c + g, f - h], [b + d, 1 - a + e - i, f + h, g - c],
    [c + g, f + h, 1 - a - e + i, b - d], [f - h, g - c, b - d, 1 + a + e + i],
  ];
  return unit(q.reduce((x, y, k) => (y[k] > x.value ? { value: y[k], y } : x), { value: -1, y: q[0] }).y);
}

const unit = (q: Quaternion): Quaternion => q.map((v) => v / Math.hypot(...q)) as Quaternion;
const angle = ({ from, to, done }: Playing) => from + (to - from) * (1 - (1 - done) ** 2);

/** What the cube is doing: the turns being played and how it's held. Knows nothing of drawing. */
export class Motion {
  state = SOLVED;
  /** Quarter turns the white centre has made, so its mark can follow. */
  markTurns = 0;
  /** Layers that are part-way now: at most two, on opposite sides. */
  turning: Layer[] = [];
  held = toQuaternion(holdRotation(SOLVING_HOLD));
  private target = this.held;
  private playing: Playing[] = [];
  /** With where a finger had left the layer, for the turn to carry on from. */
  private waiting: (Turn & { from: number })[] = [];
  private posed: Layer | null = null;

  show(state: string): void {
    this.state = state;
    this.playing = [];
    this.waiting = [];
    this.posed = null;
  }

  turn(turn: Turn): void {
    this.waiting.push({ ...turn, from: this.posed?.face === turn.face ? this.posed.quarters : 0 });
    this.posed = null;
  }

  setTurn(face: Face, progress: number): void {
    this.posed = progress ? { face, quarters: progress } : null;
  }

  hold(q: Quaternion): void {
    if (Math.hypot(...q)) this.target = unit(q);
  }

  jumpTo(hold: Hold): void {
    this.target = this.held = toQuaternion(holdRotation(hold));
  }

  /** Moves everything on by some milliseconds. False once all is still. */
  step(elapsed: number): boolean {
    const turning = this.play(elapsed);
    const gliding = this.glide(elapsed);
    return turning || gliding;
  }

  private play(elapsed: number): boolean {
    this.start();
    // Someone turning quickly shouldn't have to wait for the picture.
    const pace = (elapsed * (1 + this.waiting.length)) / TURN_MS;
    for (const p of this.playing) {
      p.done = Math.min(1, p.done + pace / Math.max(1, Math.abs(p.to - p.from) * 0.75));
      if (p.done === 1) this.finish(p);
    }
    this.playing = this.playing.filter((p) => p.done < 1);
    this.turning = this.playing.map((p) => ({ face: p.face, quarters: angle(p) }));
    if (!this.turning.length && this.posed) this.turning = [this.posed];
    return this.playing.length > 0 || this.waiting.length > 0;
  }

  /** Starts every waiting turn that can go now: the same layer again, or the opposite one. */
  private start(): void {
    while (this.waiting.length) {
      const { face, quarters, from } = this.waiting[0];
      const by = quarters === 3 ? -1 : quarters;
      const same = this.playing.find((p) => p.face === face);
      if (same) Object.assign(same, { from: angle(same), to: same.to + by, done: 0 });
      else if (this.playing.every((p) => OPPOSITE[p.face] === face)) this.playing.push({ face, from, to: by, done: 0 });
      else return;
      this.waiting.shift();
    }
  }

  private finish({ face, to }: Playing): void {
    const quarters = ((to % 4) + 4) % 4;
    if (!quarters) return;
    this.state = applyTurn(this.state, { face, quarters: quarters as Turn['quarters'] });
    if (face === 'U') this.markTurns = (this.markTurns + quarters) % 4;
  }

  private glide(elapsed: number): boolean {
    const { held, target } = this;
    const d = held.reduce((sum, v, i) => sum + v * target[i], 0);
    if (Math.abs(d) > ARRIVED) { this.held = target; return false; }
    const k = 1 - Math.exp(-elapsed / GLIDE_MS);
    // Exactly half a turn away either way round is as short, and a sign of 0 would never arrive.
    const side = d < 0 ? -1 : 1;
    this.held = unit(held.map((v, i) => v + (side * target[i] - v) * k) as Quaternion);
    return true;
  }
}
