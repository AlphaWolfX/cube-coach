/**
 * Turning layers and turning the whole cube, as a function of time. No drawing and no clock of its own:
 * callers pass the time in milliseconds, so it can be tested without a browser.
 *
 * Turns arrive after they've happened, so they start fast and ease out, and a new one never waits long
 * for the last. The state always comes from the cube engine, so the picture can't drift from it.
 */
import { NORMALS, type NextTurn, SOLVED, type Face, type Turn, type Vec, applyTurn } from '../cube/state';
import { type Pose, pieceIndex, posesOf } from './pieces';
import { DEGREE, type Quat, STILL, angleBetween, around, between, invert, multiply, normalise, rotate } from './quat';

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

/** Slower than this about the axis of a side, the cube is only being held: radians a millisecond. */
const REST_RATE = (40 * DEGREE) / 1000;
/** About the axis of a slice or of two layers that are due, a slow hand counts too. */
const DUE_RATE = (12 * DEGREE) / 1000;
/** The gyro reports about this often while it moves. */
const GYRO_MS = 50;
/** How it was held before a twist stays known for this long after the twist has ended, because sides are reported late. */
const LINGER_MS = 350;
/** Twisted this far about the axis of a slice that's due, the slice has begun. */
const BEGUN = 3 * DEGREE;
/** From here on it can't be the hand shaking, and the arrow for it goes. */
const UNDER_WAY = 10 * DEGREE;
/** A side that's reported was kept still by the hand if the rest of the cube went round against it at least this far, and no further than the turn and this much. */
const WORD = 25 * DEGREE;
const OVER = 35 * DEGREE;
/** Two opposite sides reported this close together, the same way round, are the layer between them, if the gyro says so too. */
const PAIR_MS = 160;
/** A side is reported up to this long before the gyro says that the rest went round instead. On a real cube the gyro is read about every 90 ms. */
const SAID_AFTER_MS = 250;
/** The other side of a slice is reported up to this long after the first. On a real cube half of them come within 35 ms, and a few take 400. */
const OTHER_SIDE_MS = 450;
/** Where a slice is likely, a side that's reported waits this long for the gyro's word, or for the side opposite, before it's drawn turning. */
const HOLD_BACK_MS = 120;
/** Where a slice is likely, a quick twist about one of the cube's axes is taken for one this long. With no side reported by then, it was the whole cube. */
const GUESS_MS = 160;
/**
 * Where a slice is likely, a twist that has just begun about the axis across the screen isn't followed for this long: a real
 * cube's gyro says a few degrees first and the side a moment later, and that's far more often a slice than the cube being tipped.
 */
const STIR_MS = 160;
/** The gyro has this long to agree with that. */
const CONFIRM_MS = 450;
/** A twist that's due and stands still without a side being reported was the whole cube. */
const UNREPORTED_MS = 450;
/** This near to what was reported, the twist is over. */
const SETTLED = 12 * DEGREE;
/** The next quarter of the same turn is reported before the gyro is this far past the last. */
const PAST = 60 * DEGREE;
const STILL_GOING_MS = 4_000;
const RELEASE_MS = 220;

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

/** A side that the hand keeps still while the rest of the cube turns. */
interface Stay {
  /** How far the rest has been reported to have turned against it, in radians about the axis. */
  base: number;
  /** Drawn still from then on. */
  since: number;
  /** How far it was from where it stays then, in radians: it was drawn going along with the rest, or in a turn of its own. It's taken back in a moment. */
  lead: number;
}

/**
 * A turn of the middle layer, or of two layers at once. The cube's core goes round with them, so the cube
 * reports the sides that stayed in the hand as turned, and its gyro as swung. Drawn as the hand did it: those
 * sides stay where they are, and the gyro's twist about the axis says how far the rest has come.
 */
interface Carry {
  axis: Axis;
  /** How the cube was held before. */
  anchor: Quat;
  stays: [Stay | null, Stay | null];
  /** When a side was last reported, and how far the twist was drawn then. Null: none yet, it's only due. */
  told: number | null;
  from: number;
  began: number;
  /** The twist as it was last read, to tell half a turn from none. */
  last: number;
  /** The gyro was already going round when it began, so the gyro alone says how far it is. */
  said: boolean;
  /** It's being let go: what was drawn eases into what the cube and its gyro say. Another report takes it up again. */
  release: boolean;
  /** Nothing was due: it began on the gyro's word alone, where a slice is likely. */
  /** It was let go because the cube had come to rest, not because the hand went on turning the whole cube. */
  rested?: boolean;
  guess?: boolean;
  /** How much of it is still drawn, from 1 to 0, and when that was last worked out. */
  left: number;
  seen: number;
}

/**
 * A side that was reported without the gyro having said anything. It may still say that the hand kept it. Where that's
 * likely, the side isn't drawn turning until the gyro has had a moment to say so.
 */
interface Told { axis: Axis; end: 0 | 1; by: number; at: number; drawn: boolean }

const AXES = [0, 1, 2] as const;
const key = (axis: Axis) => (['x', 'y', 'z'] as const)[axis];
/** How far a rotation goes round one axis, from half a turn back to half a turn on. */
export function twistOf(q: Quat, axis: Axis): number {
  const angle = 2 * Math.atan2(q[key(axis)], q.w);
  return angle > Math.PI ? angle - 2 * Math.PI : angle <= -Math.PI ? angle + 2 * Math.PI : angle;
}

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

  /** Which sides the hand keeps still in the turn that's due. None for a turn of one side. */
  private due: { axis: Axis; stays: readonly [boolean, boolean] } | null = null;
  /** For each axis, how the cube was held before it last twisted about it, and since when it's calm again. */
  private rest: { q: Quat; calm: number | null }[] = [];
  private read: { q: Quat; at: number } | null = null;
  /** Since when the cube twists about the axis across the screen, where a slice is likely. */
  private stir: { axis: Axis; at: number } | null = null;
  private carry: Carry | null = null;
  private told: Told[] = [];
  /** Slices and turns of two layers are likely now, whatever is due: in the last layer, or in an algorithm that has them. */
  private likely = false;
  /** What the carry makes of this frame. */
  private carried: { orientation: Quat; axis: Axis; angles: [number | null, number | null]; busy: boolean; /** How the cube is held if the kept sides are where the cube says, without moving them. */ kept: Quat } | null = null;

  /** The state once every turn so far has finished. */
  get state(): string {
    let state = this.current;
    if (this.active) state = this.done(state, this.active.axis, this.active.sweeps.map((s) => s?.to ?? 0));
    for (const { axis, quarters } of this.waiting) state = this.done(state, axis, quarters);
    for (const { axis, end, by, drawn } of this.told) if (!drawn) state = this.done(state, axis, end ? [0, by] : [by, 0]);
    return state;
  }

  /** The pieces before the layer that is turning now. */
  get pieces(): readonly Pose[] { return this.poses; }

  /** How the whole cube is turned. */
  get orientation(): Quat { return this.carried?.orientation ?? this.held; }

  /** How it will be turned once it has stopped moving. */
  get goal(): Quat { return this.newHold ?? this.lastHold ?? this.swing?.to ?? this.following ?? this.held; }

  /** Whether a real turn is still being shown. */
  get busy(): boolean { return !!this.active || !!this.waiting.length || !!this.carried?.busy || this.told.some(({ drawn }) => !drawn); }

  /**
   * The turn that's due says which layers the hand will keep still. `likely`: whatever is due, a turn of the middle layer or
   * of two layers may well come.
   */
  expect(turn: NextTurn | null, likely = false): void {
    this.likely = likely;
    if (!turn) { this.due = null; return; }
    const end = endOf(turn.face);
    this.due = { axis: axisOf(turn.face), stays: turn.middle ? [true, true] : turn.wide ? [end === 1, end === 0] : [false, false] };
  }

  /** Jumps to a state. A tilt that was asked for along with a waiting turn still happens. */
  show(state: string): boolean {
    const idle = !this.busy && !this.scrub;
    this.scrub = null;
    if (idle && state === this.current) return false;
    this.letGo();
    this.drawTold();
    this.newHold ??= this.lastHold;
    this.commit();
    for (const { axis, quarters } of this.waiting.splice(0)) this.apply(axis, quarters);
    // One turn away, for example after a replay moved a layer round: the centre comes along, and so does its logo.
    const made = this.lastAdvance > -Infinity && this.turnTo(state);
    if (made) this.apply(made.axis, made.quarters);
    else this.setState(state);
    return true;
  }

  turn({ face, quarters }: Turn, now: number, ms?: number): void {
    this.scrub = null;
    const by = quarters === 3 ? -1 : quarters;
    const axis = axisOf(face);
    const end = endOf(face);
    this.finish(now);
    // Only the real cube's own timing says anything about the hand.
    const isReal = ms === undefined && !!this.following;
    // What was held back can only still go with the side opposite.
    if (this.told.some((one) => !one.drawn && (!isReal || one.axis !== axis || one.end === end))) this.drawTold(now);
    if (isReal && this.keeps(axis, end, by, now)) return;
    if (!isReal) this.told = [];
    else {
      // The side that's due is drawn at once. Any other may be half of a turn of the middle layer.
      const isDue = this.due?.axis === axis && !this.due.stays[end];
      const one = { axis, end, by, at: now, drawn: !this.likely || isDue || Math.abs(by) !== 1 };
      this.told = [...this.told.filter((other) => other.axis === axis && other.end !== end), one];
      if (!one.drawn) return;
    }
    this.sweep(axis, end, by, now, ms ?? (quarters === 2 ? TURN_MS * 1.4 : TURN_MS));
  }

  /** One layer begins to turn, or goes on turning. */
  private sweep(axis: Axis, end: 0 | 1, by: number, now: number, ms: number): void {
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

  /** What was held back for the gyro's word is drawn as the turn of a side after all: from now, or done at once. */
  private drawTold(now?: number): void {
    for (const one of this.told) {
      if (one.drawn) continue;
      one.drawn = true;
      if (now === undefined) this.apply(one.axis, one.end ? [0, one.by] : [one.by, 0]);
      // It makes up for the wait.
      else this.sweep(one.axis, one.end, one.by, now, Math.max(2 * HURRY_MS, TURN_MS - (now - one.at)));
    }
    if (now === undefined) this.told = [];
  }

  /** Puts a layer at an angle without turning it for good. Opposite layers can be moved together. */
  setTurn(face: Face, progress: number, now: number): void {
    if (this.active || this.waiting.length || this.told.length) this.settleAll();
    this.letGo();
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
    this.calm(to, now);
    if (angleBetween(this.following ?? this.held, to) < JITTER) return !!this.carry;
    if (!this.following || this.held === this.following) this.tiltedAt = now;
    this.following = to;
    return true;
  }

  /**
   * Turns the whole cube to a fixed hold. With turns made in the same moment, they move as one.
   * Returns whether it has to move for that.
   */
  holdAt(to: Quat, atOnce = false): boolean {
    this.following = this.read = null;
    this.letGo();
    this.drawTold();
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
    // Before the picture follows the gyro any further: what it says now may be a turn that the hand makes with the core.
    if (!this.scrub && this.following) this.hear(now);
    this.guess(now);
    if (this.swing) {
      const { at, to, start, ms, ease } = this.swing;
      const p = share(now, start, ms);
      this.held = p === 1 ? to : at(ease(p));
      if (p === 1) this.swing = null;
    } else if (this.following && this.scrub) {
      // A replay says how far a turn has got and how the cube is held with it: they're drawn together, or its sides would lag.
      this.held = this.following;
    } else if (this.following) {
      const to = this.withoutStir(now) ?? this.following;
      this.held = between(this.held, to, 1 - Math.exp(-Math.max(0, now - this.tiltedAt) / FOLLOW_MS));
      if (to === this.following && angleBetween(this.held, this.following) < JITTER / 3) this.held = this.following;
    }
    this.lastAdvance = now;
    this.tiltedAt = now;
    this.carryOn(now);
    return !!this.active || !!this.waiting.length || !!this.swing || !!this.carry || (!!this.following && this.held !== this.following);
  }

  turning(now: number): Turning {
    const active = this.scrub ?? this.active;
    const kept = this.scrub ? null : this.carried;
    if (!active && !kept) return { axis: 1, angles: [0, 0] };
    const axis = kept?.axis ?? active!.axis;
    const angle = (end: 0 | 1) => {
      const sweep = active?.axis === axis ? active.sweeps[end] : null;
      return kept?.angles[end] ?? (sweep ? (signOf(end) * sweepAt(sweep, now) * Math.PI) / 2 : 0);
    };
    return { axis, angles: [angle(0), angle(1)] };
  }

  /** Finishes everything at once. */
  settleAll(): void {
    this.commit();
    this.drawTold();
    for (const step of this.waiting.splice(0)) { this.begin(step, 0); this.commit(); }
    this.held = this.goal;
    this.newHold = null;
    this.swing = null;
    this.carry = this.carried = null;
  }

  /** Notes how the cube was held before it began to twist about each axis. */
  private calm(to: Quat, now: number): void {
    const before = this.read;
    this.read = { q: to, at: now };
    if (!before || !this.rest.length) { this.rest = AXES.map(() => ({ q: to, calm: now })); return; }
    const moved = multiply(invert(before.q), to);
    // A gyro that said nothing for a while stood still, as it last said.
    if (now - before.at >= LINGER_MS) this.rest = AXES.map(() => ({ q: before.q, calm: before.at }));
    const ms = Math.max(1, Math.min(now - before.at, GYRO_MS));
    for (const axis of AXES) {
      const rest = this.rest[axis];
      const isDue = this.due?.axis === axis && (this.due.stays[0] || this.due.stays[1]);
      if (Math.abs(twistOf(moved, axis)) / ms >= (isDue ? DUE_RATE : REST_RATE)) rest.calm = null;
      else if (now - (rest.calm ??= now) >= LINGER_MS) rest.q = to;
    }
  }

  /** How far the gyro says the cube has twisted about an axis since it was last held calmly. */
  private word(axis: Axis): number {
    return this.following && this.rest.length ? twistOf(multiply(invert(this.rest[axis].q), this.following), axis) : 0;
  }

  /**
   * A side was reported. True if the hand kept it still and the rest of the cube went round, which is then drawn so:
   * the gyro said so, or it's what was due, or the side opposite was reported with it.
   */
  private keeps(axis: Axis, end: 0 | 1, by: number, now: number): boolean {
    if (!this.following) return false;
    const delta = signOf(end) * by * (Math.PI / 2);
    // One that's being let go is done with: its sides are drawn partly along with the rest by now.
    if (this.carry && (this.carry.axis !== axis || (this.carry.release && this.carry.left < 1))) this.letGo();
    const report = (carry: Carry, stay: Stay) => {
      this.apply(axis, end ? [0, by] : [by, 0]);
      stay.base -= delta;
      carry.from = this.twisted(carry, now).shown;
      carry.told = now;
      carry.release = false;
    };
    if (this.carry) {
      const carry = this.carry;
      const stay = carry.stays[end];
      if (stay) { report(carry, stay); return true; }
      // It went along with the rest so far. If this brings it back to where it was, the hand had kept it still. So soon after
      // the side opposite, going the same way round, it's the other side of a slice, however far the gyro has got.
      const { shown, told } = this.twisted(carry, now);
      const isOther = !!carry.stays[1 - end] && told * delta < 0 && carry.told !== null && now - carry.told <= OTHER_SIDE_MS;
      if ((!isOther && Math.abs(shown + delta) > OVER) || this.active?.sweeps[end]) return false;
      report(carry, carry.stays[end] = { base: 0, since: now, lead: shown });
      return true;
    }
    const other = (1 - end) as 0 | 1;
    const beside = this.active?.axis === axis && !this.waiting.length ? this.active.sweeps[other] : null;
    /** The side opposite, held back, went the same way round. */
    const back = this.told.find((one) => !one.drawn && one.end === other && signOf(other) * one.by * delta > 0);
    const isPair = back ? now - back.at <= PAIR_MS : !!beside && !this.active!.sweeps[end] && now - beside.start <= PAIR_MS && signOf(other) * beside.to * delta > 0;
    const word = this.word(axis);
    const isSaid = word * delta < 0 && Math.abs(word) >= WORD && Math.abs(word) <= Math.abs(delta) + OVER;
    const due = this.due?.axis === axis ? this.due : null;
    // Two hands turn two sides at once as well. So without the gyro's word a pair is only that, unless a slice is likely. The word may still come: see `hear`.
    if (!isSaid && !due?.stays[end] && !(isPair && this.likely && !due)) return false;
    if (this.active?.axis !== axis || this.waiting.length) this.flush();
    const carry: Carry = { axis, anchor: this.rest[axis].q, stays: [null, null], told: null, from: 0, began: now, last: 0, said: false, release: false, left: 1, seen: now };
    this.carry = carry;
    // Where the picture is by now. It followed the gyro, so the sides have to be taken back from there.
    const { gyro } = this.twisted(carry, now);
    carry.said = Math.abs(word) >= BEGUN;
    if (back) {
      // It hasn't been drawn turning, so it only went along with the rest.
      this.apply(axis, other ? [0, back.by] : [back.by, 0]);
      carry.stays[other] = { base: -signOf(other) * back.by * (Math.PI / 2), since: now, lead: gyro };
    } else if (isPair || due?.stays[other] || this.likely) {
      // Where a slice is likely, the side opposite is taken to have stayed as well. If it isn't reported, it goes along after all.
      const lead = beside ? (signOf(other) * sweepAt(beside, now) * Math.PI) / 2 : 0;
      const turned = beside?.to ?? 0;
      if (beside) {
        this.active!.sweeps[other] = null;
        if (!this.active!.sweeps[end]) this.active = null;
        this.apply(axis, other ? [0, turned] : [turned, 0]);
      }
      carry.stays[other] = { base: -signOf(other) * turned * (Math.PI / 2), since: now, lead: gyro + lead };
    }
    report(carry, carry.stays[end] = { base: 0, since: now, lead: gyro });
    this.told = [];
    return true;
  }

  /**
   * The cube often reports a side before its gyro has said anything. Then the gyro says that the rest of the cube went
   * round against it: the hand kept that side still. If it was drawn turning meanwhile, it's taken back to where it was.
   * One that was held back and of which the gyro says nothing is drawn turning now.
   */
  private hear(now: number): void {
    this.told = this.told.filter(({ at, drawn }) => !drawn || now - at <= SAID_AFTER_MS);
    const last = this.told[this.told.length - 1];
    if (!last || this.carry || !this.following || !this.rest.length) return;
    const { axis } = last;
    const word = this.word(axis);
    const turn = (one: Told) => signOf(one.end) * one.by * (Math.PI / 2);
    // The other side counts if it went the same way round, so that it's the layer between them.
    const kept = this.told.filter((one) => word * turn(one) < 0 && Math.abs(word) >= WORD && Math.abs(word) <= Math.abs(turn(one)) + OVER && Math.abs(one.by) === 1);
    if (!kept.includes(last)) {
      if (this.told.some((one) => !one.drawn && now - one.at >= HOLD_BACK_MS)) this.drawTold(now);
      return;
    }
    if (this.active?.axis !== axis || this.waiting.length) this.flush();
    const carry: Carry = { axis, anchor: this.rest[axis].q, stays: [null, null], told: now, from: 0, began: now, last: 0, said: true, release: false, left: 1, seen: now };
    const { gyro } = this.twisted(carry, now);
    for (const one of kept) {
      // Where its own turn has got to. From there it goes back.
      const sweep = one.drawn && this.active?.axis === axis ? this.active.sweeps[one.end] : null;
      const drawn = !one.drawn ? 0 : sweep ? (signOf(one.end) * sweepAt(sweep, now) * Math.PI) / 2 : turn(one);
      if (sweep) this.active!.sweeps[one.end] = null;
      if (sweep || !one.drawn) this.apply(axis, one.end ? [0, sweep?.to ?? one.by] : [sweep?.to ?? one.by, 0]);
      carry.stays[one.end] = { base: -(sweep ? (signOf(one.end) * sweep.to * Math.PI) / 2 : turn(one)), since: now, lead: gyro + drawn };
    }
    // Where a slice is likely, the side opposite is taken to have stayed as well. If it isn't reported, it goes along after all.
    if (this.likely) for (const end of [0, 1] as const) carry.stays[end] ??= { base: 0, since: now, lead: gyro };
    if (this.active && !this.active.sweeps[0] && !this.active.sweeps[1]) this.active = null;
    carry.from = gyro;
    this.carry = carry;
    this.told = [];
  }

  /** The gyro's twist since the carry began, as it's drawn by now, and how far the turn is shown. */
  private twisted(carry: Carry, now: number): { gyro: number; shown: number; told: number } {
    let gyro = twistOf(multiply(invert(carry.anchor), this.held), carry.axis);
    while (gyro - carry.last > Math.PI) gyro -= 2 * Math.PI;
    while (gyro - carry.last < -Math.PI) gyro += 2 * Math.PI;
    carry.last = gyro;
    const told = carry.stays.reduce((most, stay) => (stay && Math.abs(stay.base) > Math.abs(most) ? stay.base : most), 0);
    if (carry.told === null || !told || carry.said) return { gyro, shown: gyro, told };
    // Reported, it's known to get there, whatever the gyro has said so far.
    const timed = carry.from + (told - carry.from) * settle(share(now, carry.told, TURN_MS));
    const way = Math.sign(told);
    return { gyro, shown: way * Math.max(way * gyro, way * timed), told };
  }

  /**
   * Where a slice is likely and the gyro suddenly says that the cube has gone a good way round one of its axes, that's taken
   * for one before the picture follows: a real cube's gyro is read only about every 90 ms, so a flick is one or two readings.
   */
  private guess(now: number): void {
    if (!this.likely || this.carry || this.scrub || !this.following || !this.rest.length || this.active || this.waiting.length || this.told.length) return;
    const twists = AXES.filter((one) => this.rest[one].calm === null && Math.abs(this.word(one)) >= WORD && Math.abs(this.word(one)) <= Math.PI / 2 + OVER);
    if (!twists.length) return;
    // A hand tilts the cube every way while it turns. The middle layer that hands turn is the one between left and right.
    const across = (one: Axis) => Math.abs(rotate(this.held, axisVector(one))[0]);
    const axis = twists.reduce((most, one) => (across(one) > across(most) ? one : most));
    const carry: Carry = { axis, anchor: this.rest[axis].q, stays: [null, null], told: null, from: 0, began: now, last: 0, said: true, release: false, guess: true, left: 1, seen: now };
    const { gyro } = this.twisted(carry, now);
    for (const end of [0, 1] as const) carry.stays[end] = { base: 0, since: now, lead: gyro };
    this.carry = carry;
  }

  /**
   * The last turn had come to rest and was being let go, and the cube twists about the same axis again: where the middle
   * layer is due or likely, that's the next one, and it begins where the last was reported to end.
   */
  private beginAnew(now: number): void {
    const carry = this.carry;
    if (!carry?.release || !carry.rested || carry.told === null || this.rest[carry.axis]?.calm !== null) return;
    const isDue = this.due?.axis === carry.axis && (this.due.stays[0] || this.due.stays[1]);
    const { gyro, told } = this.twisted(carry, now);
    if ((isDue || this.likely) && Math.abs(gyro - told) >= BEGUN) this.letGo();
  }

  /**
   * Where the picture goes while it isn't known whether a twist that has just begun is a slice: where the gyro says, but
   * without that twist. Null once it's known, or where no slice is likely.
   */
  private withoutStir(now: number): Quat | null {
    if (!this.likely || this.carry || !this.following || !this.rest.length) { this.stir = null; return null; }
    const across = (one: Axis) => Math.abs(rotate(this.held, axisVector(one))[0]);
    const axis = AXES.reduce((most, one) => (across(one) > across(most) ? one : most));
    const word = this.word(axis);
    if (Math.abs(word) < BEGUN) { this.stir = null; return null; }
    if (this.stir?.axis !== axis) this.stir = { axis, at: now };
    if (now - this.stir.at > STIR_MS || Math.abs(word) >= WORD) return null;
    return multiply(this.following, around(axisVector(axis), -word));
  }

  /** Begins, draws and ends a turn that the hand makes with the core. */
  private carryOn(now: number): void {
    this.carried = null;
    if (this.scrub || !this.following) { this.endCarry(); return; }
    const due = this.due;
    this.beginAnew(now);
    if (!this.carry && due && (due.stays[0] || due.stays[1]) && Math.abs(this.word(due.axis)) >= BEGUN) {
      // It's due and the gyro goes that way: the hand has begun, before any side is reported.
      if (this.active?.axis !== due.axis || this.waiting.length) this.flush();
      const carry: Carry = { axis: due.axis, anchor: this.rest[due.axis].q, stays: [null, null], told: null, from: 0, began: now, last: 0, said: true, release: false, left: 1, seen: now };
      // The picture has followed the gyro these first few degrees.
      const { gyro } = this.twisted(carry, now);
      for (const end of [0, 1] as const) if (due.stays[end] && !this.active?.sweeps[end]) carry.stays[end] = { base: 0, since: now, lead: gyro };
      this.carry = carry;
    }
    const carry = this.carry;
    if (!carry) return;
    const { gyro, shown, told } = this.twisted(carry, now);
    // A side that's expected to have stayed hasn't been reported yet: it may still be.
    const isOwed = carry.told !== null && now - carry.told < OTHER_SIDE_MS && carry.stays.some((stay) => stay && !stay.base);
    // Standing still, or nothing heard from the gyro for a while.
    const calm = this.rest[carry.axis]?.calm ?? (this.read && now - this.read.at >= LINGER_MS ? this.read.at : null);
    carry.release ||= carry.told === null
      // Back where it began, or it stands still and no side was reported: the whole cube was turned.
      ? Math.abs(this.word(carry.axis)) < BEGUN / 2 || (calm !== null && now - calm >= UNREPORTED_MS) || (!!carry.guess && now - carry.began >= GUESS_MS)
      // The gyro has come to rest: where it was reported to, or it has had its time.
      : !isOwed && now - carry.told >= TURN_MS && (calm !== null
        ? Math.abs(gyro - told) <= SETTLED || now - carry.told >= CONFIRM_MS
        // Still going round. Well past what was reported, the hand is turning the whole cube.
        : Math.sign(told) * (gyro - told) > PAST || now - carry.told >= STILL_GOING_MS);
    if (carry.release) carry.rested ??= calm !== null;
    const step = Math.max(0, now - carry.seen) / RELEASE_MS;
    carry.seen = now;
    carry.left = carry.release ? Math.max(0, carry.left - step) : Math.min(1, carry.left + step);
    if (!carry.left) { this.endCarry(); return; }
    const left = glide(carry.left);
    const angle = (stay: Stay | null) => {
      if (!stay) return null;
      const taken = settle(share(now, stay.since, TURN_MS));
      return (stay.base - shown + stay.lead * (1 - taken)) * left;
    };
    const orientation = multiply(this.held, around(axisVector(carry.axis), (shown - gyro) * left));
    const angles: [number | null, number | null] = [angle(carry.stays[0]), angle(carry.stays[1])];
    const reported = carry.stays.findIndex((stay) => stay?.base);
    this.carried = {
      axis: carry.axis,
      orientation,
      angles,
      kept: multiply(orientation, around(axisVector(carry.axis), angles[reported] ?? 0)),
      busy: !carry.release && (carry.told === null ? Math.abs(shown) > UNDER_WAY : now - carry.told < TURN_MS || Math.abs(shown - told) > SETTLED),
    };
  }

  /** Ends a carry at once. The sides that were kept stay where they're drawn, and what's left of the turn is done: the gyro's own idea of it comes in from there. */
  private letGo(): void {
    if (this.carried && this.following) this.held = this.carried.kept;
    this.endCarry();
  }

  /** From here on the cube is held as it is now: what it twisted for the turn is done with. */
  private endCarry(): void {
    const carry = this.carry;
    if (carry && this.following && this.rest.length) {
      const calm = this.rest[carry.axis].calm;
      const told = carry.stays.reduce((most, stay) => (stay && Math.abs(stay.base) > Math.abs(most) ? stay.base : most), 0);
      // Still going round, it's on the next turn already: that began where this one was reported to end.
      this.rest[carry.axis] = calm === null && told ? { q: multiply(carry.anchor, around(axisVector(carry.axis), told)), calm } : { q: this.following, calm };
    }
    this.carry = this.carried = null;
  }

  /** Every turn that's still on its way is done. */
  private flush(): void {
    this.commit();
    for (const { axis, quarters } of this.waiting.splice(0)) this.apply(axis, quarters);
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
