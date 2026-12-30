/**
 * Turning layers and turning the whole cube, as a function of time. No drawing and no clock of its own:
 * callers pass the time in milliseconds, so it can be tested without a browser.
 *
 * Turns arrive after they've happened, so they start fast and ease out, and a new one never waits long
 * for the last. The state always comes from the cube engine, so the picture can't drift from it.
 */
import { NORMALS, SOLVED, type Face, type Turn, type Vec, applyTurn } from '../cube/state';
import { type Pose, pieceIndex, posesOf } from './pieces';
import { DEGREE, type Quat, STILL, angleBetween, around, between, multiply, normalise, rotate } from './quat';

export type Axis = 0 | 1 | 2;

/** A quarter turn takes this long. */
export const TURN_MS = 110;
/** How fast a turn has to finish once another is waiting. */
const HURRY_MS = 30;
/** With more turns than this waiting, the oldest are done at once, so the picture stays close behind. */
const MOST_WAITING = 2;
/** Turning the whole cube, when no layer turns with it. */
const SWING_MS = 320;
/** The tilt closes most of the distance to a new reading in this time. */
const FOLLOW_MS = 60;
/** Readings closer than this to the last one are jitter, not movement. */
const JITTER = 0.3 * DEGREE;

/** Fast at first, then settling. For things that have already happened. */
export const settle = (p: number): number => 1 - (1 - p) ** 3;
/** Slow, fast, slow. For things the view does by itself. */
export const glide = (p: number): number => p * p * (3 - 2 * p);
const share = (now: number, start: number, ms: number) => (ms <= 0 ? 1 : Math.min(1, Math.max(0, (now - start) / ms)));

export const axisOf = (face: Face): Axis => NORMALS[face].findIndex((v) => v !== 0) as Axis;
/** 0 for the side on the negative end of its axis, 1 for the positive end. */
const endOf = (face: Face): 0 | 1 => (NORMALS[face][axisOf(face)] > 0 ? 1 : 0);
const faceAt = (axis: Axis, end: 0 | 1): Face => (['L', 'R', 'D', 'U', 'B', 'F'] as const)[axis * 2 + end];
export const axisVector = (axis: Axis): Vec => [0, 1, 2].map((k) => (k === axis ? 1 : 0)) as unknown as Vec;
/** A clockwise turn is anticlockwise seen from the other end. */
const signOf = (end: 0 | 1) => (end ? -1 : 1);

/** One layer going from one angle to another, in clockwise quarter turns. */
interface Sweep { from: number; to: number; start: number; ms: number }
interface Step { axis: Axis; quarters: [number, number]; ms: number; hold: Quat | null }
interface Active { axis: Axis; sweeps: [Sweep | null, Sweep | null] }

/** The whole cube going from one tilt to another. */
interface Swing { at(share: number): Quat; to: Quat; start: number; ms: number; ease: (p: number) => number }

/** How the layers are turned right now: about one axis, in radians, for its two outer layers. */
export interface Turning { axis: Axis; angles: readonly [number, number] }

const sweepAt = ({ from, to, start, ms }: Sweep, now: number) => from + (to - from) * settle(share(now, start, ms));

export class Motion {
  private current = SOLVED;
  private poses = posesOf(SOLVED);
  /** How far each centre has turned, in clockwise quarters. The cube's states don't say, but its turns do. */
  private readonly spun = new Map<Face, number>();
  private active: Active | null = null;
  private waiting: Step[] = [];
  private scrub: Active | null = null;

  private held = STILL;
  private swing: Swing | null = null;
  private following: Quat | null = null;
  /** A new hold waits for the next frame, to join any turn made in the same moment. */
  private newHold: Quat | null = null;
  private lastAdvance = -Infinity;
  private tiltedAt = 0;

  /** The state once every turn so far has finished. */
  get state(): string {
    let state = this.current;
    if (this.active) state = this.done(state, this.active.axis, this.active.sweeps.map((s) => s?.to ?? 0));
    for (const { axis, quarters } of this.waiting) state = this.done(state, axis, quarters);
    return state;
  }

  /** The pieces before the layer that is turning now. */
  get pieces(): readonly Pose[] { return this.poses; }

  /** How the whole cube is turned. */
  get orientation(): Quat { return this.held; }

  /** How it will be turned once it has stopped moving. */
  get goal(): Quat { return this.newHold ?? this.lastHold ?? this.swing?.to ?? this.following ?? this.held; }

  /** Whether a real turn is still being shown. */
  get busy(): boolean { return !!this.active || !!this.waiting.length; }

  /** Jumps to a state. A tilt that was asked for along with a waiting turn still happens. */
  show(state: string): boolean {
    const idle = !this.busy && !this.scrub;
    this.scrub = null;
    if (idle && state === this.current) return false;
    this.newHold ??= this.lastHold;
    this.commit();
    for (const { axis, quarters } of this.waiting.splice(0)) this.apply(axis, quarters);
    // One turn away, for example after a replay moved a layer round: the centre comes along, and so does its logo.
    const made = this.lastAdvance > -Infinity && this.turnTo(state);
    if (made) this.apply(made.axis, made.quarters);
    else this.setState(state);
    return true;
  }

  turn({ face, quarters }: Turn, now: number, ms = quarters === 2 ? TURN_MS * 1.4 : TURN_MS): void {
    this.scrub = null;
    const by = quarters === 3 ? -1 : quarters;
    const axis = axisOf(face);
    const end = endOf(face);
    this.finish(now);
    if (this.active?.axis === axis && !this.waiting.length) {
      const sweep = this.active.sweeps[end];
      const from = sweep ? sweepAt(sweep, now) : 0;
      this.active.sweeps[end] = { from, to: (sweep?.to ?? 0) + by, start: now, ms };
      return;
    }
    const last = this.waiting.at(-1);
    if (last?.axis === axis) {
      last.quarters[end] += by;
      last.ms = ms;
    } else {
      this.waiting.push({ axis, quarters: end ? [0, by] : [by, 0], ms, hold: null });
    }
    while (this.waiting.length > MOST_WAITING) {
      this.commit();
      this.begin(this.waiting.shift()!, now);
    }
    this.hurry(now);
    this.finish(now);
  }

  /** Puts a layer at an angle without turning it for good. Opposite layers can be moved together. */
  setTurn(face: Face, progress: number, now: number): void {
    if (this.active || this.waiting.length) this.settleAll();
    const axis = axisOf(face);
    if (this.scrub?.axis !== axis) this.scrub = { axis, sweeps: [null, null] };
    this.scrub.sweeps[endOf(face)] = progress ? { from: progress, to: progress, start: now, ms: 0 } : null;
    if (!this.scrub.sweeps[0] && !this.scrub.sweeps[1]) this.scrub = null;
  }

  /** Follows the gyro. Small jitter is ignored. Returns whether there's anything new to draw. */
  follow(reading: Quat, now: number): boolean {
    this.dropHolds();
    // A copy, because whoever sent it may use the same object for the next one.
    const to = normalise(reading);
    if (angleBetween(this.following ?? this.held, to) < JITTER) return false;
    if (!this.following || this.held === this.following) this.tiltedAt = now;
    this.following = to;
    return true;
  }

  /**
   * Turns the whole cube to a fixed hold. With turns made in the same moment, they move as one.
   * Returns whether it has to move for that.
   */
  holdAt(to: Quat, atOnce = false): boolean {
    this.following = null;
    if (atOnce) this.dropHolds();
    if (angleBetween(this.goal, to) < 1e-6) return false;
    if (atOnce) this.held = to; else this.newHold = to;
    return true;
  }

  /** Moves everything to where it should be now. Returns whether anything is still moving. */
  advance(now: number): boolean {
    this.finish(now);
    if (this.newHold) this.joinHold(this.newHold, now);
    this.newHold = null;
    if (this.swing) {
      const { at, to, start, ms, ease } = this.swing;
      const p = share(now, start, ms);
      this.held = p === 1 ? to : at(ease(p));
      if (p === 1) this.swing = null;
    } else if (this.following) {
      this.held = between(this.held, this.following, 1 - Math.exp(-Math.max(0, now - this.tiltedAt) / FOLLOW_MS));
      if (angleBetween(this.held, this.following) < JITTER / 3) this.held = this.following;
    }
    this.lastAdvance = now;
    this.tiltedAt = now;
    return !!this.active || !!this.waiting.length || !!this.swing || (!!this.following && this.held !== this.following);
  }

  turning(now: number): Turning {
    const active = this.scrub ?? this.active;
    if (!active) return { axis: 1, angles: [0, 0] };
    const angle = (end: 0 | 1) => {
      const sweep = active.sweeps[end];
      return sweep ? (signOf(end) * sweepAt(sweep, now) * Math.PI) / 2 : 0;
    };
    return { axis: active.axis, angles: [angle(0), angle(1)] };
  }

  /** Finishes everything at once. */
  settleAll(): void {
    this.commit();
    for (const step of this.waiting.splice(0)) { this.begin(step, 0); this.commit(); }
    this.held = this.goal;
    this.newHold = null;
    this.swing = null;
  }

  /** The latest hold that a waiting turn will bring along. */
  private get lastHold(): Quat | null { return this.waiting.findLast(({ hold }) => hold)?.hold ?? null; }

  /** Forgets every tilt on its way or waiting for a turn. */
  private dropHolds(): void {
    this.swing = null;
    this.newHold = null;
    for (const step of this.waiting) step.hold = null;
  }

  private done(state: string, axis: Axis, quarters: readonly number[]): string {
    return quarters.reduce((s, by, end) => {
      const q = (((by % 4) + 4) % 4) as 0 | Turn['quarters'];
      return q ? applyTurn(s, { face: faceAt(axis, end as 0 | 1), quarters: q }) : s;
    }, state);
  }

  private setState(state: string): void {
    this.current = state;
    this.poses = posesOf(state);
    // Turn the centres too, or the logo would stand still while its layer turns.
    for (const [face, quarters] of this.spun) {
      this.poses[pieceIndex(face)] = { at: NORMALS[face], turned: around(NORMALS[face], (-quarters * Math.PI) / 2) };
    }
  }

  /** The turn of one or both layers on an axis that leads to a state, if that's all it takes. */
  private turnTo(state: string): { axis: Axis; quarters: number[] } | null {
    if (state === this.current) return null;
    for (const axis of [0, 1, 2] as const) {
      for (let both = 1; both < 16; both++) {
        const quarters = [both & 3, both >> 2];
        if (this.done(this.current, axis, quarters) === state) return { axis, quarters };
      }
    }
    return null;
  }

  private commit(): void {
    if (!this.active) return;
    const { axis, sweeps } = this.active;
    this.active = null;
    this.apply(axis, sweeps.map((sweep) => sweep?.to ?? 0));
  }

  private apply(axis: Axis, quarters: readonly number[]): void {
    quarters.forEach((by, end) => {
      const face = faceAt(axis, end as 0 | 1);
      if (by) this.spun.set(face, ((this.spun.get(face) ?? 0) + by) % 4);
    });
    this.setState(this.done(this.current, axis, quarters));
  }

  private begin({ axis, quarters, ms, hold }: Step, start: number): void {
    const sweep = (to: number): Sweep | null => (to ? { from: 0, to, start, ms } : null);
    this.active = { axis, sweeps: [sweep(quarters[0]), sweep(quarters[1])] };
    if (hold) this.swing = this.swingWith(this.active, hold, start, ms);
  }

  /**
   * Turns the whole cube along with its layers. A layer that turns against the cube has to stay put on
   * screen, so the cube takes the way round that cancels it. For M2 either way would get there, and both
   * layers have to agree on one.
   */
  private swingWith({ axis, sweeps }: Active, to: Quat, start: number, ms: number): Swing {
    const from = this.held;
    let at = (p: number) => between(from, to, p);
    const [low, high] = sweeps;
    if (low && high && Math.abs(low.to) === 2 && low.to === high.to) high.to = -low.to;
    sweeps.forEach((sweep, end) => {
      if (!sweep) return;
      const against = -signOf(end as 0 | 1) * sweep.to * (Math.PI / 2);
      const along = (p: number) => multiply(from, around(axisVector(axis), against * p));
      if (angleBetween(along(1), to) < 1e-3) at = along;
    });
    return { at, to, start, ms, ease: settle };
  }

  /** Makes the current turn finish soon. */
  private hurry(now: number): void {
    if (!this.active || !this.waiting.length) return;
    for (const sweep of this.active.sweeps) {
      if (!sweep) continue;
      const left = sweep.start + sweep.ms - now;
      if (left > HURRY_MS) Object.assign(sweep, { from: sweepAt(sweep, now), start: now, ms: HURRY_MS });
    }
  }

  /** Completes turns whose time is up and starts the ones waiting. */
  private finish(now: number): void {
    for (;;) {
      let end = now;
      if (this.active) {
        end = Math.max(...this.active.sweeps.map((sweep) => (sweep ? sweep.start + sweep.ms : 0)));
        if (end > now) return;
        this.commit();
      }
      const next = this.waiting.shift();
      if (!next) return;
      if (this.waiting.length) next.ms = HURRY_MS;
      this.begin(next, end);
    }
  }

  private joinHold(to: Quat, now: number): void {
    const step = this.waiting.at(-1);
    if (step) { step.hold = to; return; }
    const fresh = this.active?.sweeps.find((sweep) => sweep && sweep.start > this.lastAdvance);
    const from = this.held;
    this.swing = fresh
      ? this.swingWith(this.active!, to, fresh.start, fresh.ms)
      : { at: (p) => between(from, to, p), to, start: now, ms: SWING_MS, ease: glide };
  }
}

/** Where a piece is while its layer turns. */
export function turnedPose(pose: Pose, { axis, angles }: Turning): Pose & { layer: number } {
  const layer = Math.round(pose.at[axis]);
  const angle = layer ? angles[layer > 0 ? 1 : 0] : 0;
  if (!angle) return { ...pose, layer };
  const spin = around(axisVector(axis), angle);
  return { at: rotate(spin, pose.at), turned: multiply(spin, pose.turned), layer };
}
