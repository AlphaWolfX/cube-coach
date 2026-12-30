import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type Command, CubeControl, type ReportedTurn } from '../src/cues/control';
import { degreesBetween } from '../src/cues/tip';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { FACES, SOLVED, type Turn, applyTurn, applyTurns, formatTurn, formatTurns, parseTurns } from '../src/cube/state';

const START = applyTurns(SOLVED, "R U F2 L' D B2");

/** What the cube reports: a half turn is two quarter turns. */
const quarters = (turns: Turn[]): Turn[] =>
  turns.flatMap((turn) => (turn.quarters === 2 ? [{ ...turn, quarters: 1 as const }, { ...turn, quarters: 1 as const }] : [turn]));

interface Play { gap?: number; wait?: number; before?: number; start?: string }

/** Turns a cube at an even speed, then lets go. Checks the control whenever it asks, as the app does. */
function play(turns: Turn[], { gap = 200, wait = 2_000, before = 600, start = START }: Play = {}): Command | null {
  const control = new CubeControl();
  control.open(start, 0);
  let now = before - gap;
  let state = start;
  let command: Command | null = null;
  const runTo = (end: number) => {
    while (!command && control.dueAt !== null && control.dueAt <= end) command = control.check(control.dueAt);
  };
  for (const turn of quarters(turns)) {
    now += gap;
    runTo(now - 0.01);
    state = applyTurn(state, turn);
    control.turn({ turn: formatTurn(turn), state, localTime: now, cubeTime: now * 1.02 }, now);
  }
  runTo(now + wait);
  return command;
}
const played = (text: string, options?: Play) => play(parseTurns(text), options);

describe('commands by turning', () => {
  it('are exactly four turns one way, or back and forth twice, on any side', () => {
    const all = FACES.flatMap((face) => ([1, 3] as const).map((q): Turn => ({ face, quarters: q })));
    const found: Record<string, string[]> = { next: [], again: [] };
    for (const a of all) for (const b of all) for (const c of all) for (const d of all) {
      const command = play([a, b, c, d]);
      if (command) found[command].push(formatTurns([a, b, c, d]));
    }
    const words = (list: string[]) => list.sort();
    expect(words(found.next)).toEqual(words(FACES.flatMap((f) => [`${f} ${f} ${f} ${f}`, `${f}' ${f}' ${f}' ${f}'`])));
    expect(words(found.again)).toEqual(words(FACES.flatMap((f) => [`${f} ${f}' ${f} ${f}'`, `${f}' ${f} ${f}' ${f}`])));
    for (const text of [...found.next, ...found.again]) expect(applyTurns(START, text)).toBe(START);
  });

  it('are never the start of a scramble, wherever it pauses', () => {
    // A scramble never turns the same side twice running, so its first four quarter turns are in its first four turns.
    const all = FACES.flatMap((face) => ([1, 2, 3] as const).map((q): Turn => ({ face, quarters: q })));
    for (const a of all) for (const b of all) for (const c of all) {
      if (a.face === b.face || b.face === c.face) continue;
      const list = quarters([a, b, c]);
      if (list.length >= 4) expect(play(list.slice(0, 4))).toBeNull();
      expect(play(list)).toBeNull();
    }
  });

  it('are never part of a last-layer algorithm, wherever it pauses', () => {
    const algs = [
      "F R U R' U' F'", "f R U R' U' f'", "R U R' U R U2 R'", "R U2 R' U' R U' R'", "R U R' U R U' R' U R U2 R'", "R U2 R2 U' R2 U' R2 U2 R",
      "R2 D R' U2 R D' R' U2 R'", "r U R' U' r' F R F'", "F' r U R' U' r' F R",
      "x R' U R' D2 R U' R' D2 R2 x'", "R' U L' U2 R U' R' U2 R L", "R U R' F' R U R' U' R' F R2 U' R'", "R U R' U' R' F R2 U' R' U' R U R' F'",
      "M2 U M U2 M' U M2", "M2 U M2 U2 M2 U M2", "M' U M2 U M2 U M' U2 M2", "F R U' R' U' R U R' F' R U R' U' R' F R F'",
      "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'",
    ];
    for (const alg of algs) for (const auf of ['', 'U', "U'", 'U2']) {
      const list = quarters(algTurns(`${auf} ${alg}`, SOLVING_HOLD));
      for (let end = 1; end <= list.length; end++) expect(play(list.slice(0, end), { gap: 120 })).toBeNull();
    }
  });

  it('need still hands before and after', () => {
    expect(played('U U U U', { before: 300 })).toBeNull();
    expect(played('U U U U', { gap: 950 })).toBeNull();
    expect(played('U U U U', { wait: 400 })).toBeNull();
    expect(played('U U U U', { gap: 700, wait: 900 })).toBeNull();
    expect(played("U U U U'")).toBeNull();
    expect(played('U2 U2')).toBe('next');
  });

  it('are seen at any pace, but not in the middle of turning on and on', () => {
    let seed = 5;
    const between = (a: number, b: number) => { seed = (seed * 48_271) % 2_147_483_647; return a + (b - a) * (seed / 2_147_483_647); };
    /** Share of tries in which this many turns gave a command. */
    const share = (count: number, pace: () => number, turnAt: (i: number) => string) => Array.from({ length: 100 }, () => {
      let at = 600;
      let state = START;
      const control = new CubeControl();
      control.open(START, 0);
      const seen = (end: number) => control.dueAt !== null && control.dueAt < end && control.check(control.dueAt) !== null;
      for (let i = 0; i < count; i++) {
        state = applyTurns(state, turnAt(i));
        control.turn({ turn: turnAt(i), state, localTime: at, cubeTime: at }, at);
        at += pace();
        if (seen(i < count - 1 ? at : Infinity)) return true;
      }
      return false;
    }).filter(Boolean).length / 100;
    const round = () => 'R';
    const toAndFro = (i: number) => (i % 2 ? "R'" : 'R');
    for (const turnAt of [round, toAndFro]) {
      for (const [from, to] of [[100, 350], [250, 500], [350, 650], [450, 750], [450, 450], [780, 780]]) {
        const pace = () => between(from, to);
        expect(share(4, pace, turnAt)).toBe(1);
        for (const count of [5, 8, 11]) expect(share(count, pace, turnAt)).toBeLessThan(0.03);
      }
    }
  });

  /** Feeds turns by hand: [turn, arrival, cube's clock, whether it was recovered]. */
  function feed(list: [string, number, number?, boolean?][], commands?: Command[]) {
    const control = new CubeControl();
    control.open(START, 0, commands);
    let state = START;
    for (const [turn, at, cubeTime = at, lost = false] of list) {
      state = applyTurns(state, turn);
      control.turn({ turn, state, localTime: lost ? null : at, cubeTime: lost ? null : cubeTime }, at);
    }
    return control;
  }

  it('go by the cube’s clock when Bluetooth delivers turns in a burst', () => {
    const late = feed([['R', 600, 100], ['R', 1_500, 300], ['R', 1_510, 500], ['R', 1_520, 700]]);
    expect(late.check(2_019)).toBeNull();
    expect(late.check(2_020)).toBe('next');
  });

  it('ignore turns that were lost and recovered', () => {
    expect(feed([['R', 600], ['R', 800, 0, true], ['R', 810], ['R', 1_000]]).check(5_000)).toBeNull();
  });

  it('can be given again after a miscount or a slip, once the hands have stopped, but not in a scramble', () => {
    const row = (turns: string, from: number): [string, number][] => turns.split(' ').map((turn, i) => [turn, from + i * 200]);
    for (const slip of ['U', "U U'", 'R R R', 'R R R R R', "R R' R", 'U2', "U U' U U' U"]) {
      const slips = row(slip.replace('U2', 'U U'), 600);
      expect(feed([...slips, ...row('R R R R', 2_600)]).check(5_000), slip).toBe('next');
      expect(feed([...slips, ...row("F' F F' F", 2_600)]).check(5_000), slip).toBe('again');
      expect(feed([...slips, ...row('R R R R', slips.at(-1)![1] + 900)]).check(5_000), slip).toBeNull();
    }
    expect(feed([...row('U R', 600), ...row('R R R R', 2_600)]).check(5_000)).toBeNull();
    expect(feed([...row("U R R' U'", 600), ...row('R R R R', 2_600)]).check(5_000)).toBe('next');
  });

  it('happen once, and only if the screen wants them', () => {
    const control = feed([['R', 600], ['R', 800], ['R', 1_000], ['R', 1_200]]);
    expect(control.check(2_000)).toBe('next');
    expect(control.isOpen).toBe(false);
    expect(control.check(3_000)).toBeNull();
    const without = feed([['R', 600], ['R', 800], ['R', 1_000], ['R', 1_200]], ['again']);
    expect(without.check(2_000)).toBeNull();
    expect(without.isOpen).toBe(true);
  });

  it('ignores the turn that finished the solve, and closes if turns went missing', () => {
    const control = new CubeControl();
    control.open(SOLVED, 0);
    const report = (turn: string, state: string): ReportedTurn => ({ turn, state, localTime: 5, cubeTime: 5 });
    control.turn(report('R', SOLVED), 5);
    expect([control.isOpen, control.dueAt]).toEqual([true, null]);
    control.turn(report('R', applyTurns(SOLVED, 'U R')), 900);
    expect(control.isOpen).toBe(false);
  });
});

describe('tipping the cube over and back', () => {
  let seed = 7;
  const random = () => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647; };
  const between = (a: number, b: number) => a + (b - a) * random();
  const axis = () => new Vector3(between(-1, 1), between(-1, 1), between(-1, 1)).normalize();
  const turned = (around: Vector3, degrees: number) => new Quaternion().setFromAxisAngle(around, (degrees * Math.PI) / 180);

  /** Readings of a movement, given in degrees about one axis (or as a pose) at each moment, with the noise, gaps and jitter of Bluetooth. */
  function sees(move: (t: number) => number | Quaternion, { hz = 10, length = 3_000, around = axis() } = {}): boolean {
    const control = new CubeControl();
    control.open(START, 0, ['more']);
    const held = turned(axis(), between(0, 180));
    for (let t = 0; t < length; t += (1_000 / hz) * between(0.75, 1.25)) {
      if (random() < 0.03) continue;
      const pose = move(t);
      const q = held.clone().multiply(typeof pose === 'number' ? turned(around, pose) : pose).multiply(turned(axis(), between(0, 2)));
      if (random() < 0.5) q.set(-q.x, -q.y, -q.z, -q.w);
      control.tilt(q, t);
      if (control.check(t)) return true;
    }
    return control.dueAt !== null && control.check(control.dueAt) === 'more';
  }
  const share = (times: number, act: () => boolean) => Array.from({ length: times }, act).filter(Boolean).length / times;
  /** Out to `far` degrees and back again, `took` milliseconds in all, with a short stop at the far end. */
  const over = (far: number, took: number, from = 600) => (t: number) => {
    const p = Math.min(1, Math.max(0, (t - from) / took));
    return far * Math.min(1, 1.25 * Math.sin(Math.PI * p));
  };

  it('is seen at ten readings a second, about any axis', () => {
    expect(share(400, () => sees(over(between(165, 180), between(500, 1_000))))).toBeGreaterThan(0.97);
  });

  const ease = (p: number) => { const x = Math.min(1, Math.max(0, p)); return x * x * (3 - 2 * x); };
  /** Turned over in `each` milliseconds, held there for `look`, and turned back. */
  const flip = (each: number, look: number, from: number) => {
    const far = between(165, 180);
    return (t: number) => far * (ease((t - from) / each) - ease((t - from - each - look) / each));
  };

  it('is seen from wherever the cube has been still for a moment', () => {
    for (const still of [600, 900, 1_300]) for (const hz of [10, 25]) {
      const seen = share(150, () => {
        const [shift, tipped, by] = [axis(), axis(), between(12, 45)];
        const go = flip(between(300, 450), between(0, 150), 1_200 + still);
        return sees((t) => turned(shift, by * ease((t - 1_000) / 200)).multiply(turned(tipped, go(t))), { hz, length: 4_500 });
      });
      expect(seen).toBeGreaterThan(0.95);
    }
  });

  it('isn’t a look at the bottom', () => {
    for (const hz of [10, 25]) {
      expect(share(300, () => sees(flip(between(400, 500), between(300, 600), 600), { hz }))).toBeLessThan(0.15);
      expect(share(300, () => sees(flip(between(300, 500), between(600, 1_500), 600), { hz, length: 4_000 }))).toBe(0);
    }
  });

  it('isn’t confused with shaking, looking around or picking the cube up', () => {
    expect(share(300, () => sees((t) => (t < 500 ? 0 : between(20, 35) * Math.sin(t / 32))))).toBe(0);
    expect(share(300, () => sees(over(between(60, 110), between(500, 1_400))))).toBe(0);
    expect(share(300, () => sees((t) => Math.min(90, Math.max(0, (t - 600) / 5))))).toBe(0);
  });

  it('isn’t turning white up to scramble, which never comes back', () => {
    expect(share(300, () => sees((t) => Math.min(180, Math.max(0, (t - 600) / 3))))).toBe(0);
  });

  it('isn’t tipping it over to study the other side for a while', () => {
    expect(share(300, () => sees((t) => (t < 600 ? 0 : t < 2_600 ? Math.min(180, (t - 600) / 2) : Math.max(0, 180 - (t - 2_600) / 2)), { length: 4_000 }))).toBe(0);
  });

  it('doesn’t count while turning, or once a scramble is under way', () => {
    const control = new CubeControl();
    control.open(START, 0);
    for (const [turns, at] of [['R', 100], ['R U', 200]] as const) {
      control.turn({ turn: turns.at(-1)!, state: applyTurns(START, turns), localTime: at, cubeTime: at }, at);
    }
    const across = new Vector3(1, 0, 0);
    let command: Command | null = null;
    for (let t = 200; t < 4_000; t += 100) {
      control.tilt(turned(across, over(180, 1_000, 1_500)(t)), t);
      command ??= control.check(t);
    }
    expect(command).toBeNull();
  });

  it('measures angles as three.js does', () => {
    for (let i = 0; i < 200; i++) {
      const [a, b] = [turned(axis(), between(0, 360)), turned(axis(), between(0, 360))];
      expect(degreesBetween(a, b)).toBeCloseTo((a.angleTo(b) * 180) / Math.PI, 3);
    }
  });
});
