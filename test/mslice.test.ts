import { describe, expect, it } from 'vitest';
import { OTHER_SIDE_MS, backAsOne, backAsWide, backText, firstOnCube, nextOnCube, sliceIn, stripAsOne } from '../src/app/walk';
import { OPPOSITE, SOLVING_HOLD, heldText, readAlg, wasWide } from '../src/cube/hold';
import { SOLVED, type Turn, applyTurns, formatTurn, parseTurns } from '../src/cube/state';
import { frameAt, makeReplay, reviewSolve } from '../src/review';
import { PLL, doing } from '../src/review/synthetic';
import type { StripTurn } from '../src/ui';
import { Director } from '../src/view3d/director';
import { pieceIndex } from '../src/view3d/pieces';
import { type Seen, seenIn } from '../src/view3d/seen';

/**
 * A turn of the middle layer, wherever a cube moves on screen: only the middle goes round. A real cube reports it as its two
 * sides, either one first and up to 400 ms apart, while its gyro, read about every 90 ms, says that the core went the other
 * way. All of it on made-up turns and made-up gyro readings.
 */

type Q = [number, number, number, number];
const DEGREE = Math.PI / 180;
const times = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const inverse = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const apart = (a: Q, b: Q) => (2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])))) / DEGREE;
const of = (seen: Seen, piece: number): Q => Array.from(seen.turned.slice(piece * 4, piece * 4 + 4)) as Q;
const [LEFT, RIGHT, FRONT] = [pieceIndex('L'), pieceIndex('R'), pieceIndex('F')];

/** By the centres of the two sides, which no other turn moves: how far they were ever drawn from where they began, and against each other. */
function sides(frames: readonly Seen[]) {
  const [first, last] = [frames[0], frames[frames.length - 1]];
  const against = (seen: Seen, piece: number) => times(inverse(of(seen, LEFT)), of(seen, piece));
  let [off, split] = [0, 0];
  for (const seen of frames) {
    off = Math.max(off, apart(of(first, LEFT), of(seen, LEFT)), apart(of(first, RIGHT), of(seen, RIGHT)));
    split = Math.max(split, apart(against(first, RIGHT), against(seen, RIGHT)));
  }
  return { off, split, middle: apart(against(first, FRONT), against(last, FRONT)) };
}

/** Yellow up and green in front, as the cube's gyro says it, and the same with the core gone round the axis from left to right. */
const HELD: Q = [0, 0, 1, 0];
const gone = (degrees: number) => { const [x, y, z, w] = times(HELD, [Math.sin((degrees * DEGREE) / 2), 0, 0, Math.cos((degrees * DEGREE) / 2)]); return { x, y, z, w }; };

interface Hands { swapped?: boolean; gap?: number; ms?: number; expect: 'due' | 'likely' | 'another turn is due' }

/** Hands make this turn of the middle layer on a real cube, and the picture is drawn sixty times a second. */
function live(text: 'M' | "M'" | 'M2', { swapped = false, gap = 30, ms = 110, expect }: Hands) {
  const director = new Director({ hold: SOLVING_HOLD });
  director.show(applyTurns(SOLVED, "R U F' L2 D B"));
  director.hold(gone(0), 0);
  for (let t = 0; t < 600; t += 16) director.picture(t);
  const [step] = readAlg(text.replace('2', ''), SOLVING_HOLD);
  const flicks = text.endsWith('2') ? 2 : 1;
  // The cube's core goes the other way round than the sides are reported to.
  const way = step.turns[0].face === 'L' ? (step.turns[0].quarters === 1 ? -1 : 1) : step.turns[0].quarters === 1 ? 1 : -1;
  if (expect === 'due') director.showNext({ face: 'R', quarters: flicks === 2 ? 2 : 1, middle: true }, 600);
  else director.showNext(expect === 'likely' ? null : { face: 'U', quarters: 1 }, 600, false, { likely: true });
  const events: { at: number; run: (now: number) => void }[] = [];
  for (let flick = 0; flick < flicks; flick++) {
    const start = 1_000 + flick * (ms + 250);
    const angle = (t: number) => way * 90 * (flick + Math.min(1, Math.max(0, (t - start) / ms)));
    // A reading about every 90 ms: a few degrees first, most of the way with the next, and the rest after that.
    // The first side is reported when the core is about half way, as a real cube does: before its gyro has said much.
    for (const t of [start + 20, start + 110, start + 200]) events.push({ at: t, run: (now) => director.hold(gone(angle(t)), now) });
    (swapped ? [...step.turns].reverse() : step.turns).forEach((turn, i) => events.push({ at: start + 0.5 * ms + i * gap, run: (now) => director.turn(turn, now) }));
  }
  events.sort((a, b) => a.at - b.at);
  const frames: Seen[] = [];
  for (let t = 600; t < 3_200; t += 1000 / 60) {
    while (events.length && events[0].at <= t) events.shift()!.run(t);
    frames.push(seenIn(director.picture(t), t));
  }
  return { ...sides(frames), turns: flicks * 90 };
}

describe('a turn of the middle layer as hands make it, live', () => {
  const places: Hands['expect'][] = ['due', 'likely', 'another turn is due'];
  const table = places.flatMap((expect) => (['M', "M'", 'M2'] as const).flatMap((text) => [false, true].flatMap((swapped) =>
    (text === 'M2' ? [0, 30, 120] : [0, 30, 120, 400]).map((gap) => ({ expect, text, swapped, gap })))));

  it.each(table)('$text where it is $expect, the second side $gap ms after the first (swapped: $swapped): only the middle goes round', ({ expect: where, text, swapped, gap }) => {
    for (const ms of [110, 200]) {
      const { off, split, middle, turns } = live(text, { swapped, gap, ms, expect: where });
      // The two sides stand still, and never go against each other.
      expect(off).toBeLessThan(8);
      expect(split).toBeLessThan(1);
      // The middle ends square, as far round as the hands turned it.
      expect(Math.abs(middle - (turns === 180 ? 180 : 90))).toBeLessThan(1);
    }
  });
});

/**
 * What a real cube sends, as measured on real solves and made up here: its gyro is read about every 90 ms, the first side
 * is reported when the core is half way round and the other 35 to 350 ms later, and a fast flick reads short at first.
 */
interface Sent { text?: 'M' | "M'" | 'M2'; side?: Turn; gap?: number; phase?: number; short?: number; gives?: number; expect?: 'nothing' | 'likely'; /** The gyro says nothing while the cube is still, as the pretend cube's doesn't. */ silent?: boolean }

function sent({ text, side, gap = 35, phase = 0, short = 1, gives = 0, expect: where = 'nothing', silent = false }: Sent) {
  const director = new Director({ hold: SOLVING_HOLD });
  director.show(applyTurns(SOLVED, "R U F' L2 D B"));
  director.hold(gone(0), 0);
  if (where === 'likely') director.showNext(null, 0, false, { likely: true });
  const ms = 130;
  const step = text ? readAlg(text.replace('2', ''), SOLVING_HOLD)[0] : null;
  const flicks = !text ? 0 : text.endsWith('2') ? 2 : 1;
  const way = !step ? 1 : step.turns[0].face === 'L' ? (step.turns[0].quarters === 1 ? -1 : 1) : step.turns[0].quarters === 1 ? 1 : -1;
  const starts = Array.from({ length: flicks }, (_, flick) => 1_000 + flick * (ms + 150));
  /** Where the core really is, and what the gyro says of it: short while it's fast, and right half a second later. */
  const core = (t: number) => starts.reduce((sum, start) => sum + 90 * Math.min(1, Math.max(0, (t - start) / ms)), 0)
    // A hand that gives way while it turns one side: there and back.
    + (side ? gives * Math.max(0, 1 - Math.abs(t - 1_100) / 120) : 0);
  // With `silent`: the slice before this one ended a moment ago, the same way round, and then the gyro said nothing.
  const earlier = (t: number) => (silent ? 90 * Math.min(1, Math.max(0, (t - 100) / 130)) - 90 : 0);
  const read = (t: number) => way * earlier(t) + way * starts.reduce((sum, start) => sum + 90 * (short + (1 - short) * Math.min(1, Math.max(0, (t - start - ms) / 500))) * Math.min(1, Math.max(0, (t - start) / ms)), side ? core(t) : 0);
  const events: { at: number; run: (now: number) => void }[] = [];
  // A hand never holds the cube quite as the picture has it: a few degrees off from the first reading on.
  for (let t = 60 + phase; t < 3_200; t += 90) if (!silent || t < 320 || (t > 1_000 && t < 2_000)) events.push({ at: t, run: (now) => director.hold(gone(4 + read(t)), now) });
  const reported: number[] = [];
  for (const start of starts) step!.turns.forEach((turn, i) => { reported.push(start + 0.5 * ms + i * gap); events.push({ at: reported.at(-1)!, run: (now) => director.turn(turn, now) }); });
  if (side) { reported.push(1_000 + 0.5 * ms); events.push({ at: reported[0], run: (now) => director.turn(side, now) }); }
  events.sort((a, b) => a.at - b.at);
  const frames: { at: number; seen: Seen }[] = [];
  for (let t = 0; t < 3_200; t += 1000 / 60) {
    while (events.length && events[0].at <= t) events.shift()!.run(t);
    const seen = seenIn(director.picture(t), t);
    if (t >= 600) frames.push({ at: t, seen });
  }
  const first = frames[0].seen;
  const own = side ? pieceIndex(side.face) : FRONT;
  const other = side ? pieceIndex(side.face === 'R' ? 'L' : 'R') : LEFT;
  /** How far a piece is drawn from another, against how they began. */
  const between = (seen: Seen, a: number, b: number) => apart(times(inverse(of(first, b)), of(first, a)), times(inverse(of(seen, b)), of(seen, a)));
  let [off, split, most, back, moving, held, sideStep, turnStep, was] = [0, 0, 0, 0, Infinity, 0, 0, 0, 0];
  let before = first;
  for (const { at, seen } of frames) {
    off = Math.max(off, apart(of(first, LEFT), of(seen, LEFT)), apart(of(first, RIGHT), of(seen, RIGHT)));
    split = Math.max(split, between(seen, RIGHT, LEFT));
    // The layer that turns, against one that doesn't: the middle against the left side, or the one side against the middle.
    const turned = side ? between(seen, own, FRONT) : between(seen, FRONT, LEFT);
    most = Math.max(most, turned);
    back = Math.max(back, most - turned);
    // From one picture to the next, at 60 a second: how far the layer that turns went, and how far a side that doesn't.
    turnStep = Math.max(turnStep, Math.abs(turned - was));
    sideStep = Math.max(sideStep, ...(side ? [other] : [LEFT, RIGHT]).map((piece) => apart(of(before, piece), of(seen, piece))));
    [was, before] = [turned, seen];
    if (turned >= 10) moving = Math.min(moving, at - reported[0]);
    if (side) held = Math.max(held, between(seen, other, FRONT));
  }
  const last = frames.at(-1)!.seen;
  return { off, split, back, moving, held, sideStep, turnStep, end: side ? between(last, own, FRONT) : between(last, FRONT, LEFT) };
}

describe('the live picture on what a real cube sends, made up', () => {
  const slices = (['nothing', 'likely'] as const).flatMap((where) => (['M', "M'", 'M2'] as const).flatMap((text) => (text === 'M2' ? [35, 150] : [35, 150, 350]).flatMap((gap) => [0, 30, 60].map((phase) => ({ where, text, gap, phase })))));

  it.each(slices)('$text where $where is expected, halves $gap ms apart, gyro every 90 ms from $phase: one smooth turn of the middle', ({ where, text, gap, phase }) => {
    for (const short of [1, 0.7]) {
      const { off, split, back, moving, sideStep, turnStep, end } = sent({ text, gap, phase, short, expect: where });
      // Neither side is ever drawn turning, not even leaning with the core's first twist, and they never part.
      expect(off).toBeLessThan(2);
      expect(split).toBeLessThan(2);
      expect(sideStep).toBeLessThan(1);
      // The middle goes one way only, and calmly: never more than a sixth of a quarter from one picture to the next, where it
      // used to be drawn 67° on in one. It's under way within two readings of the first side's report, and ends square.
      expect(back).toBeLessThan(3);
      expect(turnStep).toBeLessThan(18);
      expect(moving).toBeLessThan(200);
      expect(Math.abs(end - (text === 'M2' ? 180 : 90))).toBeLessThan(1);
    }
  });

  it.each([0, 30, 60])('a gyro that was silent for a while, readings from %i: the first one that twists is waited out like any other', (phase) => {
    for (const where of ['nothing', 'likely'] as const) {
      for (const gap of [35, 150]) {
        const { off, split, sideStep, turnStep, end } = sent({ text: 'M', gap, phase, expect: where, silent: true });
        expect([off < 2, split < 2, sideStep < 1, turnStep < 18, Math.abs(end - 90) < 1], `${where}, ${gap}: ${off}, ${split}, ${sideStep}, ${turnStep}, ${end}`).toEqual([true, true, true, true, true]);
      }
    }
  });

  const plain = (['R', 'L'] as const).flatMap((face) => ([1, 3] as const).flatMap((quarters) => [0, 30, 60].map((phase) => ({ face, quarters, phase }))));

  it.each(plain)('$face ($quarters) alone, the gyro still: drawn within one reading, and only that side', ({ face, quarters, phase }) => {
    const { moving, held, back, end } = sent({ side: { face, quarters }, phase });
    expect(moving).toBeLessThan(125);
    expect(held).toBeLessThan(1);
    expect(back).toBeLessThan(1);
    expect(Math.abs(end - 90)).toBeLessThan(1);
  });

  it.each(plain)('$face ($quarters) alone while the hand gives way 30 degrees and back: the side never goes back', ({ face, quarters, phase }) => {
    for (const gives of [30, -30]) {
      const { moving, back, end } = sent({ side: { face, quarters }, phase, gives });
      expect(moving).toBeLessThan(160);
      expect(back).toBeLessThan(10);
      expect(Math.abs(end - 90)).toBeLessThan(1);
    }
  });
});

/** The review's replay of a stored solve, drawn by the same director that the review page uses. */
function replayed(solve: Parameters<typeof reviewSolve>[0], recording: Parameters<typeof reviewSolve>[1], from = -Infinity, to = Infinity) {
  const replay = makeReplay(reviewSolve(solve, recording)!);
  const director = new Director({ hold: SOLVING_HOLD });
  const frames: Seen[] = [];
  let [before, moving, clock] = ['', [] as string[], 10_000];
  for (let t = Math.max(replay.start, from); t <= Math.min(replay.end, to); t += 1000 / 60) {
    const { state, turning, orientation } = frameAt(replay, t);
    const faces = turning.map(({ turn }) => turn.face as string);
    if (state !== before || moving.some((face) => !faces.includes(face))) director.show(state);
    for (const { turn, progress } of turning) director.setTurn(turn.face, turn.quarters === 3 ? -progress : progress, clock);
    director.hold(orientation, clock);
    [before, moving] = [state, faces];
    // Drawn as the page draws it: one picture a frame, with whatever easing the picture does.
    clock += 1000 / 60;
    frames.push(seenIn(director.picture(clock), t));
  }
  return sides(frames);
}

describe('a turn of the middle layer in the review’s replay', () => {
  it.each(['H', 'Ua', 'Ub', 'Z'])('the %s perm of a solve stored without its gyro: the two sides stand still all the way', (name) => {
    const { solve, recording } = doing(PLL[name]);
    const { off, split } = replayed(solve, recording);
    expect(split).toBeLessThan(1);
    expect(off).toBeLessThan(3);
  });

  /** The same with the gyro a real cube stores: a reading about every 90 ms, and the core gone round by the time the sides are reported. */
  function withGyro({ solve, recording }: ReturnType<typeof doing>) {
    const turns = parseTurns(recording.turns);
    const flicks = turns.flatMap((turn, i) => (turn.face === 'L' && turns[i + 1]?.face === 'R' && (turn.quarters + turns[i + 1].quarters) % 4 === 0
      ? [{ at: recording.times[i], way: turn.quarters === 1 ? -1 : 1 }] : []));
    const tilt: number[] = [];
    for (let t = -900; t <= solve.time + 600; t += 90) {
      const angle = flicks.reduce((sum, { at, way }) => sum + way * 90 * Math.min(1, Math.max(0, (t - (at - 100)) / 100)), 0);
      const { x, y, z, w } = gone(angle);
      tilt.push(Math.round(t), ...[x, y, z, w].map((v) => Math.round(v * 1_000)));
    }
    return { solve, recording: { ...recording, tilt } };
  }

  it.each(['H', 'Ua', 'Ub', 'Z'])('the %s perm of a solve stored with its gyro: the two sides stand still all the way', (name) => {
    const { solve, recording } = withGyro(doing(PLL[name]));
    expect(reviewSolve(solve, recording)!.holds.tilt).not.toBeNull();
    const { off, split } = replayed(solve, recording);
    expect(split).toBeLessThan(1);
    // What's left is the hand's own rocking as the gyro stored it, eased in.
    expect(off).toBeLessThan(12);
  });
});

describe('a wrong turn of the middle layer is taken back as one', () => {
  const wrong = (text: string) => ({ id: 'undo', text, wrong: true });
  const turns = (text: string): Turn[] => parseTurns(text);
  const H = readAlg(PLL.H, SOLVING_HOLD);
  // Yellow up and green in front, hands turning M: the cube says L and R'. Taken back in the other order.
  const table = [
    { made: "M (L R')", ahead: "R L'", quarters: 2, asked: "M'" },
    { made: "M (R' L)", ahead: "L' R", quarters: 2, asked: "M'" },
    { made: "M' (L' R)", ahead: "R' L", quarters: 2, asked: 'M' },
    { made: 'M2', ahead: 'R2 L2', quarters: 4, asked: 'M2' },
    { made: 'M2, the other side first', ahead: 'L2 R2', quarters: 4, asked: 'M2' },
  ];

  it.each(table)('$made: the line, the strip, the arrow and the voice ask for $asked', ({ ahead, quarters, asked }) => {
    const rest = turns(`${ahead} U L2 R2`);
    const back = backAsOne(wrong(ahead.split(' ')[0]), rest, quarters);
    expect(backText(SOLVING_HOLD, back)).toBe(asked);
    const strip = stripAsOne([back, wrong(ahead.split(' ')[1]), { id: 1, text: 'U' }], SOLVING_HOLD);
    expect(strip.map(({ text }) => text)).toEqual([asked, 'U']);
    const { middle, wait } = nextOnCube(back, rest, H);
    expect(middle).toMatchObject({ middle: true });
    expect(wait).toBe(0);
  });

  it('with only one side reported yet, nothing is asked until the other has had its time', () => {
    const back = backAsOne(wrong("R'"), turns("R' U L2 R2 U2"), 1);
    expect(back.unsure).toBe(true);
    expect(back.middle).toBeUndefined();
    expect(nextOnCube(back, turns("R' U L2 R2"), H).wait).toBe(OTHER_SIDE_MS);
    // In an algorithm without such turns a wrong side is just that, and asked back at once.
    const plain = backAsOne(wrong("R'"), turns("R' U R U' F"), 1);
    expect(plain.unsure).toBeUndefined();
    expect(nextOnCube(plain, turns("R' U R U' F"), readAlg("R U R' U'", SOLVING_HOLD)).wait).toBe(0);
  });

  it('a wrong side followed by the side opposite that is due is not one turn', () => {
    const back = backAsOne(wrong("R'"), turns("R' L U"), 1, false);
    expect(back.middle).toBeUndefined();
    expect(backText(SOLVING_HOLD, back)).toBe(heldText(SOLVING_HOLD, "R'"));
  });

  it('the picture is told that a slice may come, in any algorithm that has one, and before its first turn', () => {
    expect(sliceIn(turns("U L R' U"))).toBe(true);
    expect(sliceIn(turns("U L R U L'"))).toBe(false);
    expect(nextOnCube({ id: 1, text: 'U' }, turns('U L2 R2'), H, 2).unshown).toEqual({ likely: true });
    expect(nextOnCube({ id: 1, text: 'U' }, turns("U R U'"), readAlg("R U R' U'", SOLVING_HOLD), 2).unshown).toBeUndefined();
    expect(firstOnCube(turns('L2 R2 U L2 R2'))).toMatchObject({ likely: true, turn: { middle: true } });
    expect(firstOnCube(turns("U R U' R'"))).toBeUndefined();
  });
});

describe('a wrong turn of two layers is taken back as one', () => {
  const wrong = (text: string): StripTurn => ({ id: 'undo', text, wrong: true });
  const HOLDS = [SOLVING_HOLD, readAlg('x y', SOLVING_HOLD)[1].hold, readAlg("z' y2", SOLVING_HOLD)[1].hold];
  const table = HOLDS.flatMap((hold, i) => ['r', 'l', 'u', 'd', 'f', 'b'].flatMap((side) => ['', "'"].map((way) => ({ hold, made: side + way, asked: side + (way ? '' : "'"), held: i }))));

  it.each(table)('$made, held the way number $held: the line, the strip, the arrow and the voice ask for $asked', ({ hold, made, asked }) => {
    // The cube reports the side that stayed, and its gyro says that the whole cube went round with it.
    const [{ turns: [said], hold: after }] = readAlg(made, hold);
    expect(wasWide(said, hold, after)).toBe(true);
    expect(wasWide(said, hold, hold)).toBe(false);
    const undo = formatTurn({ face: said.face, quarters: said.quarters === 1 ? 3 : 1 });
    const back = backAsWide(wrong(undo), said);
    expect(backText(after, back)).toBe(asked);
    // What's asked puts the turn back and the cube in the hands as it was.
    const [{ turns, hold: then }] = readAlg(asked, after);
    expect([turns.map(formatTurn).join(' '), then]).toEqual([undo, hold]);
    expect(stripAsOne([back, { id: 1, text: 'U' }], after).map(({ text }) => text)).toEqual([asked, 'U']);
    expect(nextOnCube(back, [], []).middle).toEqual({ face: OPPOSITE[said.face], quarters: said.quarters === 1 ? 3 : 1, wide: true });
  });

  it('a wrong side with the cube held as before is that side, and so is one after another side went with the cube', () => {
    expect(backAsWide(wrong("L'"), null).wide).toBeUndefined();
    expect(backAsWide(wrong("L'"), { face: 'D', quarters: 1 }).wide).toBeUndefined();
    expect(backAsWide(wrong("L'"), { face: 'L', quarters: 3 }).wide).toBeUndefined();
    // A regrip of another kind with it: about another axis, or the other way round.
    const [{ turns: [said] }] = readAlg('r', SOLVING_HOLD);
    expect(wasWide(said, SOLVING_HOLD, readAlg('x', SOLVING_HOLD)[0].hold)).toBe(true);
    expect(wasWide(said, SOLVING_HOLD, readAlg('y', SOLVING_HOLD)[0].hold)).toBe(false);
    expect(wasWide(said, SOLVING_HOLD, readAlg("x'", SOLVING_HOLD)[0].hold)).toBe(false);
  });

  it('twice the same way is a half turn of the two layers, and a slice stays a slice', () => {
    const [{ turns: [said], hold: after }] = readAlg('r', SOLVING_HOLD);
    const twice = backAsWide(wrong(`${said.face}2`), said);
    expect(backText(readAlg('r', after)[0].hold, twice)).toBe('r2');
    const slice = backAsOne(wrong("R'"), parseTurns("R' L U"), 2);
    expect(backAsWide(slice, { face: 'R', quarters: 1 })).toBe(slice);
  });
});
