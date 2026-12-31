/**
 * Made-up solves for tests and demos, so nothing in the app imports this. A solve is found by
 * search the way a CFOP solver would go about it, then given human timing and a moving hand.
 * All randomness comes from the generator passed in.
 */
import { Quaternion, Vector3 } from 'three';
import { type AlgStep, type Hold, SOLVING_HOLD, algTurns, cubeFace, readAlg, toHeld } from '../cube/hold';
import {
  CORNER_SLOTS, EDGE_SLOTS, FACES, SOLVED, type Turn, applyTurn, applyTurns, formatTurn, formatTurns, invertTurns,
} from '../cube/state';
import { type Recording, type Solve, countTurns } from '../solve/solve';
import { TiltLog } from '../solve/tilt';
import { crossTurnsLeft } from '../cross';
import { type Facts, SLOTS, factsOf, slotFaces } from './facts';
import { summarise } from './review';
import { holdRotation } from './tilt';

export type Random = () => number;

/** Small, fast and repeatable. */
export function seeded(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const pick = <T>(list: readonly T[], random: Random): T => list[Math.floor(random() * list.length)];

const TURNS: readonly Turn[] = FACES.flatMap((face) => ([1, 2, 3] as const).map((quarters) => ({ face, quarters })));
const run = (state: string, turns: readonly Turn[]): string => turns.reduce(applyTurn, state);
/** A cube that `alg` solves, done from the usual hold. */
export const solvedBy = (alg: string): string =>
  applyTurns(SOLVED, invertTurns(formatTurns(algTurns(alg, SOLVING_HOLD))));

/** Enough random turns to look like any other scramble. */
export function randomScramble(random: Random): string {
  const turns: Turn[] = [];
  while (turns.length < 25) {
    const turn = pick(TURNS, random);
    if (turn.face !== turns[turns.length - 1]?.face) turns.push(turn);
  }
  return formatTurns(turns);
}

/** Where every sticker goes. */
type Shift = readonly number[];
const TAGS = String.fromCharCode(...Array.from({ length: 54 }, (_, i) => 256 + i));
function shiftOf(turns: readonly Turn[]): Shift {
  const after = run(TAGS, turns);
  const shift = new Array<number>(54);
  for (let i = 0; i < 54; i++) shift[after.charCodeAt(i) - 256] = i;
  return shift;
}

/** A shortest cross, with up to `extra` turns that don't help first. */
function crossTurns(start: string, extra: number, random: Random): Turn[] {
  const turns: Turn[] = [];
  let state = start;
  for (let left = crossTurnsLeft(state); left > 0; left = crossTurnsLeft(state)) {
    const wander = extra > 0;
    const choices = TURNS.filter((turn) => turn.face !== turns[turns.length - 1]?.face
      && (crossTurnsLeft(applyTurn(state, turn)) < left) !== wander);
    const turn = pick(choices.length ? choices : TURNS, random);
    if (wander) extra--;
    turns.push(turn);
    state = applyTurn(state, turn);
  }
  return turns;
}

/** Ways to open a slot, turn the top and close it again, by where the slot is. */
const TRIGGERS: [side: 'R' | 'L', front: 'F' | 'B', algs: string[]][] = [
  ['R', 'F', ["R U R'", "R U' R'", "R U2 R'", "F' U' F", "F' U F", "F' U2 F"]],
  ['L', 'F', ["L' U' L", "L' U L", "L' U2 L", "F U F'", "F U' F'"]],
  ['R', 'B', ["R' U R", "R' U' R", "R' U2 R"]],
  ['L', 'B', ["L U L'", "L U' L'", "L U2 L'"]],
];
const slotAt = (hold: Hold, side: 'R' | 'L', front: 'F' | 'B'): number => SLOTS.findIndex((slot) =>
  slotFaces(slot).includes(cubeFace(hold, side)) && slotFaces(slot).includes(cubeFace(hold, front)));

/** Where a pair's corner and edge are now, by one sticker of each. */
function findPair(state: string, slot: number): [number, number] {
  const [a, b] = slotFaces(SLOTS[slot]);
  const colours = (stickers: readonly number[]) => stickers.map((i) => state[i]);
  const corner = CORNER_SLOTS.find((stickers) => ['U', a, b].every((colour) => colours(stickers).includes(colour)))!;
  const edge = EDGE_SLOTS.find((stickers) => [a, b].every((colour) => colours(stickers).includes(colour)))!;
  return [corner.find((i) => state[i] === 'U')!, edge.find((i) => state[i] === a)!];
}

const shifts = new Map<string, Shift>();
function shiftFrom(alg: string, hold: Hold): Shift {
  const key = `${hold.up}${hold.front} ${alg}`;
  let shift = shifts.get(key);
  if (!shift) shifts.set(key, shift = shiftOf(algTurns(alg, hold)));
  return shift;
}

/** The pair that takes the fewest turns from here, counting a turn of the whole cube as two. */
function pairAlg(state: string, hold: Hold): string {
  const { pairs } = factsOf(state);
  let best = { alg: '', cost: Infinity };
  for (const rotation of ['', 'y', "y'", 'y2']) {
    const from = rotation ? readAlg(rotation, hold)[0].hold : hold;
    const open = TRIGGERS.filter(([side, front]) => !pairs[slotAt(from, side, front)]).flatMap(([, , algs]) => algs);
    const moves = ['', 'U ', "U' ", 'U2 '].flatMap((top) => open.map((trigger) => top + trigger))
      .map((alg) => ({ alg, shift: shiftFrom(alg, from), cost: alg.split(' ').length }));
    for (let slot = 0; slot < 4; slot++) {
      if (pairs[slot]) continue;
      const home = findPair(SOLVED, slot).join();
      const seen = new Map<string, number>();
      let front = [{ at: findPair(state, slot), alg: rotation, cost: rotation ? 2 : 0 }];
      for (let triggers = 0; triggers < 4 && front.length; triggers++) {
        const next: typeof front = [];
        for (const { at, alg, cost } of front) {
          for (const move of moves) {
            const sum = cost + move.cost;
            const to: [number, number] = [move.shift[at[0]], move.shift[at[1]]];
            const key = to.join();
            if (sum >= best.cost || sum >= (seen.get(key) ?? Infinity)) continue;
            seen.set(key, sum);
            const way = { at: to, alg: `${alg} ${move.alg}`.trim(), cost: sum };
            if (key === home) best = way;
            else next.push(way);
          }
        }
        front = next;
      }
    }
  }
  if (!best.alg) throw new Error('No way to solve a pair');
  return tidy(best.alg);
}

/** `R' R'` is done as `R2`, and `R R'` not at all. */
function tidy(alg: string): string {
  const steps: { face: string; quarters: number }[] = [];
  for (const text of alg.split(' ')) {
    const last = steps[steps.length - 1];
    const quarters = text.endsWith('2') ? 2 : text.endsWith("'") ? 3 : 1;
    if (last?.face !== text[0]) steps.push({ face: text[0], quarters });
    else if (!(last.quarters = (last.quarters + quarters) % 4)) steps.pop();
  }
  return steps.map(({ face, quarters }) => face + ['', '2', "'"][quarters - 1]).join(' ');
}

/** Two-look OLL. */
const YELLOW_EDGES = ["F R U R' U' F'", "f R U R' U' f'", "F R U R' U' F' f R U R' U' f'"];
const YELLOW_CORNERS = [
  "R U R' U R U2 R'", "R U2 R' U' R U' R'", "R U R' U R U' R' U R U2 R'", "R U2 R2 U' R2 U' R2 U2 R",
  "R2 D R' U2 R D' R' U2 R'", "r U R' U' r' F R F'", "F' r U R' U' r' F R",
];
export const PLL: Readonly<Record<string, string>> = {
  Ua: "M2 U M U2 M' U M2", Ub: "M2 U' M U2 M' U' M2", H: 'M2 U M2 U2 M2 U M2', Z: "M' U M2 U M2 U M' U2 M2",
  Aa: "x L2 D2 L' U' L D2 L' U L' x'", Ab: "x' L2 D2 L U L' D2 L U' L x",
  E: "x' R U' R' D R U R' D' R U R' D R U' R' D' x", F: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",
  T: "R U R' U' R' F R2 U' R' U' R U R' F'", Ja: "x R2 F R F' R U2 r' U r U2 x'", Jb: "R U R' F' R U R' U' R' F R2 U' R'",
  Ra: "R U' R' U' R U R D R' U' R D' R' U2 R'", Rb: "R2 F R U R U' R' F' R U2 R' U2 R",
  V: "R' U R' U' y R' F' R2 U' R' U R' F R F", Y: "F R U' R' U' R U R' F' R U R' U' R' F R F'",
  Na: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'", Nb: "R' U R U' R' F' U' F R U R' F R' F' R U' R",
  Ga: "R2 U R' U R' U' R U' R2 U' D R' U R D'", Gb: "R' U' R U D' R2 U R' U R U' R U' R2 D",
  Gc: "R2 U' R U' R U R' U R2 U D' R U' R' D", Gd: "R U R' U' D R2 U' R U' R' U R' U R2 D'",
};
const TWO_LOOK_PLL = ['T', 'Y', 'Ua', 'Ub', 'H', 'Z'].map((name) => PLL[name]);

export type PartKind = 'cross' | 'pair' | 'oll' | 'pll' | 'lineUp';
/** Turns with one purpose, in held names, including turns of the whole cube. */
export interface Part { kind: PartKind; alg: string; /** Which of its steps was the wrong turn. */ slip?: number }

export interface Habits {
  /** Cross turns that don't help. */
  crossExtra?: number;
  /** Knows only the six cases of 2-look PLL. */
  twoLookPll?: boolean;
  /** Turns one side the wrong way partway through the first algorithm of this kind, or the last pair, goes on for `more` steps, and does over whatever that broke. */
  slip?: { during: 'pair' | 'oll' | 'pll'; more?: number };
}

const WRONG_WAY: Record<string, string> = { '': "'", "'": '', 2: '' };
/** The algorithm up to a wrong turn, and `more` steps on from there. Not at its first turns, because that's seen at once. */
function slipped(alg: string, more: number, random: Random): { alg: string; slip: number } | null {
  const steps = alg.split(' ');
  const places = steps.flatMap((text, i) => (i > 2 && /^[RLFBrlfb]/.test(text) ? [i] : []));
  if (!places.length) return null;
  const slip = pick(places, random);
  return { slip, alg: [...steps.slice(0, slip), steps[slip][0] + WRONG_WAY[steps[slip].slice(1)], ...steps.slice(slip + 1, slip + 1 + more)].join(' ') };
}

/** A plausible CFOP solution, starting with yellow up and green in front. */
export function solution(start: string, random: Random, { crossExtra = 0, twoLookPll = false, slip }: Habits = {}): Part[] {
  const parts: Part[] = [];
  let state = start;
  let hold = SOLVING_HOLD;
  let toSlip = slip;
  /** Turns the cube back to yellow on top, if a wide turn went wrong. */
  let upright = '';
  const add = (kind: PartKind, alg: string) => {
    const wrong = toSlip?.during === kind && (kind !== 'pair' || factsOf(state).pairs.filter(Boolean).length === 3) ? slipped(alg, toSlip.more ?? 0, random) : null;
    if (wrong) toSlip = undefined;
    const part = { kind, alg, ...wrong };
    parts.push(upright ? { ...part, alg: `${upright} ${part.alg}` } : part);
    upright = '';
    for (const step of readAlg(part.alg, hold)) { state = run(state, step.turns); hold = step.hold; }
  };
  const addFirst = (kind: PartKind, algs: readonly string[], goal: (now: Facts) => boolean) => {
    for (const top of ['', 'U ', "U' ", 'U2 ']) {
      const alg = algs.find((one) => goal(factsOf(run(state, algTurns(top + one, hold)))));
      if (alg) return add(kind, top + alg);
    }
    throw new Error(`No ${kind} algorithm fits`);
  };

  /** Whatever comes next, so that it finds its own way after a slip. */
  const next = (now: Facts): boolean => {
    if (hold.up !== SOLVING_HOLD.up) {
      upright = ['x', "x'", 'x2', 'z', "z'"].find((text) => readAlg(text, hold)[0].hold.up === SOLVING_HOLD.up)!;
      hold = readAlg(upright, hold)[0].hold;
    }
    if (!now.cross) add('cross', formatTurns(toHeld(hold, crossTurns(state, parts.length ? 0 : crossExtra, random))));
    else if (!now.twoLayers) add('pair', pairAlg(state, hold));
    else if (now.yellowEdges < 4) addFirst('oll', YELLOW_EDGES, (then) => then.twoLayers && then.yellowEdges === 4);
    else if (!now.yellowDone) addFirst('oll', YELLOW_CORNERS, (then) => then.yellowDone);
    else if (now.yellowTurnsLeft === null) {
      if (twoLookPll && !now.cornersDone) addFirst('pll', TWO_LOOK_PLL.slice(0, 2), (then) => then.cornersDone);
      else addFirst('pll', twoLookPll ? TWO_LOOK_PLL : Object.values(PLL), (then) => then.yellowTurnsLeft !== null);
    } else {
      const left = now.yellowTurnsLeft;
      if (left) add('lineUp', ['', 'U', 'U2', "U'"][left]);
      return false;
    }
    return true;
  };
  while (next(factsOf(state)));
  return parts;
}

export interface Manner {
  /** 1 is someone who takes about 50 seconds; 0.5 turns twice as fast. */
  speed?: number;
  /** Least and most time to think before each kind of part. */
  thinking?: Partial<Record<PartKind, readonly [number, number]>>;
  /** Chance of getting stuck at a turn in the middle of a part. */
  stuck?: number;
  /** How long after one side of a slice the other arrives, least and most. Real hands: 6 to 470 ms, half of them within 40. */
  sliceGap?: readonly [number, number];
  /** Null: the cube has no gyro. */
  gyro?: {
    /** How the cube was really held when it was centred, if not white up and green in front. */
    centred?: Hold;
    /** Degrees. */
    lean?: number;
    wobble?: number;
    driftPerMinute?: number;
    /** How much later than the turns the readings arrive. */
    lateMs?: number;
    /** About how far apart the readings are. The cube that was measured sends eleven a second: 90. */
    everyMs?: number;
    /**
     * Tilting the cube to look at it and back, while thinking before a part: by so many degrees, forwards (`x`) or round
     * (`y`). With `moves`, it's held that way through that many turns before it comes back. It's never a rotation.
     */
    peek?: { degrees: number; around?: 'x' | 'y'; moves?: number; chance?: number };
  } | null;
}

export interface Performance {
  solve: Solve;
  recording: Recording;
  truth: {
    /** Every turn as it was meant, without turns of the whole cube. */
    steps: AlgStep[];
    /** How the cube was held before each of `steps`. */
    before: Hold[];
    /** Quarter turns done by the end of each part. */
    ends: number[];
    /** How often the whole cube was turned on the way to one of each part's turns. */
    rotations: number[];
  };
}

/** Someone who takes about 50 seconds: finding pairs takes longest, and known algorithms run faster than the rest. */
const THINKING: Record<PartKind, readonly [number, number]> = {
  cross: [0, 0], pair: [1_000, 5_500], oll: [800, 2_200], pll: [1_000, 3_500], lineUp: [200, 900],
};
const BEAT: Record<PartKind, number> = { cross: 480, pair: 440, oll: 300, pll: 320, lineUp: 300 };
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

/** Does a solution with human timing, recorded just as the app would. */
export function perform(start: string, parts: readonly Part[], random: Random, manner: Manner = {}): Performance {
  const { speed = 1, stuck = 0.05, gyro = {} } = manner;
  const between = ([low, high]: readonly [number, number]) => low + (high - low) * random();
  const bell = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

  const truth: Performance['truth'] = { steps: [], before: [], ends: [], rotations: [] };
  const turns: Turn[] = [];
  const times: number[] = [];
  /** Moments when the centres went from one hold to another. */
  const swings: { from: number; to: number; before: Hold; after: Hold }[] = [];
  /** Looks at the cube from another side: when one began, and the first turn after it. */
  const peeking: { from: number; step: number }[] = [];
  const begins: number[] = [];
  const ended: number[] = [];
  let hold = SOLVING_HOLD;
  let turning = null as { before: Hold; after: Hold } | null;
  let now = 0;

  for (const { kind, alg } of parts) {
    let first = true;
    let rotations = 0;
    for (const step of readAlg(alg, hold)) {
      if (!step.turns.length) {
        turning = { before: turning?.before ?? hold, after: step.hold };
        hold = step.hold;
        continue;
      }
      if (turning && turns.length) rotations++;
      if (turns.length) {
        const last = now;
        now += BEAT[kind] * speed * Math.exp(0.3 * bell());
        // A cross that has to be done again takes as much finding as a pair.
        const looksFor = kind === 'cross' ? 'pair' : kind;
        if (first) now += between(manner.thinking?.[looksFor] ?? THINKING[looksFor]);
        else if (random() < stuck) now += between([600, 2_500]);
        if (gyro?.peek && !turning && now - last > 900 && random() < (gyro.peek.chance ?? 1)) peeking.push({ from: last + 80, step: truth.steps.length });
        if (turning) {
          const long = between([220, 420]);
          now += long;
          const from = last + 40 + random() * (now - last - long - 200);
          swings.push({ from: Math.max(last + 20, from), to: Math.max(last + 20, from) + long, ...turning });
        }
      } else if (turning) swings.push({ from: -700, to: -300, ...turning });
      const arrivals: number[] = [];
      const quarters = step.turns[0].quarters === 2 ? 2 : 1;
      for (let q = 0; q < quarters; q++) {
        if (q) now += between([80, 170]);
        step.turns.forEach((turn, side) => {
          turns.push({ face: turn.face, quarters: turn.quarters === 2 ? 1 : turn.quarters });
          arrivals.push(now + side * (manner.sliceGap ? between(manner.sliceGap) : random() * 40));
        });
        // The two sides of M2 turn opposite ways, seen from each side.
        if (step.turns.length === 2 && quarters === 2) turns[turns.length - 1] = { ...turns[turns.length - 1], quarters: 3 };
        now = arrivals[arrivals.length - 1];
      }
      times.push(...arrivals);
      begins.push(arrivals[0]);
      ended.push(now);
      if (step.hold.up !== hold.up || step.hold.front !== hold.front) {
        swings.push({ from: arrivals[0] - 150, to: now + 30, before: hold, after: step.hold });
      }
      truth.steps.push(step);
      truth.before.push(hold);
      hold = step.hold;
      first = false;
      turning = null;
    }
    truth.ends.push(turns.length);
    truth.rotations.push(rotations);
  }

  const whole = times.map(Math.round);
  const zero = whole[0] ?? 0;
  const text = turns.map((turn) => formatTurn(turn)).join(' ');
  const end = run(start, turns);
  const id = `made-up-${Math.floor(random() * 1e9)}`;
  const time = (whole[whole.length - 1] ?? 0) - zero;
  return {
    solve: {
      id, at: '2026-01-01T12:00:00.000Z', time, penalty: end === SOLVED ? '' : 'DNF', scramble: '', turns: countTurns(text),
      thinking: Math.round(between([5_000, 14_000])), complete: true, updatedAt: 0, deletedAt: null,
    },
    recording: {
      id, start, turns: text, times: whole.map((at) => at - zero),
      tilt: gyro ? tiltOf(swings, time, random, gyro, peeking.map(({ from, step }) => {
        const held = gyro.peek?.moves ?? 0;
        return { from: from - zero, to: (held ? ended[Math.min(step + held, ended.length) - 1] + 300 : begins[step] - 250) - zero };
      })) : [], cube: 'Made up',
    },
    truth,
  };
}

function tiltOf(
  swings: readonly { from: number; to: number; before: Hold; after: Hold }[], length: number, random: Random,
  { centred = { up: 'U', front: 'F' }, lean = 20, wobble = 7, driftPerMinute = 3, lateMs = 0, everyMs = 35, peek }: NonNullable<Manner['gyro']>,
  peeks: readonly { from: number; to: number }[] = [],
): number[] {
  /** How far the cube is tilted to be looked at: there and back, each within a fifth of a second. */
  const peeked = (time: number): Quaternion => {
    const now = peeks.find(({ from, to }) => time > from && time < to);
    const share = now ? Math.max(0, Math.min(1, (time - now.from) / 200, (now.to - time) / 200)) : 0;
    return new Quaternion().setFromAxisAngle(peek?.around === 'y' ? Y : X, radians((peek?.degrees ?? 0) * share * share * (3 - 2 * share)));
  };
  const waves = Array.from({ length: 6 }, () => ({
    axis: new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(), period: 900 + random() * 6_000, phase: random() * 7,
  }));
  const wrongCentre = holdRotation(centred).clone().invert();
  const straight = (time: number): Quaternion => {
    const next = swings.findIndex(({ to }) => time < to);
    if (next < 0) return holdRotation(swings.length ? swings[swings.length - 1].after : SOLVING_HOLD).clone();
    const { from, to, before, after } = swings[next];
    return holdRotation(before).clone().slerp(holdRotation(after), Math.max(0, (time - from) / (to - from)));
  };
  const log = new TiltLog();
  for (let time = -6_000; time <= length + 300; time += everyMs * (5 / 7 + random() * 4 / 7)) {
    const pose = new Quaternion().setFromAxisAngle(Y, radians((driftPerMinute * time) / 60_000));
    pose.multiply(new Quaternion().setFromAxisAngle(X, radians(lean)));
    for (const { axis, period, phase } of waves) {
      pose.multiply(new Quaternion().setFromAxisAngle(axis, radians((wobble / 2) * Math.sin((time / period) * 2 * Math.PI + phase))));
    }
    log.add(time + lateMs, wrongCentre.clone().multiply(pose).multiply(peeked(time)).multiply(straight(time)));
  }
  return log.pack(0);
}

/** A solve with a wrong turn in PLL, so that pairs, OLL and PLL have to be done again. */
export function performSlip(start: string, random: Random): Performance {
  const once = () => perform(start, solution(start, random, { slip: { during: 'pll', more: 3 } }), random, { stuck: 0 });
  let made = once();
  // Now and then PLL is skipped, or the wrong turn does no harm.
  for (let i = 0; i < 20 && !summarise(made.solve, made.recording)?.mistakes.length; i++) made = once();
  return made;
}

/**
 * Turns in held names, a steady `gap` apart, with a longer stop before some of the quarter turns.
 * The two sides of a slice arrive nearly together. No gyro.
 */
export function doing(alg: string, gap = 200, stops: Record<number, number> = {}, start = solvedBy(alg)): { solve: Solve; recording: Recording } {
  const turns: Turn[] = [];
  const times: number[] = [];
  let now = -gap;
  for (const step of readAlg(alg, SOLVING_HOLD)) {
    for (let quarter = 0; quarter < (step.turns[0]?.quarters === 2 ? 2 : step.turns.length && 1); quarter++) {
      now += gap + (stops[turns.length] ?? 0);
      step.turns.forEach(({ face, quarters }, side) => {
        times.push(now + 15 * side);
        turns.push({ face, quarters: quarters !== 2 ? quarters : side ? 3 : 1 });
      });
    }
  }
  const text = formatTurns(turns);
  return {
    solve: {
      id: 'made-up', at: '', time: times[times.length - 1], penalty: applyTurns(start, text) === SOLVED ? '' : 'DNF', scramble: '', turns: countTurns(text),
      thinking: 8_000, complete: true, updatedAt: 0, deletedAt: null,
    },
    recording: { id: 'made-up', start, turns: text, times, tilt: [], cube: '' },
  };
}
