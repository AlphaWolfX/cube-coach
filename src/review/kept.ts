import { Quaternion, Vector3 } from 'three';
import { NORMALS, type Turn } from '../cube/state';
import type { Pose } from './tilt';

/**
 * A slice or a wide turn is made with the cube's core: the hand keeps one or both sides still and the rest goes
 * round. The cube reports that the other way about, as the kept sides turning and its gyro swinging against them,
 * each at its own moment. Drawn as reported, the sides swing away and come back. This finds those turns, for the
 * picture only: which sides were kept, and a pose in which they really stand still.
 *
 * Measured on real solves with a GAN: the gyro is read about every 90 ms and is round within 100 ms of the first
 * side's report, either side may come first, and the other follows 5 to 400 ms later, half of them within 35.
 */
export interface Kept {
  /** When each quarter turn starts and ends on screen. The other side of a slice goes with the first. */
  from: number[];
  until: number[];
  /** The cube's rotation with the kept sides standing still. */
  pose: Pose;
}

/** The other side of a slice is reported no later than this after the first. */
const OTHER_SIDE_MS = 600;
/** The gyro goes round from this long before a side is reported to this long after. */
const BEFORE_MS = 250;
const AFTER_MS = 200;
const STEP_MS = 10;
const DEGREE = Math.PI / 180;
/** The gyro is this near to a quarter the other way: it was the rest that turned. */
const NEAR = 35 * DEGREE;
const BEGUN = 5 * DEGREE;
/** A hand's quarter is rarely exact. What's left over comes back in this time. */
const EASE_MS = 200;

interface Sweep { from: number; until: number; by: number }
/** Turns about one axis that run into each other, such as the two flicks of an M2. */
interface Group { axis: number; from: number; until: number; rest: Quaternion; sweeps: Sweep[] }

const axisOf = ({ face }: Turn): number => NORMALS[face].findIndex((v) => v !== 0);
/** How far a quarter turn takes its side round its axis, in radians. */
const angleOf = (turn: Turn): number => -NORMALS[turn.face][axisOf(turn)] * (turn.quarters === 3 ? -1 : 1) * (Math.PI / 2);
const AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];

/** How far `pose` has gone round one of the cube's own axes since `rest`: of all the ways to say it, the one nearest to `near`. */
function twist(rest: Quaternion, pose: Quaternion, axis: number, near: number): number {
  const q = rest.clone().invert().multiply(pose);
  const angle = 2 * Math.atan2([q.x, q.y, q.z][axis], q.w);
  return angle + 2 * Math.PI * Math.round((near - angle) / (2 * Math.PI));
}

const share = (time: number, { from, until }: Sweep) => Math.min(1, Math.max(0, (time - from) / Math.max(1, until - from)));
const glide = (p: number) => p * p * (3 - 2 * p);

/**
 * `from` and `to` are when each quarter turn is drawn if nothing is kept, and `pose` is the cube's rotation as the gyro gave it.
 * `guessed`: the solve has no gyro, and `pose` is what the turns alone suggest. Half a turn of the whole cube may go either
 * way round in it, so a quarter either way with a side says that the side was kept.
 */
export function keptSides(turns: readonly Turn[], from: readonly number[], to: readonly number[], pose: Pose, guessed = false): Kept {
  const kept: Kept = { from: [...from], until: [...to], pose };
  const groups: Group[] = [];
  /** Kept sides whose opposite side hasn't been reported yet. */
  let waiting: { turn: number; axis: number; end: number; by: number }[] = [];
  turns.forEach((turn, i) => {
    const axis = axisOf(turn);
    const end = NORMALS[turn.face][axis];
    const by = angleOf(turn);
    // Anything else in between, and they're two turns.
    waiting = waiting.filter((one) => one.axis === axis && to[i] - to[one.turn] <= OTHER_SIDE_MS);
    const other = waiting.findIndex((one) => one.end !== end && Math.sign(one.by) === Math.sign(by));
    if (other >= 0) {
      const [{ turn: first }] = waiting.splice(other, 1);
      [kept.from[i], kept.until[i]] = [kept.from[first], kept.until[first]];
      return;
    }
    const last = groups[groups.length - 1];
    const group = last?.axis === axis && to[i] - BEFORE_MS <= last.until + EASE_MS ? last : null;
    const made = group ? group.sweeps.reduce((sum, sweep) => sum + sweep.by, 0) : 0;
    // Since just before, or since the one before it was reported: a quick hand's quarters fall short, and that adds up.
    const lately = pose(Math.max(to[i] - BEFORE_MS, group?.sweeps[group.sweeps.length - 1].until ?? -Infinity));
    // The side is where it was if the rest went round against it by as much.
    const isBack = (now: Quaternion) => Math.abs(twist(lately, now, axis, -by) + by) <= NEAR
      || (guessed && Math.abs(twist(lately, now, axis, by) - by) <= NEAR)
      || (!!group && Math.abs(twist(group.rest, now, axis, -made - by) + made + by) <= NEAR);
    let there: number | null = null;
    for (let time = to[i] - BEFORE_MS / 2; time <= to[i] + AFTER_MS && there === null; time += STEP_MS) if (isBack(pose(time))) there = time;
    if (there === null) return;
    const sweep = { from: from[i], until: to[i], by };
    if (group) {
      group.sweeps.push(sweep);
      group.until = Math.max(group.until, to[i], there);
    } else {
      let start = Math.min(from[i], there);
      for (let time = there; time >= to[i] - BEFORE_MS; time -= STEP_MS) {
        start = Math.min(start, time);
        if (Math.abs(twist(lately, pose(time), axis, 0)) < BEGUN) break;
      }
      groups.push({ axis, from: start, until: Math.max(to[i], there), rest: pose(start), sweeps: [sweep] });
    }
    waiting.push({ turn: i, axis, end, by });
  });
  if (!groups.length) return kept;
  kept.pose = (time) => {
    const steady = pose(time);
    for (const { axis, from: start, until, rest, sweeps } of groups) {
      if (time <= start || time >= until + EASE_MS) continue;
      const made = sweeps.reduce((sum, sweep) => sum + sweep.by * share(time, sweep), 0);
      // What the gyro says beyond what's drawn. Taken out, the kept sides stand still, and the rest turns as it's drawn.
      const off = twist(rest, steady, axis, -made) + made;
      const left = time <= until ? 1 : glide(1 - (time - until) / EASE_MS);
      steady.multiply(new Quaternion().setFromAxisAngle(AXES[axis], -off * left));
    }
    return steady;
  };
  return kept;
}
