/** Movement that follows the finger and can be caught midway. */

export interface Feel { stiffness: number; damping: number }
/** Main moves: about half a second, no bounce. */
export const SMOOTH: Feel = { stiffness: 158, damping: 25 };
/** Small moves: about a third of a second, no bounce. */
export const QUICK: Feel = { stiffness: 322, damping: 36 };

type Frame = (seconds: number, now: number) => void;
const frames = new Set<Frame>();
let last = 0;

function tick(now: number): void {
  // After a pause, carry on from where things were instead of leaping.
  const seconds = Math.min(0.05, Math.max(0, (now - last) / 1_000));
  last = now;
  for (const frame of [...frames]) frame(seconds, now);
  if (frames.size) requestAnimationFrame(tick);
}

/** Calls `frame` before every screen update until the returned function is called. Nothing runs when nothing moves. */
export function onFrame(frame: Frame): () => void {
  if (!frames.size) {
    last = performance.now();
    requestAnimationFrame(tick);
  }
  frames.add(frame);
  return () => { frames.delete(frame); };
}

/** One step of a spring that pulls `value` to `target`. Small inner steps keep it the same at 60 and 120 Hz. */
export function pull(value: number, velocity: number, target: number, feel: Feel, seconds: number): [value: number, velocity: number] {
  const steps = Math.max(1, Math.ceil(seconds * 480));
  const dt = seconds / steps;
  for (let i = 0; i < steps; i++) {
    velocity += (feel.stiffness * (target - value) - feel.damping * velocity) * dt;
    value += velocity * dt;
  }
  return [value, velocity];
}

export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A number that moves like a real thing. Give it a new target at any time and it keeps its speed. */
export class Spring {
  velocity = 0;
  target: number;
  private stopFrames: (() => void) | null = null;
  private rested: (() => void) | null = null;

  /** `precision` is how close counts as arrived: about half a point, or less for 0 to 1. */
  constructor(public value: number, private readonly changed: (value: number) => void, private readonly precision = 0.3) {
    this.target = value;
  }

  get moving(): boolean { return this.stopFrames !== null; }

  /** Moves there, starting at `velocity` a second if given. `rested` isn't called if it's sent elsewhere first. */
  to(target: number, { velocity, feel = SMOOTH, rested }: { velocity?: number; feel?: Feel; rested?: () => void } = {}): void {
    this.target = target;
    this.rested = rested ?? null;
    if (velocity !== undefined) this.velocity = velocity;
    this.stopFrames?.();
    if (reducedMotion()) return this.arrive();
    this.stopFrames = onFrame((seconds) => {
      [this.value, this.velocity] = pull(this.value, this.velocity, this.target, feel, seconds);
      if (Math.abs(this.value - this.target) < this.precision && Math.abs(this.velocity) < this.precision * 12) this.arrive();
      else this.changed(this.value);
    });
  }

  /** Puts it there at once, for example under a finger. */
  set(value: number): void {
    this.stop();
    this.value = this.target = value;
    this.velocity = 0;
    this.changed(value);
  }

  stop(): void {
    this.stopFrames?.();
    this.stopFrames = null;
    this.rested = null;
  }

  private arrive(): void {
    const { rested } = this;
    this.set(this.target);
    rested?.();
  }
}

/** How fast a finger is moving, from its last few positions. */
export class Speed {
  private points: { at: number; position: number }[] = [];

  add(position: number, at = performance.now()): void {
    this.points.push({ at, position });
    this.points = this.points.filter((point) => at - point.at < 90);
  }

  /** Points a second. */
  get now(): number {
    const [first, latest] = [this.points[0], this.points[this.points.length - 1]];
    if (!first || latest.at - first.at < 8 || performance.now() - latest.at > 90) return 0;
    return ((latest.position - first.position) / (latest.at - first.at)) * 1_000;
  }
}

/** Where something thrown at this speed would come to rest. */
export const coast = (position: number, speed: number): number => position + speed * 0.12;

/** Lets something be dragged past its end, but less and less. */
export const rubber = (past: number, room = 320): number => (past * room * 0.55) / (room + 0.55 * past);
