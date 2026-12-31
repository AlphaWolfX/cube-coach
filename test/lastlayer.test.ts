import { describe, expect, it } from 'vitest';
import { type Hold, SOLVING_HOLD, algTurns, readAlg } from '../src/cube/hold';
import { type Pieces, SOLVED, applyTurn, applyTurns, fromPieces, toPieces } from '../src/cube/state';
import { CASES, OLL, PLL, matchAlg, recognise, tidy, wayTurns } from '../src/lastlayer';

/** The top layer by place, for yellow up and green in front: row by row from the back left, then each side from its left end. */
const TOP = [35, 34, 33, 32, 31, 30, 29, 28, 27];
const SIDES = [[26, 25, 24], [44, 43, 42], [53, 52, 51], [17, 16, 15]];
const FRONTS: Hold[] = (['F', 'L', 'B', 'R'] as const).map((front) => ({ up: 'D', front }));
const QUARTERS = [0, 1, 2, 3] as const;
const turnTop = (state: string, quarters: number) => applyTurns(state, 'D '.repeat(quarters));
const isYellow = (state: string) => TOP.every((i) => state[i] === 'D');
const f2lIsSolved = (state: string) => [...SOLVED].every((c, i) => TOP.includes(i) || SIDES.flat().includes(i) || state[i] === c);
const run = (alg: string, state = SOLVED, hold: Hold = SOLVING_HOLD) => algTurns(alg, hold).reduce(applyTurn, state);
const before = (alg: string, end = SOLVED) => algTurns(alg, SOLVING_HOLD).reverse()
  .reduce((state, turn) => applyTurn(state, { ...turn, quarters: (4 - turn.quarters) as 1 }), end);

const permutations = (list: number[]): number[][] => (list.length < 2 ? [list]
  : list.flatMap((x, i) => permutations(list.toSpliced(i, 1)).map((rest) => [x, ...rest])));
const swapsNeeded = (list: number[]) => list.reduce((n, a, i) => n + list.slice(i + 1).filter((b) => b < a).length, 0);

/** Every way to arrange a yellow top (288), and every way to twist one (216). */
const lastLayer = (pieces: Partial<Pieces>) => {
  const { cp, co, ep, eo } = toPieces(SOLVED);
  return fromPieces({ cp, co, ep, eo, ...pieces });
};
const ARRANGED = permutations([4, 5, 6, 7]).flatMap((corners) => permutations([4, 5, 6, 7])
  .filter((edges) => (swapsNeeded(corners) + swapsNeeded(edges)) % 2 === 0)
  .map((edges) => lastLayer({ cp: [0, 1, 2, 3, ...corners], ep: [0, 1, 2, 3, ...edges, 8, 9, 10, 11] })));
const TWISTED = Array.from({ length: 81 }, (_, n) => [n % 3, Math.floor(n / 3) % 3, Math.floor(n / 9) % 3, Math.floor(n / 27)])
  .filter((twists) => twists.reduce((a, b) => a + b) % 3 === 0)
  .flatMap((twists) => Array.from({ length: 16 }, (_, n) => [n & 1, (n >> 1) & 1, (n >> 2) & 1, n >> 3])
    .filter((flips) => flips.reduce((a, b) => a + b) % 2 === 0)
    .map((flips) => lastLayer({ co: [0, 0, 0, 0, ...twists], eo: [0, 0, 0, 0, ...flips, 0, 0, 0, 0] })));

const nameOf = (state: string, hold = SOLVING_HOLD) => {
  const reading = recognise(state, hold);
  return 'case' in reading ? reading.case.id : reading.step;
};

/** Every case as it's usually drawn: the top row by row, then the front, right, back and left sides from their left ends. */
const OLL_PICTURES = `
.../.Y./... .Y. YYY .Y. YYY    .../.Y./... .YY .Y. YY. YYY    .../.Y./..Y .Y. .YY .YY .YY
..Y/.Y./... YY. YY. .Y. YY.    .../.YY/.YY ... ..Y .YY .YY    .YY/.YY/... YY. Y.. ... YY.
.Y./YY./Y.. .YY .YY ..Y ...    Y../YY./.Y. Y.. YY. YY. ...    .Y./YY./..Y YY. .Y. Y.. Y..
..Y/YY./.Y. ..Y .Y. .YY ..Y    .../.YY/YY. ..Y ..Y .YY .Y.    YY./.YY/... YY. Y.. Y.. .Y.
.../YYY/Y.. .YY ..Y .YY ...    .../YYY/..Y YY. ... YY. Y..    .../YYY/..Y .Y. ..Y .YY ..Y
..Y/YYY/... YY. Y.. .Y. Y..    Y../.Y./..Y .Y. .Y. YY. .YY    Y.Y/.Y./... YYY .Y. .Y. .Y.
Y.Y/.Y./... .Y. YY. .Y. .YY    Y.Y/.Y./Y.Y .Y. .Y. .Y. .Y.    .Y./YYY/.Y. ... Y.Y ... Y.Y
.Y./YYY/.Y. ..Y ... Y.. Y.Y    YYY/YYY/.Y. Y.Y ... ... ...    .YY/YYY/.YY Y.. ... ..Y ...
.YY/YYY/YY. ..Y ... ... Y..    .YY/YYY/.Y. Y.. Y.. ... Y..    .Y./YYY/YY. ..Y ..Y ..Y ...
YYY/YY./Y.Y .Y. .Y. ... ...    .YY/YY./..Y YY. .Y. ..Y ...    .Y./YY./Y.Y .Y. .YY ... Y..
.YY/.YY/..Y YY. ... ..Y .Y.    ..Y/.YY/.YY Y.. ... .YY .Y.    ..Y/YYY/..Y YY. ... .YY ...
.../YYY/Y.Y .Y. ..Y .Y. Y..    Y../.YY/.YY Y.. ..Y .Y. .Y.    YY./.YY/..Y .Y. ... Y.. .YY
YY./YY./..Y YY. .YY ... ...    .YY/YY./Y.. .Y. YY. ..Y ...    ..Y/YYY/Y.. .Y. Y.. .YY ...
Y../YYY/..Y .Y. ... YY. ..Y    .Y./YY./Y.Y .Y. .Y. Y.Y ...    Y.Y/YY./.Y. Y.Y .Y. .Y. ...
YYY/YY./... YYY .Y. ... ...    ..Y/.YY/.YY ... ... .Y. YYY    ..Y/YYY/..Y .Y. ... .Y. Y.Y
YY./.Y./YY. ... YYY ... .Y.    .Y./.YY/... YY. Y.Y ..Y .Y.    .Y./YY./... .YY .Y. Y.. Y.Y
.Y./.YY/... .YY ... Y.. YYY    .../.YY/.Y. ..Y ... YY. YYY    .../YYY/... .YY ... YY. Y.Y
.Y./.Y./.Y. ..Y .Y. Y.. YYY    .../.YY/.Y. ... Y.Y .Y. YYY    .Y./.YY/... .Y. Y.Y ... YYY
.Y./.Y./.Y. ... YYY ... YYY    .../YYY/... .Y. Y.Y .Y. Y.Y    Y.Y/YYY/Y.Y .Y. ... .Y. ...
`.trim().split(/\s{2,}|\n/);
const picture = (state: string) => {
  const yellow = (places: number[]) => places.map((i) => (state[i] === 'D' ? 'Y' : '.')).join('');
  return `${[0, 3, 6].map((i) => yellow(TOP.slice(i, i + 3))).join('/')} ${SIDES.map(yellow).join(' ')}`;
};

/**
 * Where each PLL sends the corners (1 front-right, 2 back-right, 3 back-left, 4 front-left) and the edges
 * (f, r, b, l), as in the usual diagrams, up to a turn of the whole top layer.
 */
const PLL_LOOPS: Record<string, string> = {
  Aa: '132', Ab: '123', E: '12 34', F: '12 fb', Ga: '134 fbr', Gb: '134 flb', Gc: '134 flr', Gd: '134 rlb', H: 'fb rl',
  Ja: '12 rb', Jb: '12 fr', Na: '24 rl', Nb: '13 rl', Ra: '12 bl', Rb: '23 fr', T: '12 rl', Ua: 'frl', Ub: 'flr',
  V: '13 rb', Y: '13 bl', Z: 'fr bl',
};
const loopsDone = (loops: string): string => {
  const places = (names: string) => [...names].map((name) => ('1234'.includes(name) ? '1234'.indexOf(name) + 4 : 'frbl'.indexOf(name)));
  // State slots: corners front-right, front-left, back-left, back-right of the yellow side; edges orange, green, red, blue.
  const cornerSlot = [5, 6, 7, 4];
  const edgeSlot = [5, 6, 7, 4];
  const { cp, co, ep, eo } = toPieces(SOLVED);
  for (const loop of loops.split(' ')) {
    const list = places(loop);
    list.forEach((from, i) => {
      const to = list[(i + 1) % list.length];
      if (from > 3) cp[cornerSlot[to - 4]] = cornerSlot[from - 4];
      else ep[edgeSlot[to]] = edgeSlot[from];
    });
  }
  return fromPieces({ cp, co, ep, eo });
};

describe('last layer cases', () => {
  it('has all 57 OLLs and 21 PLLs, with two to five different algorithms each', () => {
    expect(OLL.map((c) => c.id)).toEqual(Array.from({ length: 57 }, (_, i) => `OLL ${i + 1}`));
    expect(new Set(PLL.map((c) => c.id)).size).toBe(21);
    for (const c of CASES) {
      expect(c.algs.length, c.id).toBeGreaterThanOrEqual(2);
      expect(c.algs.length, c.id).toBeLessThanOrEqual(5);
      expect(new Set(c.algs.map((alg) => alg.text)).size, c.id).toBe(c.algs.length);
    }
  });

  it('gives each case the picture it has in every OLL chart', () => {
    expect(OLL.map((c) => picture(before(c.algs[0].text)))).toEqual(OLL_PICTURES);
  });

  it('gives each PLL the swaps it has in every PLL chart', () => {
    for (const c of PLL) for (const alg of c.algs) {
      const done = loopsDone(PLL_LOOPS[c.id]);
      const views = FRONTS.flatMap((hold) => QUARTERS.map((q) => turnTop(run(alg.text, SOLVED, hold), q)));
      expect(views, `${c.id} ${alg.text}`).toContain(done);
    }
  });

  it('keeps the first two layers with every algorithm, and does only its own case', () => {
    for (const c of CASES) for (const alg of c.algs) {
      const after = run(alg.text);
      expect(f2lIsSolved(after), `${c.id} ${alg.text}`).toBe(true);
      expect(nameOf(before(alg.text)), alg.text).toBe(c.id);
      if (c.step === 'pll') expect(isYellow(after), alg.text).toBe(true);
    }
  });

  it('reads the same turns whether an algorithm is whole or in chunks', () => {
    for (const { algs } of CASES) for (const alg of algs) {
      expect(run(alg.chunks.map((chunk) => chunk.text).join(' '))).toBe(run(alg.text));
      expect(alg.turns).toBe(tidy(algTurns(alg.text, SOLVING_HOLD)).length);
      expect(alg.moves).toBe(readAlg(alg.text, SOLVING_HOLD).filter((step) => step.turns.length).length);
    }
  });
});

describe('recognising a case', () => {
  it('knows how often each one comes up', () => {
    expect([ARRANGED.length, TWISTED.length]).toEqual([288, 216]);
    const count = (states: string[]) => {
      const tally: Record<string, number> = {};
      for (const state of states) tally[nameOf(state)] = (tally[nameOf(state)] ?? 0) + 1;
      return tally;
    };
    expect(count(TWISTED)).toEqual({ done: 1, ...Object.fromEntries(OLL.map((c) => [c.id, c.chance])) });
    // Each PLL also comes with four positions of the top layer.
    expect(count(ARRANGED)).toEqual({ done: 4, ...Object.fromEntries(PLL.map((c) => [c.id, c.chance * 4])) });
  });

  it('solves every last layer from every side with the top turns it gives', () => {
    for (const hold of FRONTS) for (const state of [...ARRANGED, ...TWISTED]) {
      const reading = recognise(state, hold);
      if (!('case' in reading)) continue;
      expect(reading.ways.map((way) => way.alg)).toEqual(reading.case.algs);
      for (const { alg, before: first, after } of reading.ways) {
        const end = turnTop(run(alg.text, turnTop(state, first), hold), after);
        if (reading.step === 'pll' ? end !== SOLVED : !isYellow(end) || !f2lIsSolved(end)) throw new Error(`${reading.case.id} ${alg.text}`);
      }
      const front = recognise(state, { up: 'D', front: reading.front });
      expect('case' in front && front.ways[0].before).toBe(0);
    }
  });

  it('never gives more top turns than needed', () => {
    for (const state of ARRANGED) {
      const reading = recognise(state);
      if (!('case' in reading)) continue;
      const [{ alg, before: first, after }] = reading.ways;
      const needed = QUARTERS.flatMap((a) => QUARTERS.filter((b) => turnTop(run(alg.text, turnTop(state, a)), b) === SOLVED)
        .map((b) => Number(a > 0) + Number(b > 0)));
      expect(Number(first > 0) + Number(after > 0)).toBe(Math.min(...needed));
    }
  });

  it('says so when there’s no case to name', () => {
    expect(recognise(SOLVED)).toEqual({ step: 'done', turn: 0 });
    expect(recognise(turnTop(SOLVED, 1))).toEqual({ step: 'done', turn: 3 });
    expect(recognise(applyTurns(SOLVED, 'R'))).toEqual({ step: 'f2l' });
    const corner = toPieces(SOLVED);
    corner.co[5] = 1;
    expect(() => recognise(fromPieces(corner))).toThrow(/twisted/);
  });

  it('reads the cube as usually held when yellow isn’t on top', () => {
    const state = before("R U R' U' R' F R F'");
    expect(recognise(state, { up: 'U', front: 'F' })).toEqual(recognise(state, SOLVING_HOLD));
  });
});

describe('matching turns to algorithms', () => {
  it('knows every algorithm from every side, with top turns around it, however the cube reports it', () => {
    const awkward = (text: string) => text.replace(/([URFDLB])2/g, '$1 $1')
      .replace(/R L' R L'|R R L L/g, "L R L R").replace(/^/, 'D ').concat(' D2');
    for (const c of CASES) for (const alg of c.algs) for (const hold of FRONTS) {
      const turns = tidy(algTurns(alg.text, hold));
      const reported = awkward(turns.map(({ face, quarters }) => face + ['', '2', "'"][quarters - 1]).join(' '));
      expect(matchAlg(algTurns(reported, { up: 'U', front: 'F' }))?.case.id, alg.text).toBe(c.id);
    }
  });

  it('ignores a slip that was undone, and a last top turn that came early', () => {
    const match = (held: string) => matchAlg(algTurns(held, SOLVING_HOLD));
    expect(match("U R U R' U' R' F R2 U' R' U' R R' R U R' F' U2")?.case.id).toBe('T');
    expect(match("R2 U R' U R' U' R U' R2 D U' R' U R U D'")?.case.id).toBe('Ga');
    expect(match("R U R' U'")).toBeNull();
    expect(match('')).toBeNull();
  });

  it('gives all the turns for a way', () => {
    const state = turnTop(before("R U R' U' R' F R2 U' R' U' R U R' F'", turnTop(SOLVED, 1)), 2);
    const reading = recognise(state);
    if (!('case' in reading)) throw new Error('no case');
    expect(reading.case.id).toBe('T');
    expect(wayTurns(reading.ways[0], SOLVING_HOLD).reduce(applyTurn, state)).toBe(SOLVED);
  });
});
