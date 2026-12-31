import { Quaternion } from 'three';
import { HOLDS, type Hold, WHITE_UP, SOLVING_HOLD, heldFace } from '../cube/hold';
import { FACES, type Face } from '../cube/state';
import type { Move } from './moves';
import { type Naming, namings, rotationText, sameHold } from './naming';
import { type Pose, type Tilt, firstAfter, holdRotation, poseBetween, readTilt, straighten } from './tilt';

/**
 * Turning the whole cube between two moves. However it was done, it counts once, and only if it `stays`: the cube
 * got to the new hold and was turned in it. Leaning it most of the way to reach a slot and back is how the cube was
 * held for a moment, and so is the way back from that.
 */
export interface Rotation { at: number; text: string; stays: boolean }

/** How one move looked to the person making it. */
export interface HeldMove {
  /** How the cube was held just before and just after. They differ for wide turns and slices. */
  before: Hold;
  after: Hold;
  /** Held name, such as `R'`, `f` or `M2`. */
  text: string;
  /** Turning the whole cube since the last move, if they did. */
  rotation: Rotation | null;
}

export interface Holds {
  /** One for each move. */
  moves: HeldMove[];
  /**
   * False if it isn't clear which side was in front, or the gyro said nothing. Then name turns
   * by colour, because the letters would be a guess.
   */
  sure: boolean;
  /**
   * How the cube was really held when the gyro was told it had white up and green in front. If
   * it isn't that, the cube was never centred, or in the wrong hold. Null if that isn't sure.
   */
  centre: Hold | null;
  /** The cube's rotation as the solver saw it, from white up and green in front: time, x, y, z, w, repeated. Null without a gyro. */
  tilt: number[] | null;
}

/** A turn takes about this long, and arrives when it ends. */
export const TURN_MS = 150;

const DEGREES = 180 / Math.PI;
/** Holding the cube this far from straight is normal; the cost of being further off grows with its square. */
const USUAL_LEAN = 22;
const MOST_LEAN = 75;
/** What it takes to believe each thing. A hold has to fit clearly better before it wins. */
const COST = { wide: 2.5, twoSidesAtOnce: 2, layerSlice: 2, sideSlice: 1, otherFront: 0.5, rotation: 3.5, doubleRotation: 6, thenSameAxis: 3 };

/**
 * Works out how the cube was held at every move. `known` is the `centre` of an earlier solve:
 * it stays the same until the cube is centred again or reconnects.
 *
 * Tilt alone would read `f` or `M` as turning the whole cube, because the gyro sits with the
 * centres. So holds and turns are read together: of all the ways the solve could have gone,
 * this picks the one that fits the tilt best with the fewest rotations.
 */
export function readHolds(moves: readonly Move[], tilt: Tilt | null, afterCross: number, known: Hold | null): Holds {
  if (!tilt || !moves.length) return { moves: heldMoves(moves, mostLikely(moves, null), null), sure: false, centre: null, tilt: null };
  const raw = poseBetween(tilt);
  const straight = straighten(raw, moves.map(({ end }) => end));
  const pose: Pose = (time) => straight(time).multiply(raw(time));
  const path = mostLikely(moves, pose);
  const { turn, centre } = whichWayRound(path, straight(0), afterCross, known);
  const seen = tilt.times.flatMap((time, i) => [time, ...turn.clone().multiply(straight(time)).multiply(tilt.poses[i]).toArray()]);
  return { moves: heldMoves(moves, turnHolds(path, turn), (time) => turn.clone().multiply(pose(time))), sure: centre !== null, centre, tilt: seen };
}

type Held = Move & Omit<HeldMove, 'text'>;

/** How the cube was held at a moment of the solve. */
export function holdAt(moves: readonly Held[], time: number): Hold {
  const next = moves.findIndex(({ end }) => end > time);
  if (next < 0) return moves[moves.length - 1]?.after ?? SOLVING_HOLD;
  const { before, rotation } = moves[next];
  return rotation && time < rotation.at ? moves[next - 1].after : before;
}

/** The cube's rotation at any moment, from `Holds.tilt`. Without that, it's shown as straight as it was held. */
export function poseOf(moves: readonly Held[], tilt: Holds['tilt']): Pose {
  const read = tilt && readTilt(tilt, 0);
  return read ? poseBetween(read) : fromHolds(moves);
}

interface Seen { turns: Move['turns']; before: Hold; naming: Naming }

const lean = (pose: Quaternion): number[] => HOLDS.map((hold) => {
  const off = Math.min(MOST_LEAN, holdRotation(hold).angleTo(pose) * DEGREES);
  return (off / USUAL_LEAN) ** 2 / 2;
});

const indexOf = (hold: Hold) => HOLDS.findIndex((other) => sameHold(hold, other));
/** Cost of turning the whole cube from each hold to each other one. */
let betweenHolds: number[][] | null = null;
const turningCube = () => (betweenHolds ??= HOLDS.map((from) => HOLDS.map((to) => {
  const text = rotationText(from, to);
  return !text ? 0 : text.includes(' ') ? COST.doubleRotation : COST.rotation;
})));

/** Where each side of the cube is in each hold. */
const HELD = HOLDS.map((hold) => Object.fromEntries(FACES.map((face) => [face, heldFace(hold, face)])) as Record<Face, Face>);
/**
 * Turning the cube forwards and then the left side is what `r` looks like if the gyro runs a
 * little ahead. Nobody does that on purpose, except with the top: `y U` is common.
 */
const likeWideTurn = (from: number, to: number, face: Face) =>
  from !== to && HELD[from][face] === HELD[to][face] && !'UD'.includes(HELD[to][face]);

function namingCost({ kind, text }: Naming, seen: boolean): number {
  if (kind === 'wide') return COST.wide;
  // Without a gyro nothing says which side was in front. A slice is nearly always M, so that's what it's read as.
  if (kind === 'slice') return text[0] === 'E' ? COST.layerSlice : text[0] === 'S' && !seen ? COST.sideSlice : 0;
  // U and D at once is a normal way to turn. The other two pairs of sides are nearly always a slice.
  return kind === 'both' && !/[UD]/.test(text) ? COST.twoSidesAtOnce : 0;
}

/** Goes through the moves keeping the cheapest story that ends in each of the 24 holds. */
function mostLikely(moves: readonly Move[], pose: Pose | null): Seen[] {
  const count = HOLDS.length;
  // Without a gyro: yellow up and green in front, unless the slices say that another side was in front all along.
  let cost = HOLDS.map((hold) => (pose || sameHold(hold, SOLVING_HOLD) ? 0 : hold.up === SOLVING_HOLD.up ? COST.otherFront : Infinity));
  const back: { from: number; naming: Naming; before: number }[][] = [];
  const nothing = new Array<number>(count).fill(0);

  moves.forEach((move, m) => {
    const gapBefore = m ? move.start - moves[m - 1].end : Infinity;
    const gapAfter = m + 1 < moves.length ? moves[m + 1].start - move.end : Infinity;
    const seenBefore = pose ? lean(pose(gapBefore < 2 * TURN_MS ? move.start - gapBefore / 2 : move.start - TURN_MS)) : nothing;
    const seenAfter = pose ? lean(pose(move.end + Math.min(100, gapAfter / 2))) : nothing;

    // The whole cube may turn before the move...
    const ready = new Array<number>(count).fill(Infinity);
    const cameFrom = new Array<number>(count).fill(0);
    const turning = turningCube();
    for (let from = 0; from < count; from++) {
      if (cost[from] === Infinity) continue;
      for (let to = 0; to < count; to++) {
        const sum = m === 0 || !pose ? (from === to ? cost[from] : Infinity) : cost[from] + turning[from][to]
          + (likeWideTurn(from, to, move.turns[0].face) ? COST.thenSameAxis : 0);
        if (sum < ready[to]) { ready[to] = sum; cameFrom[to] = from; }
      }
    }
    // ...and its middle may turn with the move.
    const next = new Array<number>(count).fill(Infinity);
    const steps = new Array<{ from: number; naming: Naming; before: number }>(count);
    for (let before = 0; before < count; before++) {
      if (ready[before] === Infinity) continue;
      for (const naming of namings(move.turns, HOLDS[before])) {
        const after = indexOf(naming.after);
        const sum = ready[before] + seenBefore[before] + seenAfter[after] + namingCost(naming, pose !== null);
        if (sum < next[after]) { next[after] = sum; steps[after] = { from: cameFrom[before], naming, before }; }
      }
    }
    cost = next;
    back.push(steps);
  });

  const path: Seen[] = [];
  let hold = cost.indexOf(Math.min(...cost));
  for (let m = moves.length - 1; m >= 0; m--) {
    const { from, naming, before } = back[m][hold];
    path.unshift({ turns: moves[m].turns, before: HOLDS[before], naming });
    hold = from;
  }
  return path;
}

/** How often a solver turns each side after the cross, seen from where they sit. */
const SHARE: Record<string, number> = { U: 0.36, R: 0.36, F: 0.13, L: 0.1, D: 0.04, B: 0.01 };
/** What each turn made with yellow up counts for. Only slices and wide turns bring another side up. */
const YELLOW_UP = 0.5;
/** Turn choice says less than its numbers suggest, because algorithms come in runs. */
const TRUST = 0.5;
/** Out of 100 solves, about how many start with the cube centred the wrong way round. */
const WRONG_WAY = 0.1;
/** How far a well-centred cube is usually off. */
const USUAL_OFF = 20;
/** The best way round has to be e³, about 20 times, likelier than the next one. */
const SURE = 3;
/** Few turns can mislead, so then it has to be further ahead: with this, after most of the pairs it can be sure. */
const aheadBy = (turns: number) => Math.max(SURE, 16 - turns / 4);
const SCRAMBLED = holdRotation(WHITE_UP);

/**
 * Straightening leaves 24 ways round. The right one has yellow up after the cross, turns that
 * hands find natural, and fits how the cube was centred, if that was done.
 *
 * Nothing says whether it was. So unless an earlier solve showed it, the turns have to point
 * the same way on their own, and a solve that stopped early has too few of them.
 */
function whichWayRound(
  path: readonly Seen[], correction: Quaternion, afterCross: number, known: Hold | null,
): { turn: Quaternion; centre: Hold | null } {
  const outer = path.filter(({ naming }) => naming.kind === 'outer');
  const later = path.slice(afterCross).filter(({ naming }) => naming.kind === 'outer');
  const telling = later.length >= 4 ? later : outer;
  const likely = known && !sameHold(known, WHITE_UP) ? [holdRotation(known), SCRAMBLED] : [SCRAMBLED];
  const ways = HOLDS.map((hold) => {
    const turn = holdRotation(hold);
    const seen = turnHolds(telling, turn);
    const yellowUp = YELLOW_UP * seen.filter(({ before }) => before.up === 'D').length;
    const natural = seen.reduce((sum, { naming }) => sum + Math.log(SHARE[naming.text[0]]), 0);
    const zero = turn.clone().multiply(correction);
    const near = likely.map((one) => Math.exp(-(((one.angleTo(zero) * DEGREES) / USUAL_OFF) ** 2) / 2));
    const centred = Math.log(((1 - WRONG_WAY) * near.reduce((a, b) => a + b, 0)) / near.length + WRONG_WAY / HOLDS.length);
    const centre = HOLDS.reduce((a, b) => (holdRotation(b).angleTo(zero) < holdRotation(a).angleTo(zero) ? b : a));
    return { turn, centre, turns: yellowUp + TRUST * natural, score: centred + yellowUp + TRUST * natural };
  }).sort((a, b) => b.score - a.score);
  const [best, ...others] = ways;
  const ahead = best.score - others[0].score;
  const shown = known !== null && sameHold(best.centre, known);
  const onTheirOwn = others.every(({ turns }) => turns < best.turns);
  const sure = shown ? ahead > SURE : onTheirOwn && ahead > aheadBy(later.length);
  return { turn: best.turn, centre: sure ? best.centre : null };
}

/** The same solve seen by someone sitting on another side. */
function turnHolds(path: readonly Seen[], turn: Quaternion): Seen[] {
  const turned = HOLDS.map((hold) => {
    const pose = turn.clone().multiply(holdRotation(hold));
    return HOLDS.find((other) => Math.abs(holdRotation(other).dot(pose)) > 0.99)!;
  });
  return path.map(({ turns, before, naming }) => {
    const from = turned[indexOf(before)];
    const after = turned[indexOf(naming.after)];
    const same = namings(turns, from).find((other) => other.kind === naming.kind && sameHold(other.after, after))!;
    return { turns, before: from, naming: same };
  });
}

function heldMoves(moves: readonly Move[], path: readonly Seen[], pose: Pose | null): HeldMove[] {
  const held = path.map(({ before, naming }, m): HeldMove => {
    const last = path[m - 1]?.naming.after ?? before;
    return {
      before, after: naming.after, text: naming.text,
      rotation: sameHold(last, before) ? null
        : { at: whenTurned(pose!, last, before, moves[m - 1].end, moves[m].start), text: rotationText(last, before), stays: true },
    };
  });
  if (!pose) return held;

  /** How far the cube was from how this move says it was held, just before it and just after, in degrees. */
  const off = (m: number): number => {
    const gapBefore = m ? moves[m].start - moves[m - 1].end : Infinity;
    const gapAfter = m + 1 < moves.length ? moves[m + 1].start - moves[m].end : Infinity;
    const before = pose(gapBefore < 2 * TURN_MS ? moves[m].start - gapBefore / 2 : moves[m].start - TURN_MS).angleTo(holdRotation(held[m].before));
    const after = pose(moves[m].end + Math.min(100, gapAfter / 2)).angleTo(holdRotation(held[m].after));
    return Math.min(before, after) * DEGREES;
  };
  /** A side turned by itself: the middle of the cube stays where it is, so the gyro shows nothing of it. */
  const plain = (m: number) => path[m].naming.kind === 'outer';
  /**
   * How far the cube really went between the last move and this one, in degrees. Often it's turned while a side
   * still is, so the widest of what's seen from before the last move and to after this one is what counts.
   */
  const travelled = (m: number): number => {
    const from = [moves[m - 1].end + 40, ...(plain(m - 1) ? [moves[m - 1].start - 60] : [])];
    const to = [moves[m].start - 60, ...(plain(m) ? [moves[m].end + 60] : [])];
    return Math.max(...from.flatMap((a) => to.map((b) => pose(a).angleTo(pose(b))))) * DEGREES;
  };
  /** What the cube has been leant by without getting anywhere, as one rotation. */
  let leant = new Quaternion();
  held.forEach(({ rotation, before, after }, m) => {
    // A slice or a wide turn takes the cube somewhere else: what was leant before it is over.
    if (!rotation && !sameHold(before, after)) leant = new Quaternion();
    if (!rotation) return;
    const turned = holdRotation(held[m].before).clone().multiply(holdRotation(held[m - 1].after).clone().invert());
    const back = turned.clone().multiply(leant);
    // The way back from a lean is no rotation either.
    if (leant.w < 0.99 && Math.abs(back.w) > 0.99) {
      rotation.stays = false;
      leant = new Quaternion();
      return;
    }
    let until = m + 1;
    while (until < held.length && !held[until].rotation) until++;
    let nearest = Infinity;
    for (let k = m; k < until; k++) nearest = Math.min(nearest, off(k));
    rotation.stays = nearest <= ARRIVED && travelled(m) >= QUARTER_OR_SO;
    leant = rotation.stays ? new Quaternion() : back;
  });
  return held;
}

/** Within this many degrees of a hold, the cube was in it. A quarter turn that stops over a third short of that was a lean. */
const ARRIVED = 28;
/** A hand that turns the cube a quarter seldom goes all the way: from two thirds of it, it counts. */
const QUARTER_OR_SO = 60;

/** The last moment before `end` when the cube was still closer to the hold it came from. */
function whenTurned(pose: Pose, from: Hold, to: Hold, start: number, end: number): number {
  let time = end;
  while (time > start && pose(time).angleTo(holdRotation(to)) < pose(time).angleTo(holdRotation(from))) time -= 20;
  return Math.max(start, time);
}

/** Without a gyro, the cube is shown straight, and turns only when the middle goes with a wide turn or slice. */
function fromHolds(moves: readonly Held[]): Pose {
  const ends = moves.map(({ end }) => end);
  return (time) => {
    const next = Math.min(firstAfter(ends, time), moves.length - 1);
    if (next < 0) return holdRotation(SOLVING_HOLD).clone();
    const from = Math.max(moves[next].start - TURN_MS, ends[next - 1] ?? -Infinity);
    const share = Math.min(1, Math.max(0, (time - from) / Math.max(1, ends[next] - from)));
    return holdRotation(moves[next].before).clone().slerp(holdRotation(moves[next].after), share);
  };
}
