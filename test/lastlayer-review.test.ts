import { describe, expect, it } from 'vitest';
import { type Hold, SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, type Turn, applyTurn, applyTurns } from '../src/cube/state';
import {
  CASES, type CaseId, OLL, PLL, TWO_LOOK_PLL, caseOf, drill, randomCase, recognise, reviewLastLayer, reviewLine, setupTurns, twoLook,
} from '../src/lastlayer';

const FRONTS: Hold[] = (['F', 'L', 'B', 'R'] as const).map((front) => ({ up: 'D', front }));
const QUARTERS = [0, 1, 2, 3] as const;
const top = (quarters: number): Turn[] => (quarters ? [{ face: 'D', quarters: quarters as 1 }] : []);
/** Random numbers that are the same every time. */
const seeded = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** As the cube sends them: only quarter turns. */
const quarters = (turns: readonly Turn[]): Turn[] => turns.flatMap((turn) => (turn.quarters === 2 ? [{ ...turn, quarters: 1 as const }, { ...turn, quarters: 1 as const }] : [turn]));
const everyKnown = new Set<CaseId>(CASES.map((c) => c.id));

describe('reviewing a last layer', () => {
  it('sees one look, from any side, for every case and every known algorithm', () => {
    for (const c of CASES) c.algs.forEach((alg, n) => {
      const hold = FRONTS[(n + c.chance) % 4];
      const { state } = drill(c.id, { alg, before: 1, after: c.step === 'pll' ? 2 : 0, hold });
      const turns = quarters([...top(1), ...algTurns(alg.text, hold), ...top(c.step === 'pll' ? 2 : 0)]);
      const review = reviewLastLayer({ start: state, turns })!;
      const step = review[c.step]!;
      expect(review.solved).toBe(true);
      expect(step.case).toBe(c.id);
      expect(step.looks.map((look) => look.name), alg.text).toEqual([c.id]);
      expect(step.used, alg.text).not.toBe('unknown');
      if (n === 0) expect(step.used).toBe('first');
      expect([step.looks[0].from, step.looks[0].to]).toEqual([0, turns.length]);
      expect(step.best.turns).toBeLessThanOrEqual(c.algs[0].turns + 2);
    });
  });

  it('sees two looks for a 2-look solve of any case', () => {
    const random = seeded();
    for (const c of CASES) for (let i = 0; i < 4; i++) {
      const { state } = drill(c.id, { random, pll: 'random' });
      const looks = twoLook(state, FRONTS[i]);
      const turns = quarters(looks.flatMap(({ alg, before }) => [...top(before), ...algTurns(alg.text, FRONTS[i])]));
      const step = reviewLastLayer({ start: state, turns })![c.step]!;
      // The line move and then 24 is the algorithm for 56, so without times it counts as one look.
      const oneAlgorithm = looks.length === 1 || c.id === 'OLL 56';
      expect(step.looks.map((look) => look.name), c.id).toEqual(oneAlgorithm ? [c.id] : looks.map((look) => look.name));
    }
  });

  it('gives the turns for two looks and for one', () => {
    const review = reviewLastLayer({
      start: 'UUUUUUUUURRRRRRFBBFFFFFFFDDDRRDDDDFRLLLLLLLLLBBBBBBDDB',
      turns: "F L D L' D' F' D2 R F L' F' R' F L F' D2 L D L' D' L' F L2 D' L' D' L D L' F' L2 R2 U L R' F2 L' R U L2 R2 D",
    })!;
    expect(review.oll).toMatchObject({ case: 'OLL 33', turns: 15, best: { turns: 8 }, used: null });
    expect(review.pll).toMatchObject({ case: 'Jb', turns: 27, best: { turns: 14 }, used: null });
    expect(review.oll!.looks.map((look) => look.name)).toEqual(['line', 'OLL 24']);
    expect(review.pll!.looks.map((look) => [look.name, look.turns])).toEqual([['T', 15], ['Ua', 12]]);
    expect(reviewLine(review, { known: everyKnown })).toBe('Jb: bar on the left, block in front away from it. 14 turns, not 27.');
    expect(reviewLine(review, { next: 'Jb' })).toBe('That was Jb, your next one: bar on the left, block in front away from it.');
    expect(reviewLine(review)).toBeNull();
  });

  it('counts slices once, whichever way the cube reports them, and forgives a slip', () => {
    const slices = reviewLastLayer({
      start: 'UUUUUUUUURRRRRRRFRFFFFFFFLFDDDDDDDDDLLLLLLLRLBBBBBBBBB', turns: "R L R L U L R' F F L' R U R L R L",
    })!;
    expect(slices.pll).toMatchObject({ case: 'Ua', turns: 11, used: 'first' });
    const slip = reviewLastLayer({
      start: 'UUUUUUUUURRRRRRRLRFFFFFFLFFDDDDDDDDDLLLLLLFRBBBBBBBBBL', turns: "L D L' D' L' F L2 D' L' D' L L' L D L' F'",
    })!;
    expect(slip.pll).toMatchObject({ case: 'T', used: 'first' });
    const early = reviewLastLayer({
      start: 'UUUUUUUUURRRRRRBLBFFFFFFFFRDDDDDDDDDLLLLLLRBLBBBBBBLRF', turns: "L2 D L' D L' D' L D' L2 U D' L' D L D U'",
    })!;
    expect(early.pll).toMatchObject({ case: 'Ga', used: 'first' });
    expect([slices, slip, early].map((review) => reviewLine(review))).toEqual([null, null, null]);
  });

  it('tells a pause in the middle from one flowing algorithm', () => {
    const { state } = drill('OLL 56', { before: 0 });
    const turns = algTurns(caseOf('OLL 56').algs[0].text, SOLVING_HOLD);
    const steady = turns.map((_, i) => 1000 + i * 200);
    const paused = steady.map((time, i) => (i < 6 ? time : time + 900));
    const flowing = reviewLastLayer({ start: state, turns, times: steady, since: 0 })!;
    expect(flowing.oll!.looks).toMatchObject([{ name: 'OLL 56', looking: 1000, turning: 13 * 200 }]);
    const stopped = reviewLastLayer({ start: state, turns, times: paused, since: 0 })!;
    expect(stopped.oll!.looks).toMatchObject([{ name: 'line', looking: 1000, turning: 1000 }, { name: 'OLL 24', looking: 1100, turning: 1400 }]);
    expect(reviewLine(stopped, { known: everyKnown })).toMatch(/One look, not two\.$/);
  });

  it('counts turning the top while looking as looking', () => {
    const { state } = drill('T', { before: 2, after: 0 });
    const turns = quarters([...top(2), ...algTurns(caseOf('T').algs[0].text, SOLVING_HOLD)]);
    const times = turns.map((_, i) => (i < 2 ? 500 + i * 300 : 3100 + i * 100));
    const review = reviewLastLayer({ start: state, turns, times, since: 0 })!;
    expect(review.pll!.looks[0].looking).toBe(3300);
    expect(reviewLine(review)).toBe('T took 3.3 s to spot: headlights on the left, blocks touching them in front and at the back.');
    expect(reviewLine(review, { slow: 5000 })).toBeNull();
    expect(reviewLastLayer({ start: state, turns, times })!.pll!.looks[0].looking).toBeNull();
  });

  it('says when an algorithm isn’t the usual one', () => {
    const { state } = drill('T', { before: 0, after: 0 });
    const reviewOf = (alg: string) => reviewLastLayer({ start: state, turns: algTurns(alg, SOLVING_HOLD) })!;
    const [usual, other] = caseOf('T').algs;
    expect(reviewOf(usual.text).pll).toMatchObject({ used: 'first' });
    expect(reviewOf(other.text).pll).toMatchObject({ used: 'another', looks: [{ alg: other }] });
    // T with six sexy moves inside, which do nothing together.
    const long = reviewOf(usual.text.replace("R U R' U'", `R ${"R U R' U' ".repeat(6)} U R' U'`));
    expect(long).toMatchObject({ solved: true, pll: { used: 'unknown', looks: [{ name: null, alg: null }], best: { turns: 14 } } });
    expect(reviewLine(long)).toBe(`T the long way: 14 turns, not ${long.pll!.turns}.`);
  });

  it('copes with a start, a middle or an end that isn’t what it expects', () => {
    expect(reviewLastLayer({ start: applyTurns(SOLVED, 'R'), turns: "R'" })).toBeNull();
    expect(reviewLastLayer({ start: SOLVED, turns: '' })).toEqual({ oll: null, pll: null, solved: true });
    expect(reviewLastLayer({ start: applyTurns(SOLVED, 'D'), turns: "D'" })).toEqual({ oll: null, pll: null, solved: true });
    const { state } = drill('OLL 33', { before: 0 });
    const stopped = reviewLastLayer({ start: state, turns: 'L D' })!;
    expect(stopped).toMatchObject({ oll: { case: 'OLL 33', looks: [{ name: null }] }, pll: null, solved: false });
  });
});

describe('practising', () => {
  it('sets up any case, with any top turns, from any side', () => {
    for (const c of CASES) for (const hold of FRONTS) for (const before of QUARTERS) {
      const after = c.step === 'pll' ? QUARTERS[(before + 1) % 4] : 0;
      const made = drill(c.id, { before, after, hold });
      expect(applyTurns(SOLVED, made.setup)).toBe(made.state);
      const solved = [...top(before), ...algTurns(made.alg.text, hold), ...top(after)].reduce(applyTurn, made.state);
      expect(solved, c.id).toBe(SOLVED);
      const reading = recognise(made.state, hold);
      expect('case' in reading && reading.case.id).toBe(c.id);
      expect(made.setup.split(' ').length).toBeLessThanOrEqual(18);
    }
  });

  it('can follow an OLL with a PLL', () => {
    const random = seeded();
    const { state, alg, before, setup } = drill('OLL 48', { pll: 'V', random });
    const next = [...top(before), ...algTurns(alg.text, SOLVING_HOLD)].reduce(applyTurn, state);
    const reading = recognise(next);
    expect('case' in reading && reading.case.id).toBe('V');
    expect(applyTurns(SOLVED, setup)).toBe(state);
  });

  it('comes from every angle, and picks cases as often as they come up', () => {
    const random = seeded();
    const angles = new Set(Array.from({ length: 60 }, () => drill('Ga', { random })).map((made) => `${made.before}${made.after}`));
    expect(angles.size).toBeGreaterThan(12);
    const tally = new Map<CaseId | 'skip', number>();
    for (let i = 0; i < 7200; i++) {
      const id = randomCase('pll', random)?.id ?? 'skip';
      tally.set(id, (tally.get(id) ?? 0) + 1);
    }
    for (const c of PLL) expect(Math.abs(tally.get(c.id)! - c.chance * 100), c.id).toBeLessThan(80);
    expect(tally.get('skip')).toBeLessThan(180);
    expect(OLL.some((c) => c.id === randomCase('oll', random)?.id)).toBe(true);
  });

  it('gets there from wherever the cube is', async () => {
    const made = drill('Jb', { before: 1, after: 3 });
    const never = () => Promise.reject(new Error('not needed'));
    expect(await setupTurns(made.state, made, never)).toBe('');
    expect(await setupTurns(SOLVED, made, never)).toBe(made.setup);
    const mixed = applyTurns(SOLVED, "R U2 F' L D");
    const asked: string[][] = [];
    const path = async (...ends: [string, string]) => { asked.push(ends); return `D' L' F U2 R' ${made.setup}`; };
    expect(applyTurns(mixed, await setupTurns(mixed, made, path))).toBe(made.state);
    expect(asked).toEqual([[mixed, made.state]]);
  });

  it('has something to practise for each 2-look PLL', () => {
    for (const id of TWO_LOOK_PLL) expect(drill(id, { random: seeded() }).setup).not.toBe('');
  });
});
