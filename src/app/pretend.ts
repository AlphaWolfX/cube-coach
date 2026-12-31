import { signal } from '@preact/signals';
import { Quaternion, Vector3 } from 'three';
import type { SimulatedCube } from '../bluetooth/simulated';
import { planCross } from '../cross';
import { type AskAddress, CubeError, type CubeTransport, normaliseAddress } from '../bluetooth/transport';
import { type Hold, SOLVING_HOLD, algTurns, middleText, readAlg, wideText } from '../cube/hold';
import { type RawQuaternion, drawnAs } from '../cube/orientation';
import { type NextTurn, SOLVED, type Turn, applyTurns, formatTurn, formatTurns, invertTurns, parseTurn, parseTurns } from '../cube/state';
import { chooseNext, crossDone } from '../f2l';
import { type CaseId, caseOf, f2lSolved, recognise } from '../lastlayer';
import type { Scrambler } from '../scramble/scrambler';
import { type Recording, type SolveEntry, countTurns } from '../solve/solve';
import type { Seen } from '../view3d';
import { HELD_MS } from './link';

/** A made-up CFOP solve, for trying the app without a cube and for the gallery. */
export interface PretendSolve {
  /** The cube before the first turn. */
  start: string;
  /** Quarter turns in cube names, in milliseconds from the first. */
  turns: { turn: string; at: number }[];
}

type Random = () => number;
/** The same numbers every time, so a gallery or a test looks the same twice. */
export function repeatable(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const pick = <T>(from: readonly T[], random: Random): T => from[Math.floor(random() * from.length)];

/** Held yellow up, green in front. Each touches only its own slot and the yellow layer. */
const INSERTS = [
  ["R U R'", "U R U' R'", "R U' R' U R U R'", "U' R U2 R' U R U' R'"],
  ["L' U' L", "U' L' U L", "L' U L U' L' U' L", "U L' U2 L U' L' U L"],
  ["L U L'", "U L U' L'", "L U' L' U L U L'"],
  ["R' U' R", "U' R' U R", "R' U R U' R' U' R"],
];
const OLL = ["R U R' U R U2 R'", "R U2 R' U' R U' R'", "F R U R' U' F' U2 R U R' U R U2 R'", "F U R U' R' F' U R U2 R' U' R U' R'"];
const PLL = ["R U R' U' R' F R2 U' R' U' R U R' F'", "R U' R U R U R U' R' U' R2", "R2 U R U R' U' R' U' R' U R'"];
const AUF = ['', 'U', "U'", 'U2'];

/** How someone does an OLL or a PLL: one algorithm after another, each a case with any top turn before it. `slow`: times as long as usual. */
interface Way { looks: string; times: number; slow?: number }
/**
 * What comes up in 30 solves of someone who takes 50 seconds. They do most OLLs edges first, know the common PLLs, and
 * do the others by two of those. Bowtie and Jb often go wrong, and then it takes something else to put it right.
 */
const OLLS: readonly Way[] = [
  { looks: 'OLL 45, OLL 27', times: 3 }, { looks: 'OLL 45, OLL 26', times: 2 }, { looks: 'OLL 45, OLL 21', times: 2 }, { looks: 'OLL 45, OLL 24', times: 1 },
  { looks: 'OLL 44, OLL 27', times: 2 }, { looks: 'OLL 44, OLL 26', times: 2 }, { looks: 'OLL 44, OLL 23', times: 2, slow: 1.7 }, { looks: 'OLL 44, OLL 22', times: 1 },
  { looks: 'OLL 44, OLL 25', times: 2 }, { looks: 'OLL 2, OLL 26', times: 1 }, { looks: 'OLL 2, OLL 24', times: 1 },
  { looks: 'OLL 27', times: 1 }, { looks: 'OLL 26', times: 1 }, { looks: 'OLL 25, OLL 22', times: 2 },
  { looks: 'OLL 45', times: 1 }, { looks: 'OLL 44', times: 1 }, { looks: 'OLL 33', times: 3 }, { looks: 'OLL 37', times: 2 },
];
const PLLS: readonly Way[] = [
  { looks: 'T', times: 2 }, { looks: 'Ua', times: 3 }, { looks: 'Ub', times: 3 }, { looks: 'H', times: 1 }, { looks: 'Z', times: 1, slow: 1.5 },
  { looks: 'Y', times: 2 }, { looks: 'Jb', times: 3 }, { looks: 'T, Ua', times: 3 }, { looks: 'Aa', times: 2, slow: 1.8 }, { looks: 'Ja', times: 1 },
  { looks: 'T, U Ua', times: 2 }, { looks: 'T, U Ub', times: 2 }, { looks: 'T, Ub', times: 1 }, { looks: 'T, U2 Ua', times: 1 }, { looks: 'T, H', times: 1 },
  { looks: 'Y, Ub', times: 1 }, { looks: 'Y, H', times: 1 },
];

/** All of them, each as often as it says, in any order, over and over. */
function dealt(ways: readonly Way[], random: Random): () => Way {
  const deck = ways.flatMap((way) => Array.from({ length: way.times }, () => way));
  let left: Way[] = [];
  return () => {
    if (!left.length) left = [...deck];
    return left.splice(Math.floor(random() * left.length), 1)[0];
  };
}

const held = (alg: string) => formatTurns(algTurns(alg, SOLVING_HOLD));

/** How long each step takes, as shares of the solve, and how much of that is thinking. */
const SHARES: readonly [share: number, thinking: number][] = [
  [0.13, 0.1], [0.16, 0.5], [0.15, 0.45], [0.13, 0.4], [0.12, 0.4], [0.15, 0.35], [0.16, 0.3],
];

/** The same for one algorithm: until it's seen, and for each turn. */
const SEEING = 0.028;
const PER_TURN = 0.0045;

/** The algorithms of a way, as turns in cube names, each with its share and how much of that is thinking. */
const looksOf = ({ looks, slow = 1 }: Way, random: Random) => looks.split(', ').map((look, i): { turns: string; share: number; thinking: number } => {
  const [, top = '', id] = /^(U[2']? )?(.+)$/.exec(look)!;
  const turns = held(`${i ? '' : pick(AUF, random)} ${top}${caseOf(id as CaseId).algs[0].text}`);
  const share = slow * (SEEING + PER_TURN * parseTurns(turns).length);
  return { turns, share, thinking: (slow * SEEING) / share };
});

/** With `skip` the yellow side is already done after the pairs, so there's no OLL. `last`: do OLL and PLL like this. */
export function pretendSolve(seconds: number, random: Random = Math.random, skip = false, last?: readonly Way[]): PretendSolve {
  const faces = ['U', 'R', 'F', 'D', 'L', 'B'];
  const cross: string[] = [];
  while (cross.length < 6) {
    const face = pick(cross.length === 5 ? ['R', 'F', 'L', 'B'] : faces, random);
    if (!cross.length || cross[cross.length - 1][0] !== face) cross.push(face + pick(['', "'", '2'], random));
  }
  const slots = [...INSERTS].sort(() => random() - 0.5);
  const steps = [
    cross.join(' '),
    ...slots.map((ways) => held(`${pick(AUF, random)} ${pick(ways, random)}`)),
    ...(last ? [] : [skip ? '' : held(`${pick(AUF, random)} ${pick(OLL, random)}`), held(`${pick(AUF, random)} ${pick(PLL, random)} ${pick(AUF, random)}`)]),
  ].map((turns, i) => ({ turns, share: SHARES[i][0], thinking: SHARES[i][1] })).concat((last ?? []).flatMap((way) => looksOf(way, random)));

  const shares = steps.map(({ share }) => share * (0.75 + random() * 0.5));
  const scale = (seconds * 1_000) / shares.reduce((a, b) => a + b);
  const turns: PretendSolve['turns'] = [];
  let from = 0;
  steps.forEach((step, s) => {
    const list = parseTurns(step.turns);
    if (!list.length) return;
    const length = shares[s] * scale;
    const thinking = s ? length * step.thinking : 0;
    const gap = (length - thinking) / list.length;
    list.forEach((turn, i) => {
      const at = from + thinking + gap * (i + (i === list.length - 1 ? 1 : 0.7 + random() * 0.3));
      if (turn.quarters === 2) turns.push({ turn: turn.face, at: at - Math.min(110, gap * 0.4) }, { turn: turn.face, at });
      else turns.push({ turn: formatTurn(turn), at });
    });
    from += length;
  });
  const first = turns[0].at;
  const stretch = (seconds * 1_000) / (turns[turns.length - 1].at - first);
  return {
    start: applyTurns(SOLVED, invertTurns(steps.map(({ turns: some }) => some).join(' '))),
    turns: turns.map(({ turn, at }) => ({ turn, at: Math.round((at - first) * stretch) })),
  };
}

/**
 * Drives the pretend cube, with `?simulate`. In the browser's console it's `simulate`,
 * for example `await simulate.connect(); await simulate.scramble(); await simulate.solve(20)`.
 */
/** How hands make a slice or a turn of two layers, where it isn't the usual way. */
export interface LikeHands {
  /** The side that's usually reported second comes first. */
  swapped?: boolean;
  /** Milliseconds between the reports of the two sides. Left out: a sixth of the turn. */
  gap?: number;
  /** How far through the turn the first side is reported, from 0 to 1. */
  at?: number;
  /** The whole cube is tipped this many degrees meanwhile, and stays so. */
  tip?: number;
  /** Milliseconds between two readings of the gyro. A real GAN's come about every 90. */
  every?: number;
}
const TIP_ABOUT = new Vector3(0.35, 0.2, 0.92).normalize();

export class Simulator {
  /** What goes wrong at the next connection, once. */
  trouble: '' | 'missing' | 'address' = '';
  /** While true, no solve can be stored. */
  readonly savingFails = signal(false);
  private readonly solves = new Map<string, PretendSolve>();
  private angle = 0;
  /** How the next scramble's OLL and PLL are done. */
  private lastLayer: readonly Way[] | undefined;
  /** Which button's work is going on. */
  readonly doing = signal('');
  /** The pictures that were drawn lately, where there's a screen. */
  frames: readonly Seen[] = [];
  private stopping = new AbortController();

  constructor(
    readonly cube: SimulatedCube,
    private readonly app: {
      connect(): Promise<void>;
      isConnected(): boolean;
      isSolving(): boolean;
      turnsLeft(): readonly string[] | null;
      turnShown(): NextTurn | null;
      /** How the cube is held, as the letters on screen are meant. */
      heldAs(): Hold;
      /** They hold it the way they were asked to. */
      sureOfHold(): void;
      /** How it has to be held for the turn on screen, and once all of them are done. Null if there's nothing to say about that. */
      holdWanted?(): { now: Hold; then: Hold } | null;
      /** What a drill waits for. Null while there's something to choose first. */
      turnsKnown(): readonly Turn[] | null;
      add(entries: SolveEntry[]): Promise<void>;
      nextPart(): Promise<void>;
      newScramble?(): void;
    },
    private readonly random: Random = Math.random,
  ) {}

  /** Scrambles that `solve` knows a CFOP solve for. */
  scrambler(real: Scrambler): Scrambler {
    return {
      scramble: async () => {
        const solve = pretendSolve(50, this.random, false, this.lastLayer);
        this.lastLayer = undefined;
        this.solves.set(solve.start, solve);
        return real.path(SOLVED, solve.start);
      },
      path: (from, to) => real.path(from, to),
    };
  }

  connect(): Promise<void> { return this.app.connect(); }

  /** For a button: ends what another one began, and connects first. Pressed again while it's at it, it stops. */
  async press(name: string, action: () => unknown): Promise<void> {
    const isAtIt = this.doing.peek() === name;
    this.stopping.abort();
    this.doing.value = '';
    if (isAtIt) return;
    const { signal: stopped } = this.stopping = new AbortController();
    this.doing.value = name;
    try {
      if (!this.app.isConnected()) await this.connect();
      stopped.throwIfAborted();
      await action();
    } catch (error) {
      if (!stopped.aborted) throw error;
    } finally {
      if (!stopped.aborted) this.doing.value = '';
    }
  }

  /** A whole solve from wherever the cube is: scrambles it first, unless a solve is running. */
  async whole(seconds: number, how: 'well' | 'clumsily' | 'with a slip' = 'well'): Promise<void> {
    if (this.app.isSolving()) return this.solveClumsily(seconds);
    await this.scramble(90);
    await this.wait(1_000);
    if (how === 'with a slip') return this.solveWithSlip(seconds);
    return how === 'clumsily' || !this.solves.has(this.cube.state) ? this.solveClumsily(seconds) : this.solve(seconds);
  }

  /** Solves up to this step, and then does nothing. Its last layer is one that few people know, or the cases asked for. */
  async getStuck(at: 'cross' | 'f2l' | 'oll' | 'pll' = 'pll', oll?: string, pll?: string): Promise<void> {
    this.lastLayer = [{ looks: oll ?? (at === 'oll' ? pick(['OLL 9', 'OLL 31', 'OLL 41'], this.random) : 'OLL 27'), times: 1 }, { looks: pll ?? pick(['F', 'Ra', 'Ga', 'V'], this.random), times: 1 }];
    this.app.newScramble!();
    // The new one is on its way.
    while (this.lastLayer) await this.wait(20);
    await this.wait(200);
    await this.scramble(60);
    await this.wait(600);
    const known = this.solves.get(this.cube.state)!;
    let { state } = this.cube;
    const isThere = { cross: () => true, f2l: crossDone, oll: f2lSolved, pll: (now: string) => recognise(now).step === 'pll' }[at];
    const upTo = known.turns.findIndex(({ turn }) => isThere(state = applyTurns(state, turn))) + 1;
    this.cube.tilt(YELLOW_UP);
    await this.play(known.turns.slice(0, upTo), [], 10, Infinity);
  }

  /** Finds the pretend cube, or runs into the trouble that was asked for. */
  async open(ask: AskAddress): Promise<CubeTransport> {
    const { trouble } = this;
    this.trouble = '';
    this.cube.away = false;
    if (trouble === 'missing') {
      await wait(3_000);
      throw new CubeError('No cube found. Turn a side to wake it, then try again.');
    }
    if (trouble === 'address' && !normaliseAddress(await ask(this.cube.name) ?? '')) {
      throw new CubeError('The cube’s address is needed to read its data.');
    }
    return this.cube;
  }

  /** Turns a side the scramble doesn't ask for or, with `opposite`, the right side the wrong way. */
  wrongTurn(opposite = false): void {
    const next = parseTurn(this.app.turnsLeft()?.[0] ?? 'U');
    if (opposite) this.cube.turn(formatTurn({ face: next.face, quarters: next.quarters === 3 ? 1 : 3 }));
    else this.cube.turn(['U', 'D'].includes(next.face) ? 'R' : 'U');
  }

  /** Loses the connection, for good or for this many milliseconds. */
  async dropOut(ms = Infinity): Promise<void> {
    this.cube.away = true;
    void this.cube.close();
    if (ms === Infinity) return;
    await wait(ms);
    this.cube.away = false;
  }

  /** Adds this many earlier solves, slowly getting faster, so there's something to look back at. With `gyro`, they come with how the cube was held, rotations and all. */
  async fill(count = 60, gyro = false): Promise<void> {
    if (gyro) {
      const { perform, randomScramble, solution } = await import('../review/synthetic');
      return this.app.add(Array.from({ length: count }, (_, i): SolveEntry => {
        const start = applyTurns(SOLVED, randomScramble(this.random));
        const { solve, recording } = perform(start, solution(start, this.random, { twoLookPll: i % 3 > 0 }), this.random);
        const id = crypto.randomUUID();
        const at = new Date(Date.now() - i * 5 * 3_600_000 - 60_000);
        return { solve: { ...solve, id, at: at.toISOString(), updatedAt: at.getTime() }, recording: { ...recording, id, cube: this.cube.name } };
      }));
    }
    const [oll, pll] = [OLLS, PLLS].map((ways) => dealt(ways, this.random));
    return this.app.add(Array.from({ length: count }, (_, i): SolveEntry => {
      const seconds = 46 + (i / count) * 9 + (this.random() + this.random() - 1) * 9;
      const { start, turns } = pretendSolve(seconds, this.random, false, [oll(), pll()]);
      const id = crypto.randomUUID();
      const at = new Date(Date.now() - i * 5 * 3_600_000 - 60_000);
      const text = turns.map(({ turn }) => turn).join(' ');
      return {
        solve: {
          id, at: at.toISOString(), time: turns[turns.length - 1].at, penalty: i % 17 === 9 ? 'DNF' : i % 11 === 5 ? '+2' : '', scramble: '',
          turns: countTurns(text), thinking: 8_000, complete: true, updatedAt: at.getTime(), deletedAt: null,
        },
        recording: { id, start, turns: text, times: turns.map((turn) => turn.at), tilt: [], cube: this.cube.name },
      };
    }));
  }

  /** Leaves out the rest of this part of today's training. */
  nextPart(): Promise<void> { return this.app.nextPart(); }

  /** Turns the cube, for example "R U R'", in cube names. */
  turn(text: string): void {
    this.cube.turn(text);
  }

  /** The same as it's written on screen, for whoever holds the cube as it's drawn there: "f R U R' U' f'", with x, y and z for the whole cube. */
  turnAsHeld(text: string): void {
    const from = this.app.heldAs();
    const steps = readAlg(text, from);
    this.cube.turn(formatTurns(steps.flatMap(({ turns }) => turns)));
    this.holdLike(from, steps.at(-1)!.hold);
  }

  /**
   * The same, the way hands do it on a real cube. For the middle layer, or two layers at once, the cube's core goes
   * round: its gyro says so little by little from the first moment, and the sides it senses turning are reported
   * on the way, one a moment after the other. `ms` is the time for a quarter turn.
   */
  async turnLikeHands(text: string, ms = 200, hands: LikeHands = {}): Promise<void> {
    let from = this.app.heldAs();
    for (const whole of readAlg(text, from)) {
      // Half a turn is two quarters to the cube.
      const isTwo = whole.text.includes('2') && (!whole.turns.length || !!whole.middle || !!whole.wide);
      for (const part of isTwo ? [whole.text.replace('2', ''), whole.text.replace('2', '')] : [whole.text]) {
        const [{ turns, hold }] = readAlg(part, from);
        if (hold.up === from.up && hold.front === from.front) this.cube.turn(formatTurns(turns));
        else await this.swingTo(from, hold, ms, turns, hands);
        from = hold;
      }
    }
  }

  /** How the gyro reads once the cube is held this other way. */
  private tiltedFor(from: Hold, to: Hold): Quaternion {
    const { x, y, z, w } = this.cube.tilted;
    // The cube counts +y as blue and +z as white. What's drawn has white along +y and green along +z.
    return new Quaternion(x, z, -y, w).multiply(drawnAs(from).invert()).multiply(drawnAs(to));
  }
  private tiltTo(q: Quaternion): void { this.cube.tilt({ x: q.x, y: -q.z, z: q.y, w: q.w }); }

  /** The core goes round to this hold in so many milliseconds, and these sides are reported on the way. */
  private async swingTo(from: Hold, to: Hold, ms: number, turns: readonly Turn[], { swapped = false, gap, at = turns.length > 1 ? 0.55 : 0.6, tip = 0, every = 0 }: LikeHands = {}): Promise<void> {
    this.app.sureOfHold();
    const { x, y, z, w } = this.cube.tilted;
    const start = new Quaternion(x, z, -y, w);
    const end = this.tiltedFor(from, to);
    const order = swapped ? [...turns].reverse() : turns;
    const due = order.map((turn, i) => ({ turn, at: at + i * (gap === undefined ? 0.15 : gap / ms) }));
    const tipped = new Quaternion();
    let said = -Infinity;
    // By the clock, so that it takes as long as hands do even where the page is slow.
    const began = performance.now();
    for (let done = 0; done < 1 || due.length;) {
      await this.wait(Math.min(20, ms));
      const gone = (performance.now() - began) / ms;
      // Once it has arrived the gyro has nothing new to say, and a side may still be reported.
      if (done < 1 && performance.now() - said >= every) {
        // A real gyro is read only so often, so its last reading comes some time after it has arrived.
        said = performance.now();
        done = Math.min(1, gone);
        // Tipped by the hands meanwhile, as seen from outside, and it stays so.
        tipped.setFromAxisAngle(TIP_ABOUT, (tip * done * Math.PI) / 180);
        this.tiltTo(tipped.clone().multiply(start.clone().slerp(end, done)));
      }
      while (due.length && due[0].at <= gone) this.cube.turn(formatTurn(due.shift()!.turn));
    }
  }

  /** True if they had to turn the whole cube for it. */
  private holdLike(from: Hold, to: Hold): boolean {
    if (from.up === to.up && from.front === to.front) return false;
    this.app.sureOfHold();
    this.tiltTo(this.tiltedFor(from, to));
    return true;
  }

  /** Holds the cube turned to the side by this many degrees more. */
  tilt(degrees = 45): void {
    const tell = () => this.cube.tilt({ x: Math.sin(this.angle / 2), y: -Math.cos(this.angle / 2), z: 0, w: 0 });
    // A real cube never stops saying how it's held, so the app knows where it came from.
    tell();
    this.angle += (degrees * Math.PI) / 180;
    tell();
  }

  /** Does the scramble that's on screen. With `leave` it stops that many turns before the end. */
  async scramble(gap = 40, leave = 0): Promise<void> {
    this.tilt((-this.angle * 180) / Math.PI);
    for (;;) {
      const left = this.app.turnsLeft();
      // Null while there's no scramble yet.
      if (left && left.length <= leave) return;
      if (left) this.cube.turn(left[0]);
      await this.wait(gap);
    }
  }

  /** Turns it like someone who doesn't look at the screen. */
  private async turnOwn(count: number, gap: number): Promise<void> {
    let last = '';
    for (let i = 0; i < count; i++) {
      last = pick(['U', 'R', 'F', 'D', 'L', 'B'].filter((face) => face !== last), this.random);
      this.cube.turn(last + pick(['', "'", '2'], this.random));
      await this.wait(gap);
    }
  }

  /** Scrambles the cube without following the turns on screen, looks at it and solves it. */
  async ownScramble(seconds = 20): Promise<void> {
    await this.turnOwn(18, 220);
    await this.wait(3_500);
    await this.solveClumsily(seconds);
  }

  /** Connects a cube that's already scrambled, and solves it as it is. */
  async asItIs(seconds = 20): Promise<void> {
    await this.dropOut(300);
    this.cube.state = pretendSolve(50, this.random).start;
    while (!this.app.isConnected() || !this.app.turnsLeft()?.length) await this.wait(50);
    await this.wait(1_500);
    await this.solveClumsily(seconds);
  }

  /** Makes every turn a page asks for or, in a drill, waits for, until there's been none for a while or something to choose. */
  async follow(gap = 350, patience = 2_500): Promise<void> {
    for (let since = performance.now(); performance.now() - since < patience; await this.wait(gap)) {
      const did = await this.next();
      if (did === null) return;
      if (did) since = performance.now();
    }
  }

  /** The one that's due, with the whole cube turned first if it has to be. Null if there's something to choose, false if there's nothing to do. */
  async next(ms = LIKE_HANDS_MS, hands: LikeHands = {}): Promise<boolean | null> {
    const wanted = this.app.holdWanted?.();
    if (wanted && this.holdLike(this.app.heldAs(), wanted.now)) await this.wait(HELD_MS);
    const known = this.app.turnsKnown();
    if (!known) return null;
    const turn: NextTurn | undefined = this.app.turnShown() ?? known[0];
    if (!turn) return false;
    if (turn.middle) await this.turnLikeHands(middleText(this.app.heldAs(), turn), ms, hands);
    else if (turn.wide) await this.turnLikeHands(wideText(this.app.heldAs(), turn), ms, hands);
    else this.turn(formatTurn(turn));
    await this.wait(1);
    // That was the last one.
    if (wanted && !this.app.holdWanted!()) this.holdLike(this.app.heldAs(), wanted.then);
    return true;
  }

  /** Does the cross or the next pair, whichever comes now, the best way or with a detour first. */
  async step(detour = false, gap = 400): Promise<void> {
    const turn = async (turns: string) => {
      for (const one of parseTurns(turns)) {
        this.cube.turn(formatTurn(one));
        await this.wait(gap);
      }
    };
    const { state } = this.cube;
    if (crossDone(state)) return turn(`${detour ? "D D' D D' " : ''}${chooseNext(state, SOLVING_HOLD)?.way.turns ?? ''}`);
    const away = (from: string) => planCross(from).best;
    for (let i = 0; detour && i < 2; i++) {
      await turn(['R', 'F', 'L', 'B', 'D'].find((side) => away(applyTurns(this.cube.state, side)) > away(this.cube.state)) ?? '');
    }
    await turn(planCross(this.cube.state).route.text);
  }

  /** Does a drill's exercise from memory: sees it after this long, then turns. */
  async recall(seeing = 900, gap = 160): Promise<void> {
    await this.wait(seeing);
    for (let left = this.app.turnsKnown(); left?.length; left = this.app.turnsKnown()) {
      this.turn(formatTurn(left[0]));
      await this.wait(gap);
    }
  }

  /** Solves the cube as a person would, in this many seconds. With `until` it stops there. */
  async solve(seconds = 50, until = Infinity): Promise<void> {
    const known = this.solves.get(this.cube.state);
    if (!known) {
      this.cube.turn(invertTurns(formatTurns(parseTurns((this.app.turnsLeft() ?? []).join(' ')))));
      return;
    }
    this.cube.tilt(YELLOW_UP);
    await this.play(known.turns, [], seconds, until);
  }

  /** The same with a cross that's too long, stops, a last layer in two looks and hands that are never still, from any cube. */
  async solveClumsily(seconds = 50, until = Infinity): Promise<void> {
    const { perform, solution } = await import('../review/synthetic');
    const { state } = this.cube;
    await this.playRecording(perform(state, solution(state, this.random, { crossExtra: 3, twoLookPll: true }), this.random).recording, seconds, until);
  }

  /** The same with a wrong turn in PLL, so that pairs, OLL and PLL have to be done again. */
  async solveWithSlip(seconds = 50): Promise<void> {
    const { performSlip } = await import('../review/synthetic');
    await this.playRecording(performSlip(this.cube.state, this.random).recording, seconds);
  }

  private async playRecording({ turns, times, tilt }: Recording, seconds: number, until = Infinity): Promise<void> {
    const poses = Array.from({ length: tilt.length / 5 }, (_, i) => {
      const [at, x, y, z, w] = tilt.slice(i * 5, i * 5 + 5);
      return { at, q: { x: x / 1_000, y: -z / 1_000, z: y / 1_000, w: w / 1_000 } };
    });
    await this.play(turns.split(' ').map((turn, i) => ({ turn, at: times[i] })), poses.filter(({ at }) => at >= 0), seconds, until);
    if (until < seconds) return;
    // Some algorithms end with another side up. Afterward it's held as usual again.
    await this.wait(HELD_MS);
    this.cube.tilt(YELLOW_UP);
  }

  private async play(turns: PretendSolve['turns'], poses: readonly { at: number; q: RawQuaternion }[], seconds: number, until: number): Promise<void> {
    const scale = (seconds * 1_000) / turns[turns.length - 1].at;
    let began = performance.now();
    for (const one of [...poses, ...turns].sort((a, b) => a.at - b.at)) {
      if (one.at * scale > until * 1_000) return;
      const early = one.at * scale - (performance.now() - began);
      // Behind time, only the turns matter, and the rest comes later too: catching up would swallow the stops, and those tell the most.
      if (early < -20 && !('turn' in one)) continue;
      if (early < -20) began -= early;
      await this.wait(early);
      if ('turn' in one) this.cube.turn(one.turn);
      else this.cube.tilt(one.q);
    }
  }

  /** Ends with an error once something else was asked for, and so does everything that waits for it. */
  private wait(ms: number): Promise<void> {
    const { signal: stopped } = this.stopping;
    return wait(ms).then(() => stopped.throwIfAborted());
  }
}

/** As the cube's gyro reports it: turned over, with green still in front. */
const YELLOW_UP = { x: 0, y: -1, z: 0, w: 0 };
/** A quick quarter turn of the middle layer, or of two layers. */
const LIKE_HANDS_MS = 120;

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, Math.max(0, ms)); });
