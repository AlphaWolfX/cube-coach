import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Preferred, itemOf } from '../src/app/coaches';
import { type Lesson, lessonsOf } from '../src/app/lessons';
import { reportOf } from '../src/app/training';
import { choicesFor, endOf } from '../src/app/walks';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurns, formatTurns, invertTurns, isSolved } from '../src/cube/state';
import { CASES, type CaseId, caseOf, describe as about, easeOf, easiestWay, f2lSolved, handTurns, nameOfWay, nameWay, oriented, readChunks, readyState, suggestion, turnsOf } from '../src/lastlayer';
import { FRONTS } from '../src/lastlayer/top';
import { signature } from '../src/lastlayer/turns';
import { reviewSolve, summarise } from '../src/review';
import { type Manner, type Part, perform, randomScramble, seeded, solution, solvedBy } from '../src/review/synthetic';
import type { Recording, Solve } from '../src/solve/solve';
import { type ItemId, fromSolves, usualWay } from '../src/training';
import { setUp } from './practice-bench';

const SUNE = "R U R' U R U2 R'";
const T = caseOf('T').algs[0].text;
/** A Ja for the left hand. The one with R U and L is three turns shorter. */
const LEFT_JA = "L' U' L F L' U' L U L F' L2 U L";
const JA = "R' U L' U2 R U' R' U2 R L";

const QUICK: Manner = { stuck: 0, thinking: { oll: [800, 1_200], pll: [900, 1_500] } };

/** A whole solve whose last layer is done with exactly these algorithms. */
function solveWith(seed: number, oll: readonly string[], pll: readonly string[], manner: Manner = QUICK) {
  const random = seeded(seed);
  const parts: Part[] = [
    ...solution(applyTurns(SOLVED, randomScramble(random)), random).filter(({ kind }) => kind === 'cross' || kind === 'pair'),
    ...oll.map((alg): Part => ({ kind: 'oll', alg })), ...pll.map((alg): Part => ({ kind: 'pll', alg })),
  ];
  return perform(solvedBy(parts.map(({ alg }) => alg).join(' ')), parts, random, manner);
}
/** The cross and pairs of `front`, and then only this algorithm. */
function lastLayerOnly(front: Recording, alg: string) {
  const last = perform(solvedBy(alg), [{ kind: 'pll', alg }], seeded(3), { ...QUICK, gyro: null }).recording;
  const times = [...front.times, ...last.times.map((time) => front.times.at(-1)! + 1_000 + time)];
  const recording: Recording = { ...front, start: applyTurns(last.start, invertTurns(front.turns)), turns: `${front.turns} ${last.turns}`, times, tilt: [] };
  const solve: Solve = { id: recording.id, at: '2026-01-01T12:00:00.000Z', time: times.at(-1)!, penalty: '', scramble: '', turns: times.length, thinking: 0, complete: true, updatedAt: 0, deletedAt: null };
  return { solve, recording };
}
const casesIn = ({ solve, recording }: ReturnType<typeof solveWith>) => summarise(solve, recording)!.cases.filter(({ step }) => step > 4);
const lessonIn = ({ solve, recording }: ReturnType<typeof solveWith>, preferred: Preferred = {}, knows: ItemId[] = []) => {
  const lessons = lessonsOf(reviewSolve(solve, recording)!, knows, preferred);
  return { oll: lessons[5] as Lesson, pll: lessons[6] as Lesson };
};

describe('how an algorithm lies in the hands', () => {
  it('has only algorithms that solve their case', () => {
    for (const c of CASES) {
      for (const { text } of c.algs) {
        const ends = FRONTS.map((_, top) => applyTurns(readyState(c), `${['', 'D', 'D2', "D'"][top]} ${formatTurns(algTurns(text, SOLVING_HOLD))}`));
        const isDone = (state: string) => (c.step === 'oll' ? f2lSolved(state) && oriented(state) : ['', 'D', 'D2', "D'"].some((top) => isSolved(applyTurns(state, top))));
        expect(ends.some(isDone), `${c.id}: ${text}`).toBe(true);
      }
    }
  });

  it('counts what’s hard about it', () => {
    const ease = (text: string) => easeOf(readChunks(text));
    expect(ease(SUNE)).toMatchObject({ moves: 7, regrips: 0, rotations: 0, back: 0, half: 1, handy: 1 });
    expect(ease("R U R' y R U R'")).toMatchObject({ rotations: 1 });
    expect(ease("y R U R'").rotations).toBe(0);
    expect(ease("R U R' U R U' B U' B' R'").back).toBe(2);
    // The hand can't go on up for ever.
    expect(ease('R U R U R U R').regrips).toBe(1);
    expect(ease("L' U2 L U L' U L").effort).toBeGreaterThan(ease("R U2 R' U' R U' R'").effort);
    expect(ease('R2 U2 R2 U2 R2').effort).toBeGreaterThan(ease("R U R' U' R").effort);
  });

  it('writes what a cube reports as it’s best held, the same from every side', () => {
    for (const text of ["r U R' U R U2 r'", "M' U M2 U M2 U M' U2 M2", "F R U R' U' F'", "R U R' F R' F' R2 U' R' U R U R'"]) {
      const named = FRONTS.map((hold) => easiestWay(algTurns(text, hold)).text);
      expect(new Set(named)).toEqual(new Set([text]));
    }
    for (const c of CASES) {
      const [alg] = c.algs;
      // Another name perhaps, but the same turns.
      const again = signature(turnsOf(easiestWay(turnsOf(alg))));
      expect(FRONTS.map((hold) => signature(turnsOf(alg, hold)))).toContain(again);
      expect(nameWay(turnsOf(alg, FRONTS[2]))).toBe(alg.text);
    }
    expect(nameOfWay(LEFT_JA)).toBe(LEFT_JA);
  });

  it('counts a slice as one turn', () => {
    expect(handTurns(algTurns("U M2 U M U2 M' U M2", SOLVING_HOLD))).toBe(8);
    expect(handTurns(algTurns("R' U L' U2 R U' R' U2 R L", SOLVING_HOLD))).toBe(10);
  });
});

describe('a better algorithm', () => {
  it('is a clear win, for a reason that fits in a few words', () => {
    expect(suggestion(caseOf('Ja'), LEFT_JA)).toEqual({ alg: JA, why: '3 turns shorter, mostly R and U' });
    expect(suggestion(caseOf('Ja'), LEFT_JA, 9_000)!.alg).toBe(JA);
    expect(suggestion(caseOf('V'), "R U' R U R' D R D' R U' D R2 U R2 D' R2")!.why).toMatch(/^No regrips/);
    expect(suggestion(caseOf('OLL 52'), "R U R' U R U' B U' B' R'")!.why).toMatch(/^Nothing at the back/);
    let found = 0;
    for (const c of CASES) {
      for (const { text } of c.algs) {
        const tip = suggestion(c, text, 5_000);
        if (!tip) continue;
        found++;
        const [theirs, better] = [text, tip.alg].map((one) => easeOf(readChunks(one)));
        expect(better.effort).toBeLessThan(theirs.effort * 0.85);
        // Never a turn or two less comfort for a turn less.
        expect(better.moves).toBeLessThanOrEqual(theirs.moves + 1);
        expect(tip.why).toMatch(/^[A-Z0-9][^.]{6,55}$/);
        // Whoever changes isn't told to change back, or on.
        expect(suggestion(c, tip.alg, 5_000)).toBeNull();
      }
      expect(suggestion(c, c.algs[0].text, 20_000)).toBeNull();
      expect(about(c.algs[0])).toMatch(/^\d+ turns(, [a-zA-Z ]+)?$/);
    }
    expect(found).toBeGreaterThan(10);
  });
});

describe('the algorithm that was used', () => {
  it('is told from a solve, whichever side it was done from', () => {
    for (const top of ['', 'U ', 'U2 ', "y U' "]) {
      expect(casesIn(solveWith(1, [SUNE], [top + LEFT_JA]))).toEqual([
        expect.objectContaining({ id: 'OLL 27', ok: true, alg: SUNE }), expect.objectContaining({ id: 'Ja', ok: true, alg: LEFT_JA }),
      ]);
    }
    // One that's nowhere on the list.
    const own = "F R U' R' U R U R2 F' R U R U' R'";
    expect(casesIn(solveWith(2, [SUNE], [own]))[1]).toMatchObject({ id: 'T', ok: true, alg: nameOfWay(own) });
  });

  // The whole way from a cube's turns to what a page says about a case.
  it('is told for every algorithm there is, from all four sides', () => {
    const missed: string[] = [];
    const front = solveWith(1, [], []).recording;
    for (const c of CASES) for (const { text } of c.algs) for (const [side, turn] of ['', 'y ', "U y' ", 'y2 '].entries()) {
      const { solve, recording } = lastLayerOnly(front, turn + text);
      const [go, ...more] = fromSolves([reportOf({ solve, steps: summarise(solve, recording)! })]).filter(({ item }) => !item.startsWith('f2l'));
      const [shown] = fromSolves([reportOf({ solve: { ...solve, helped: ['oll', 'pll'] }, steps: summarise(solve, recording)! })]).filter(({ item }) => !item.startsWith('f2l'));
      expect([go.helped, shown.helped]).toEqual([false, true]);
      // Some are listed twice, written for another side in front. Those count as the first.
      const isIt = go?.item === itemOf(c.step, c.id) && go.ok && FRONTS.some((hold) => signature(algTurns(go.alg!, hold)) === signature(algTurns(text, SOLVING_HOLD)));
      if (!isIt || more.length) missed.push(`${c.id}, side ${side}: ${text} was taken for ${go?.item} ${go?.alg}`);
    }
    expect(missed).toEqual([]);
  }, 60_000);

  it('is none for a case that took two looks', () => {
    const cases = casesIn(solveWith(3, [SUNE], [T, "U M2 U M U2 M' U M2"]));
    expect(cases.slice(1, 3)).toMatchObject([{ id: 'T', ok: true, alg: T }, { id: 'Ua', ok: true }]);
    expect(cases[3].ok).toBe(false);
    expect(cases[3].alg).toBeUndefined();
  });

  it('is the one of late, with how long that one takes them', () => {
    const solves = [T, T, LEFT_JA, LEFT_JA, JA, JA].map((pll, i) => solveWith(i + 1, [SUNE], [pll]));
    const goes = fromSolves(solves.map(({ solve, recording }, i) => reportOf({ solve: { ...solve, at: `2026-01-0${i + 1}T12:00:00.000Z` }, steps: summarise(solve, recording)! })));
    const at = (item: ItemId) => usualWay(goes.filter((go) => go.item === item), nameOfWay);
    expect(at('pll:T')).toMatchObject({ alg: T, times: 2, met: 2, inOne: 2, last: '2026-01-02T12:00:00.000Z' });
    expect(at('pll:Ja')).toMatchObject({ alg: JA, times: 2, met: 4, inOne: 4 });
    expect(at('pll:Ja').turnMs).toBeGreaterThan(1_000);
    expect(at('pll:Ja').seeMs).toBeGreaterThan(500);
    expect(at('oll:27').met).toBe(6);
    expect(at('pll:Jb')).toMatchObject({ alg: null, met: 0, last: null, seeMs: null });
  });
});

describe('what the review says about it', () => {
  it('suggests the easier one, plays it from the cube as it was, and says what to choose', () => {
    const { pll } = lessonIn(solveWith(1, [SUNE], [LEFT_JA]));
    expect(pll).toMatchObject({
      yours: { name: 'Ja', count: 13 },
      // With the top lined up before and after.
      best: { count: 12 },
      line: 'There’s a shorter algorithm for this.',
      better: { headline: ['10 turns.', 'Yours has 13.'], practice: { items: ['pll:Ja'] }, choice: { item: 'pll:Ja', alg: JA, theirs: LEFT_JA, why: '3 turns shorter, mostly R and U' } },
    });
    expect(isSolved(endOf(pll.better!.walks[0]).state)).toBe(true);
  });

  it('leaves it alone once they’ve chosen, whichever it was', () => {
    const solve = solveWith(1, [SUNE], [LEFT_JA]);
    expect(lessonIn(solve, { 'pll:Ja': LEFT_JA }).pll).toMatchObject({ yours: { count: 13 }, fine: true, best: null, better: null });
    const taken = lessonIn(solve, { 'pll:Ja': JA }).pll;
    expect(taken.better!.choice).toBeUndefined();
    // They can still see the one they're changing to.
    expect(readAlgText(taken)).toContain("L' U2 R");
    expect(lessonIn(solveWith(1, [SUNE], [JA]), { 'pll:Ja': JA }).pll).toMatchObject({ yours: { count: 10 }, fine: true, best: null, better: null });
  });

  it('has nothing to say about a good one', () => {
    for (const pll of [T, "M2 U M U2 M' U M2"]) expect(lessonIn(solveWith(4, [SUNE], [pll])).pll).toMatchObject({ fine: true, best: null, better: null });
  });

  it('knows the second look of an OLL too', () => {
    const three = "F R U R' U' R U R' U' R U R' U' F'";
    const { oll } = lessonIn(solveWith(5, ["F R U R' U' F' U", three], [T]));
    expect(oll.yours!.name).toBe('Line, then H corners');
    expect(oll.line).toBe('There’s a shorter algorithm for this.');
    const { better } = oll;
    expect(better!.practice.items).toEqual(['oll:21']);
    const { state } = endOf(better!.walks[0]);
    expect(f2lSolved(state) && oriented(state)).toBe(true);
  });
});
const readAlgText = ({ better }: Lesson) => better!.walks[0].ideas.flatMap(({ turns }) => turns.map(({ text }) => text)).join(' ');

describe('what the app makes of it', () => {
  vi.setConfig({ testTimeout: 30_000 });
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] }); });
  afterEach(() => { vi.useRealTimers(); });

  async function withSolves(...plls: string[]) {
    const all = await setUp();
    const { store, library, progress } = all;
    for (const [i, pll] of plls.entries()) {
      const { solve, recording } = solveWith(i + 1, [SUNE], [pll]);
      const id = `known-${i}`;
      await store.add({ ...solve, id, at: new Date(Date.now() - (plls.length - i) * 3_600_000).toISOString() }, { ...recording, id });
    }
    await library.reload();
    await vi.waitFor(() => { if (progress.reviewed.value.length < plls.length) throw new Error('Not yet'); });
    await vi.advanceTimersByTimeAsync(1_500);
    return all;
  }

  it('knows whatever was done in a solve, and teaches it their way', async () => {
    const { training } = await withSolves(LEFT_JA, T, LEFT_JA);
    expect(training.knows.value).toEqual(expect.arrayContaining(['pll:Ja', 'pll:T']));
    expect(training.knows.value).not.toContain('pll:Jb');
    // Once may have been luck, so a session still has a look at it.
    expect(training.skills.value.get('pll:T')).toMatchObject({ hunch: true, times: 1 });
    // What they said they know stays, solves or not.
    expect(training.knows.value).toEqual(expect.arrayContaining(training.says.value as ItemId[]));
    expect(training.taught.value['pll:Ja']).toBe(LEFT_JA);
    // Then it's not something new to learn.
    const parts = training.plan.value.flatMap(({ part, items }) => items.map((item) => `${part} ${item}`));
    for (const item of ['pll:Ja', 'pll:T']) expect(parts).not.toContain(`new ${item}`);
    await training.know('pll:T', true);
    expect(training.knows.value).toContain('pll:T');
    expect(training.skills.value.get('pll:T')).toMatchObject({ state: 'known' });
  });

  it('counts every solve with a case, and how long it took, as soon as it’s done', async () => {
    const { training, store, library, progress } = await withSolves(LEFT_JA);
    const record = (item: ItemId) => training.records.value.get(item)!;
    expect(record('pll:T')).toMatchObject({ standing: 'never', times: 0, averageMs: null });
    const took: number[] = [];
    const add = async (pll: string) => {
      const { solve, recording } = solveWith(20 + took.length, [SUNE], [pll]);
      const id = `new-${took.length}`;
      await store.add({ ...solve, id, at: new Date(Date.now()).toISOString() }, { ...recording, id });
      await library.reload();
      await vi.waitFor(() => { if (progress.reviewed.value.length < took.length + 2) throw new Error('Not yet'); });
      await vi.advanceTimersByTimeAsync(1_500);
      const { pll: step } = summarise(solve, recording)!;
      took.push(step.thinking + step.turning);
    };
    await add(T);
    expect(record('pll:T')).toMatchObject({ standing: 'known', times: 1, wrong: 0, averageMs: took[0] });
    expect(training.knows.value).toContain('pll:T');
    for (let i = 0; i < 10; i++) await add(T);
    const middle = took.toSorted((a, b) => a - b).slice(1, -1);
    expect(record('pll:T')).toMatchObject({ standing: 'good', times: 11 });
    expect(record('pll:T').averageMs).toBeCloseTo(middle.reduce((a, b) => a + b) / 9);
    expect(record('pll:T').seeMs! + record('pll:T').turnMs!).toBeCloseTo(record('pll:T').averageMs!);
    expect(record('oll:27').times).toBe(12);
    // From when the store is opened again, too.
    await training.reload();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(record('pll:T').times).toBe(11);
  });

  it('counts an OLL in two looks for the two it’s made of', async () => {
    const all = await setUp();
    const made = solveWith(5, ["F R U R' U' F' U", SUNE], [T, "U M2 U M U2 M' U M2"]);
    const [line, sune, whole] = casesIn(made);
    expect([line.id, sune.id]).toEqual(['OLL 45', 'OLL 27']);
    await all.store.add({ ...made.solve, at: new Date(Date.now()).toISOString() }, made.recording);
    await all.library.reload();
    await vi.waitFor(() => { if (!all.progress.reviewed.value.length) throw new Error('Not yet'); });
    await vi.advanceTimersByTimeAsync(1_500);
    const record = (item: ItemId) => all.training.records.value.get(item)!;
    expect([record('oll:45').times, record('oll:27').times]).toEqual([1, 1]);
    expect(record(itemOf('oll', whole.id as CaseId))).toMatchObject({ standing: 'never', times: 0, wrong: 0 });
    expect([record('pll:T').times, record('pll:Ua').times]).toEqual([1, 1]);
  });

  it('suggests an easier one until they’ve chosen, and never again', async () => {
    const { training, store } = await withSolves(LEFT_JA, LEFT_JA);
    const choices = () => choicesFor('pll:Ja', training.preferred.value['pll:Ja'], training.goesAt('pll:Ja'), training.taught.value['pll:Ja']);
    expect(choices()).toMatchObject({ chosen: LEFT_JA, theirs: LEFT_JA, better: JA, usual: { met: 2, inOne: 2 } });
    expect(choices().all[0]).toMatchObject({ key: JA });
    expect(choices().all[0].about).toMatch(/^3 turns shorter/);
    expect(new Set(choices().all.map(({ key }) => key)).size).toBe(caseOf('Ja').algs.length);

    await training.prefer('pll:Ja', LEFT_JA);
    expect(choices()).toMatchObject({ chosen: LEFT_JA, better: null });
    await training.reload();
    expect(choices()).toMatchObject({ chosen: LEFT_JA, theirs: LEFT_JA, better: null });
    expect((await store.notes('algorithms')).length).toBe(1);

    await training.prefer('pll:Ja', JA);
    expect(choices()).toMatchObject({ chosen: JA, theirs: LEFT_JA, better: null });
    expect(training.taught.value['pll:Ja']).toBe(JA);
  });
});
