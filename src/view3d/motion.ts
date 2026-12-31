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
/** A side that's reported was kept still by the hand if the rest of the cube went round against it at least this far, where such a turn is due, and no further than the turn and this much. */
const WORD = 25 * DEGREE;
const OVER = 35 * DEGREE;
/** Two opposite sides reported this close together, the same way round, are the layer between them, if the gyro says so too. */
const PAIR_MS = 160;
/** A side is reported up to this long before the gyro says that the rest went round instead. On a real cube the gyro is read about every 90 ms. */
const SAID_AFTER_MS = 250;
/** The other side of a slice is reported up to this long after the first. On a real cube half of them come within 35 ms, a few take 400, and one in thirty 550. */
const OTHER_SIDE_MS = 600;
/**
 * A side other than top and bottom that's reported waits for the gyro's next reading before it's drawn turning, and no longer
 * than this: a real cube reports the side of a slice a moment before its gyro says that the core went round (half the
 * time 45 ms before, at most 115). Then it's drawn all the faster, and is where it belongs as soon as it would have been.
 */
const HOLD_BACK_MS = 120;
/**
 * Where no such turn is due, the core has to have gone this far round against a side that was reported, and lately: less is
 * a hand that gives way while it turns one side. About an axis that lies flat that's the middle layer, and the side
 * opposite is taken to have stayed in the hand too, before it's reported. On a real cube the first reading after the
 * report says 45 degrees or more for 18 slices in 19.
 */
const SLICE_WORD = 45 * DEGREE;
/** Readings are kept this long, to find where a twist began. */
const KNOWN_MS = 1_200;
/** Going round an axis at least this fast, from one reading to the next and on the same way, the cube is being twisted and not just held: radians a millisecond. */
const RUN_RATE = (60 * DEGREE) / 1000;
/** Still going round this fast at a reading, a twist is a flick that is not over: radians a millisecond. On a real cube the core goes at 400 degrees a second or more in every flick of the middle layer. */
const STILL_FAST = (350 * DEGREE) / 1000;
/** What the gyro has just done: since its last reading that's at least this old. A flick and its report are over in less. */
const LATELY_MS = 250;
/**
 * A quick twist that has just begun about an axis that lies flat isn't drawn at first: a real cube reports the side when the
 * core is about half way, and until then it isn't known whether the hand turns the whole cube or flicks its middle layer.
 * Sides drawn going along would have to be taken back, and that's a jerk. Once the gyro reads most of the way to a quarter
 * and no side was reported a moment later, the whole cube is turning, and the picture eases there. A small twist is waited
 * out for longer: a flick may begin slowly, and a wobble that's over by then is never drawn at all.
 */
const STIR_MS = 300;
/** After a reading that's most of the way round, a side's report has this long to come. */
const STIR_GRACE_MS = 60;
/** How long the picture takes to come round to a twist that it waited out. */
const STIR_EASE_MS = 160;
/**
 * How quickly a layer that the hand turns with the core closes in on where it's known to be, per millisecond. It sets a
 * floor to how long a quarter takes on screen, about 170 ms, eased in and out, however fast the flick was and however far
 * the gyro's next reading jumps: a little behind the hand and calm, not on time and jumping.
 */
const EASE_RATE = 0.032;
/** It's never drawn hurrying after more than this, so that half a turn told at once isn't twice as fast. */
const EASE_MOST = 100 * DEGREE;
/** Closer than this and as good as still, it's there. */
const EASE_DONE = 0.2 * DEGREE;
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
/** The gyro this far past a turn that was reported: the hand is on the next quarter. Less is the gyro's own error. */
const NEXT = 20 * DEGREE;
/**
 * A turn that's done and reported leaves the picture a little off what the gyro says: a real gyro reads a fast flick short by
 * 10 to 30 degrees and makes up for it in the second after, and a hand gives way. That comes in this slowly, so the sides
 * that stayed don't visibly move.
 */
const SETTLE_BACK_MS = 900;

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
  /** It was let go because the cube had come to rest, not because the hand went on turning the whole cube. */
  rested?: boolean;
  /** How much of it is still drawn, from 1 to 0, and when that was last worked out. */
  left: number;
  seen: number;
  /** How long the rest of the way takes from the last report on: as long as it would at the pace the gyro had the core going. */
  ms?: number;
  /** How far round it's drawn, how fast that's going, and when it was last worked out: see `EASE_RATE`. */
  drawn?: number;
  pace?: number;
  eased?: number;
  /** The furthest it was drawn, and which way round: a hand shakes and a gyro wavers, but the layer doesn't go back and forth. */
  most?: number;
}

/**
 * A side that was reported without the gyro having said anything. It may still say that the hand kept it. A side other
 * than top and bottom isn't drawn turning until the gyro has had its next reading to say so.
 */
interface Told { axis: Axis; end: 0 | 1; by: number; at: number; drawn: boolean; /** How many readings the gyro had sent by then. */ reads: number }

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
  private rest: { q: Quat; calm: number | null; /** It's where the last turn was reported to end, not what the gyro said: since when. That holds for the turn that follows at once. */ told?: number }[] = [];
  private read: { q: Quat; at: number } | null = null;
  /** How many readings the gyro has sent, and how fast the last one says the cube twists about each axis, in radians a millisecond. */
  private reads = 0;
  /** The last few readings, oldest first: what the gyro has just done is asked of these, whatever it did before. */
  private lately: { q: Quat; at: number }[] = [];
  /** How far the picture was from what the gyro says when a turn made with the core was let go, on top of the reading: it comes in slowly. */
  private lag: { q: Quat; since: number; ms?: number } | null = null;
  /** Since when the cube twists about an axis that lies flat, where a slice is likely. */
  private stir: { at: number; /** When the twist began, by the gyro's readings. */ run: number; eased: boolean; /** When the gyro first read most of the way to a quarter. */ far?: number } | null = null;
  /** When a turn that the hand made with the core was last let go: a twist from before that was that turn. */
  private carriedTill = -Infinity;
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
      // The side that's due is drawn at once. One between left and right may be half of a turn of the middle layer, and so
      // may the side opposite one that's waiting: the gyro's next reading says.
      const isDue = this.due?.axis === axis && !this.due.stays[end];
      const waits = axis !== this.upright() || this.told.some((other) => !other.drawn && other.axis === axis && other.end !== end);
      const one = { axis, end, by, at: now, drawn: !waits || isDue || Math.abs(by) !== 1, reads: this.reads };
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
    this.following = this.read = this.lag = null;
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
    if (this.swing) {
      const { at, to, start, ms, ease } = this.swing;
      const p = share(now, start, ms);
      this.held = p === 1 ? to : at(ease(p));
      if (p === 1) this.swing = null;
    } else if (this.following && this.scrub) {
      // A replay says how far a turn has got and how the cube is held with it: they're drawn together, or its sides would lag.
      this.held = this.following;
    } else if (this.following) {
      const to = this.withoutStir(now);
      const read = this.lagging(now);
      this.held = between(this.held, to, 1 - Math.exp(-Math.max(0, now - this.tiltedAt) / FOLLOW_MS));
      if (read === this.following && to === read && angleBetween(this.held, this.following) < JITTER / 3) this.held = this.following;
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
    // The one before stays however old: a gyro that says nothing stands still, and what it says next is measured from there.
    this.lately = [...this.lately.filter(({ at }, i, all) => now - at <= KNOWN_MS || i === all.length - 1), this.read];
    if (!before || !this.rest.length) { this.rest = AXES.map(() => ({ q: to, calm: now })); return; }
    const moved = multiply(invert(before.q), to);
    this.reads++;
    // A gyro that said nothing for a while stood still, as it last said.
    if (now - before.at >= LINGER_MS) this.rest = AXES.map(() => ({ q: before.q, calm: before.at }));
    const ms = Math.max(1, Math.min(now - before.at, GYRO_MS));
    for (const axis of AXES) {
      const rest = this.rest[axis];
      const isDue = this.due?.axis === axis && (this.due.stays[0] || this.due.stays[1]);
      if (Math.abs(twistOf(moved, axis)) / ms >= (isDue ? DUE_RATE : REST_RATE)) {
        rest.calm = null;
        // Hands are never still for long in a solve. What counts is how it was held before this twist, not before the last time it rested.
        // Not where such a turn is due: that one may be made as slowly as a beginner likes, and began where the cube last rested.
        if (!isDue && !(rest.told !== undefined && now - rest.told <= OTHER_SIDE_MS) && this.carry?.axis !== axis) rest.q = this.began(axis);
      } else if (now - (rest.calm ??= now) >= LINGER_MS) {
        rest.q = to;
        rest.told = undefined;
      }
    }
  }

  /**
   * How the cube was held before its latest twist about an axis began: back through the readings for as long as it went
   * round the same way. A twist that ended a moment ago still counts, because sides are reported late.
   */
  private began(axis: Axis): Quat {
    return this.run(axis)?.q ?? this.lately.at(-1)?.q ?? this.following ?? this.held;
  }

  /** The reading before the cube's latest quick twist about an axis began, if there was one lately, and when the next one came: by then it was twisting. */
  private run(axis: Axis): { q: Quat; at: number; seen: number } | null {
    const list = this.lately;
    let i = list.length - 1;
    if (i < 1) return null;
    const rate = (k: number) => twistOf(multiply(invert(list[k - 1].q), list[k].q), axis) / Math.max(GYRO_MS / 2, Math.min(list[k].at - list[k - 1].at, 3 * GYRO_MS));
    const now = list[i].at;
    while (i > 1 && Math.abs(rate(i)) < RUN_RATE && now - list[i - 1].at <= LINGER_MS) i--;
    if (Math.abs(rate(i)) < RUN_RATE) return null;
    const way = Math.sign(rate(i));
    while (i > 0 && way * rate(i) >= RUN_RATE) {
      i--;
      // A gyro that said nothing for a while stood still: what it did before that was another twist.
      if (list[i + 1].at - list[i].at >= LINGER_MS) break;
    }
    return { ...list[i], seen: list[i + 1].at };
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
      // From where it's drawn now: the next quarter of a half turn goes on from there, and doesn't jump.
      const { shown } = this.twisted(carry, now);
      this.apply(axis, end ? [0, by] : [by, 0]);
      stay.base -= delta;
      carry.from = shown;
      carry.told = now;
      carry.ms = this.restOfWay(carry, shown);
      carry.release = false;
    };
    if (this.carry) {
      const carry = this.carry;
      const stay = carry.stays[end];
      // The same side again while the one opposite still hasn't been reported: that wasn't the middle layer. This is a turn of its own.
      const alone = !!stay?.base && carry.stays.some((other) => other && !other.base) && !this.due?.stays[1 - end];
      if (alone) this.letGo();
      else if (stay) { report(carry, stay); return true; }
    }
    if (this.carry) {
      const carry = this.carry;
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
    // Where nothing of the kind is due, a little isn't enough: a hand gives way that far when it turns one side. Then the
    // side waits for the gyro's next reading: see `hear`.
    const enough = this.enough(axis);
    const isSaid = word * delta < 0 && Math.abs(word) >= enough && (enough === WORD || this.turnedLately(axis) * word >= WORD * Math.abs(word)) && Math.abs(word) <= Math.abs(delta) + OVER;
    const due = this.due?.axis === axis ? this.due : null;
    // Two hands turn two sides at once as well. So without the gyro's word a pair is only that, and waits for it: see `hear`.
    if (!isSaid && !due?.stays[end]) return false;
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
    } else if (isPair || due?.stays[other] || this.isSlice(axis, word, end)) {
      // The core went most of the way round: the side opposite is taken to have stayed as well. If it isn't reported, it goes along after all.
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
    const enough = this.enough(axis);
    const lately = enough === WORD ? word : this.turnedLately(axis);
    const kept = this.told.filter((one) => word * turn(one) < 0 && Math.abs(word) >= enough && lately * word > 0 && Math.abs(lately) >= WORD && Math.abs(word) <= Math.abs(turn(one)) + OVER && Math.abs(one.by) === 1);
    if (!kept.includes(last)) {
      // Not that far yet, but against it and still going round fast: a gyro that reads a flick short at first. One more reading.
      const soon = this.reads === last.reads + 1 && word * turn(last) < 0 && Math.abs(word) >= WORD && this.goingRound(axis) * Math.sign(word) >= STILL_FAST;
      // The gyro has spoken since, and not of this, or it has had its time.
      if (this.told.some((one) => !one.drawn) && ((this.reads > last.reads && !soon) || this.told.some((one) => !one.drawn && now - one.at >= HOLD_BACK_MS))) this.drawTold(now);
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
    // The core went most of the way round: the side opposite is taken to have stayed as well. If it isn't reported, it goes along after all.
    if (this.isSlice(axis, word, last.end)) for (const end of [0, 1] as const) carry.stays[end] ??= { base: 0, since: now, lead: gyro };
    if (this.active && !this.active.sweeps[0] && !this.active.sweeps[1]) this.active = null;
    carry.from = gyro;
    carry.ms = this.restOfWay(carry, gyro);
    this.carry = carry;
    this.told = [];
  }

  /**
   * The axis that stands upright as the cube is held. The middle layer that hands turn lies between two sides, never between
   * top and bottom. Which side faces the screen isn't asked: a gyro knows up from down, but not where the screen is.
   */
  private upright(): Axis {
    const up = (one: Axis) => Math.abs(rotate(this.following ?? this.held, axisVector(one))[1]);
    return AXES.reduce((most, one) => (up(one) > up(most) ? one : most));
  }

  /** How far the core has to have gone round against a side that was reported, for that side to have stayed in the hand. */
  private enough(axis: Axis): number {
    return this.due?.axis === axis && (this.due.stays[0] || this.due.stays[1]) ? WORD : SLICE_WORD;
  }

  /**
   * How long a turn that was just reported takes to finish from where it's drawn: a flick is done in a moment, and a slow
   * hand is followed at its own pace, so that the layer neither stalls between two readings nor runs ahead of the hand.
   */
  private restOfWay(carry: Carry, shown: number): number {
    const told = carry.stays.reduce((most, stay) => (stay && Math.abs(stay.base) > Math.abs(most) ? stay.base : most), 0);
    const pace = Math.abs(this.goingRound(carry.axis));
    return pace > 0 ? Math.max(TURN_MS, Math.min(4_000, Math.abs(told - shown) / pace)) : TURN_MS;
  }

  /** How fast the gyro had the cube going round an axis between its last two readings, in radians a millisecond. */
  private goingRound(axis: Axis): number {
    const [before, last] = this.lately.slice(-2);
    return before && last ? twistOf(multiply(invert(before.q), last.q), axis) / Math.max(GYRO_MS / 2, last.at - before.at) : 0;
  }

  /** How far the gyro says the cube has just twisted about an axis: within the last quarter of a second or so. */
  private turnedLately(axis: Axis): number {
    const now = this.read?.at ?? 0;
    const then = this.lately.findLast(({ at }) => now - at >= LATELY_MS) ?? this.lately[0];
    return then && this.following ? twistOf(multiply(invert(then.q), this.following), axis) : 0;
  }

  /**
   * A side at this end was reported, and the gyro says the core went this far round its axis against it. Whether that's
   * the middle layer: between left and right and most of the way round, unless two layers with this side kept are due.
   */
  private isSlice(axis: Axis, word: number, end: 0 | 1): boolean {
    const due = this.due?.axis === axis ? this.due : null;
    if (due && due.stays[end] && !due.stays[1 - end]) return false;
    return Math.abs(word) >= WORD && axis !== this.upright();
  }

  /** The gyro's twist since the carry began, as it's drawn by now, and how far the turn is shown. */
  private twisted(carry: Carry, now: number): { gyro: number; shown: number; told: number; target: number } {
    let gyro = twistOf(multiply(invert(carry.anchor), this.held), carry.axis);
    while (gyro - carry.last > Math.PI) gyro -= 2 * Math.PI;
    while (gyro - carry.last < -Math.PI) gyro += 2 * Math.PI;
    carry.last = gyro;
    const told = carry.stays.reduce((most, stay) => (stay && Math.abs(stay.base) > Math.abs(most) ? stay.base : most), 0);
    // Not while it's still open whether the side opposite stayed: then it may have been that one side alone.
    /** Never back while the hand is at it. */
    const onwards = (shown: number) => {
      if (carry.release) return shown;
      if (carry.most === undefined) { if (Math.abs(shown) >= BEGUN) carry.most = shown; return shown; }
      const way = Math.sign(carry.most);
      // All the way back is no wavering: the hand took it back.
      if (way * shown < BEGUN / 2) { carry.most = undefined; return shown; }
      carry.most = way * Math.max(way * shown, way * carry.most);
      return carry.most;
    };
    // Not while it's still open whether the side opposite stayed: then it may have been that one side alone.
    // It begins where the picture is, and is drawn closing in on where it's known to be: see `easeOn`.
    carry.drawn ??= gyro;
    if (carry.told === null || !told) return { gyro, shown: carry.drawn, told, target: onwards(gyro) };
    // Reported, it's known to get there, whatever the gyro has said so far: a real one reads a fast flick short.
    // A flick is over: it's there. A slow hand is followed at its own pace.
    const timed = (carry.ms ?? TURN_MS) <= TURN_MS ? told : carry.from + (told - carry.from) * settle(share(now, carry.told, carry.ms!));
    const way = Math.sign(told);
    // A little past it is the gyro's own error, and well past it the hand is on the next quarter already.
    const read = way * gyro > way * told && way * (gyro - told) < NEXT ? told : gyro;
    return { gyro, shown: carry.drawn, told, target: onwards(way * Math.max(way * read, way * timed)) };
  }

  /**
   * Moves what's drawn of a carried turn on towards where it's known to be: from standing to going and to standing again
   * without a jump, whatever the target does meanwhile, so that half a turn is one motion and not two.
   */
  private easeOn(carry: Carry, target: number, now: number): void {
    const dt = Math.max(0, now - (carry.eased ?? now));
    carry.eased = now;
    const drawn = carry.drawn ?? target;
    const off = Math.max(-EASE_MOST, Math.min(EASE_MOST, drawn - target));
    const push = ((carry.pace ?? 0) + EASE_RATE * off) * dt;
    const fade = Math.exp(-EASE_RATE * dt);
    carry.pace = ((carry.pace ?? 0) - EASE_RATE * push) * fade;
    carry.drawn = drawn - off + (off + push) * fade;
    if (Math.abs(carry.drawn - target) < EASE_DONE && Math.abs(carry.pace) < EASE_DONE / 50) [carry.drawn, carry.pace] = [target, 0];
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
   * Where the picture goes when it follows the gyro: where the gyro says, but without a quick twist about a flat axis that
   * has only just begun. It isn't known yet whether that's a slice, and a side drawn going along would have to come back.
   * Once it's known that the whole cube is turning, the picture eases there.
   */
  private withoutStir(now: number): Quat {
    if (this.carry || !this.following || !this.rest.length) { this.stir = null; return this.lagging(now); }
    const read = this.lagging(now);
    /** As it's drawn, but for what the gyro says about this axis. */
    const only = (axis: Axis) => multiply(this.held, around(axisVector(axis), twistOf(multiply(invert(this.held), read), axis)));
    const upright = this.upright();
    // A side waits for the gyro's word: until it's had it, the picture doesn't go further round that axis.
    const waits = this.told.find((one) => !one.drawn);
    if (waits && waits.axis !== upright) return only(upright);
    // The quick twist that's going on, or was a moment ago, about an axis that lies flat: the one that has gone furthest.
    const runs = AXES.filter((one) => one !== upright).flatMap((axis) => {
      const run = this.run(axis);
      return run && run.seen > this.carriedTill ? [{ at: run.seen, word: Math.abs(twistOf(multiply(invert(run.q), this.following!), axis)) }] : [];
    });
    const run = runs.reduce<typeof runs[number] | null>((most, one) => (!most || one.word > most.word ? one : most), null);
    if (!run || run.word < BEGUN) {
      // What was waited out and never eased in is only a little: it comes in the same way.
      if (this.stir && !this.stir.eased) this.easeIn(now);
      this.stir = null;
      return this.lagging(now);
    }
    // Another twist than the one that was waited out: readings come 90 ms apart, and where one began may shift by a reading.
    if (!this.stir || Math.abs(run.at - this.stir.run) > 2 * GYRO_MS + 50) this.stir = { at: this.stir && !this.stir.eased ? this.stir.at : now, run: run.at, eased: false };
    if (this.stir.eased) return read;
    if (run.word >= SLICE_WORD) this.stir.far ??= now;
    if (now - this.stir.at < STIR_MS && !(this.stir.far !== undefined && now - this.stir.far >= STIR_GRACE_MS)) return only(upright);
    this.easeIn(now);
    this.stir.eased = true;
    return this.lagging(now);
  }

  /** From how it's drawn now, the picture comes round to what the gyro says, gently. */
  private easeIn(now: number): void {
    if (this.following) this.lag = { q: multiply(invert(this.following), this.held), since: now, ms: STIR_EASE_MS };
  }

  /** What the gyro says, less what the picture is still behind it by. */
  private lagging(now: number): Quat {
    const { lag, following } = this;
    if (!following) return this.held;
    if (!lag) return following;
    const ms = lag.ms ?? SETTLE_BACK_MS;
    if (now - lag.since >= ms) { this.lag = null; return following; }
    return multiply(following, between(lag.q, STILL, glide(share(now, lag.since, ms))));
  }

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
    this.easeOn(carry, this.twisted(carry, now).target, now);
    const { gyro, shown, told, target } = this.twisted(carry, now);
    // A side that's expected to have stayed hasn't been reported yet: it may still be.
    const isOwed = carry.told !== null && now - carry.told < OTHER_SIDE_MS && carry.stays.some((stay) => stay && !stay.base);
    // Standing still, or nothing heard from the gyro for a while.
    const calm = this.rest[carry.axis]?.calm ?? (this.read && now - this.read.at >= LINGER_MS ? this.read.at : null);
    carry.release ||= carry.told === null
      // Back where it began, or it stands still and no side was reported: the whole cube was turned.
      ? Math.abs(this.word(carry.axis)) < BEGUN / 2 || (calm !== null && now - calm >= UNREPORTED_MS)
      // The gyro has come to rest: where it was reported to, or it has had its time. Not before it's drawn there: it's a little behind the hand.
      : !isOwed && now - carry.told >= TURN_MS && Math.abs(shown - target) < BEGUN && (calm !== null
        ? Math.abs(gyro - told) <= SETTLED || now - carry.told >= CONFIRM_MS
        // Still going round. Well past what was reported, the hand is turning the whole cube.
        : Math.sign(told) * (gyro - told) > PAST || now - carry.told >= STILL_GOING_MS);
    if (carry.release) carry.rested ??= calm !== null;
    // A side that was taken to have stayed and wasn't reported has to go along now. Otherwise only the gyro's own idea is left to come in.
    const owed = carry.stays.some((stay) => stay && !stay.base);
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
    // Every side that stayed was reported and the turn is drawn done: it stands in nobody's way. Only the gyro's own idea of
    // where the cube is now is left to come in, slowly: see `letGo`.
    if (carry.release && !owed && carry.told !== null && Math.abs(shown - told) < BEGUN / 3) this.letGo();
  }

  /** Ends a carry at once. The sides that were kept stay where they're drawn, and what's left of the turn is done: the gyro's own idea of it comes in from there. */
  private letGo(): void {
    if (this.carried && this.following) {
      const carry = this.carry;
      const reported = carry?.stays.findIndex((stay) => stay?.base) ?? -1;
      // A side that was taken to have stayed and was never reported goes along with the rest after all: quickly, but not in one jump.
      const owed = carry && reported >= 0 ? ((1 - reported) as 0 | 1) : null;
      const off = owed !== null && carry!.stays[owed] ? (this.carried.angles[owed] ?? 0) - (this.carried.angles[reported] ?? 0) : 0;
      if (owed !== null && Math.abs(off) > BEGUN && !this.active && !this.waiting.length) {
        const sweeps: [Sweep | null, Sweep | null] = [null, null];
        sweeps[owed] = { from: off / ((signOf(owed) * Math.PI) / 2), to: 0, start: this.lastAdvance, ms: RELEASE_MS };
        this.active = { axis: carry!.axis, sweeps };
      }
      this.held = this.carried.kept;
      // The sides that stayed are where the cube says, and the gyro often isn't: a fast flick reads short. No jump for that.
      this.lag = { q: multiply(invert(this.following), this.held), since: this.lastAdvance };
    }
    this.endCarry();
  }

  /** From here on the cube is held as it is now: what it twisted for the turn is done with. */
  private endCarry(): void {
    const carry = this.carry;
    if (carry && this.following && this.rest.length) {
      const calm = this.rest[carry.axis].calm;
      const told = carry.stays.reduce((most, stay) => (stay && Math.abs(stay.base) > Math.abs(most) ? stay.base : most), 0);
      // Still going round, it's on the next turn already: that began where this one was reported to end.
      this.rest[carry.axis] = calm === null && told ? { q: multiply(carry.anchor, around(axisVector(carry.axis), told)), calm, told: this.lastAdvance } : { q: this.following, calm };
    }
    if (carry) this.carriedTill = this.lastAdvance;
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
