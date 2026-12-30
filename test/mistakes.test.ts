import { describe, expect, it, vi } from 'vitest';
import { LiveSteps, REVIEW_VERSION, type Review, reviewSolve, summarise } from '../src/review';
import { lessonsOf } from '../src/app/lessons';
import { factsOf } from '../src/review/facts';
import { SOLVED, applyTurns, parseTurns } from '../src/cube/state';
import { SOLVING_HOLD } from '../src/cube/hold';
import { SLOTS, waysToSolve } from '../src/f2l';
import { CASES } from '../src/lastlayer';
import { type Habits, type Manner, PLL, doing, perform, performSlip, randomScramble, seeded, solution } from '../src/review/synthetic';
import type { Recording, Solve } from '../src/solve/solve';

vi.setConfig({ testTimeout: 40_000 });

type Made = { solve: Solve; recording: Recording };
const kinds = ({ steps }: Pick<Review, 'steps'>) => steps.map(({ kind }) => kind).join(' ');
const SEVEN = 'cross pair pair pair pair oll pll';
const mistakes = ({ steps }: Review) => steps.filter(({ mistake }) => mistake);
const review = ({ solve, recording }: Made) => reviewSolve(solve, recording)!;
/** `(2)` is a stop of two seconds. */
function told(text: string, start?: string): Made {
  const stops: Record<number, number> = {};
  const turns: string[] = [];
  for (const part of text.split(/\s+/)) {
    if (part.startsWith('(')) stops[doing(turns.join(' '), 1, {}, SOLVED).recording.times.length] = 1_000 * Number(part.slice(1, -1));
    else turns.push(part);
  }
  return doing(turns.join(' '), 300, stops, start);
}

/** A whole solve by somebody with these habits. */
function whole(seed: number, habits: Habits = {}, manner: Manner = {}) {
  const random = seeded(seed);
  const start = applyTurns(SOLVED, randomScramble(random));
  const parts = solution(start, random, habits);
  const done = perform(start, parts, random, { gyro: null, ...manner });
  return { ...done, parts };
}

function follow({ recording }: Made, each: (live: LiveSteps, turns: number) => void = () => {}): LiveSteps {
  const live = new LiveSteps(recording.start);
  parseTurns(recording.turns).forEach((turn, i) => { live.turn(turn, recording.times[i]); each(live, i + 1); });
  return live;
}

/** Whatever happened, no moment and no turn is lost or counted twice, and all three ways to look at a solve say the same. */
function addsUp(made: Made): Review {
  const now = review(made);
  let at = 0;
  for (const step of now.steps) {
    expect(step.from).toBe(at);
    at = step.to;
    expect(step.thinking + step.turning + step.pauses.reduce((sum, { length }) => sum + length, 0)).toBeCloseTo(step.end - step.start, 3);
  }
  expect(at).toBe(now.turns.length);
  expect(now.steps.reduce((sum, { start, end }) => sum + end - start, 0)).toBeCloseTo(now.time, 3);
  expect(now.steps.reduce((sum, { turns }) => sum + turns, 0)).toBe(now.turnCount);
  const live = follow(made);
  expect(live.steps.map(({ kind, from, to, done }) => ({ kind, from, to, done }))).toEqual(now.steps.map(({ kind, from, to, done }) => ({ kind, from, to, done })));
  if (now.finished) {
    const { cross, f2l, oll, pll, mistakes: lost } = summarise(made.solve, made.recording)!;
    const timeOf = ({ thinking, turning }: typeof cross) => thinking + turning;
    expect([cross, f2l, oll, pll, ...lost].reduce((sum, one) => sum + timeOf(one), 0)).toBeCloseTo(now.time, 0);
    expect(lost.map(timeOf)).toEqual(mistakes(now).map(({ start, end }) => end - start));
    expect(timeOf(pll)).toBe(now.steps.at(-1)!.end - now.steps.at(-1)!.start);
  }
  return now;
}

const SUNE = "R U R' U R U2 R'";

describe('a mistake', () => {
  it('in PLL that breaks pairs is kept out of PLL, and says which turn it was', () => {
    let [found, named] = [0, 0];
    for (let seed = 1; seed <= 40; seed++) {
      const solve = whole(seed, { slip: { during: 'pll', more: 3 } });
      const slip = solve.parts.findIndex((part) => part.slip !== undefined);
      const again = solve.parts.findIndex(({ kind }, i) => i > slip && kind === 'pll');
      const now = addsUp(solve);
      const [mistake, ...more] = mistakes(now);
      if (!mistake || again < 0) continue;
      found++;
      // From where PLL began until it began again. What's left is one PLL.
      expect(more).toEqual([]);
      expect(kinds(now)).toBe('cross pair pair pair pair oll mistake pll');
      expect([mistake.from, mistake.to]).toEqual([solve.truth.ends[slip - 1], solve.truth.ends[again - 1]]);
      const { alg, redone, slip: turn, during } = mistake.mistake!;
      expect(during).toBe('pll');
      expect(redone.oll).toBe(true);
      const pairs = solve.parts.slice(slip, again).filter(({ kind }) => kind === 'pair').length;
      expect(Math.abs(redone.pairs.length - pairs)).toBeLessThanOrEqual(1);
      expect(turn).toBeGreaterThanOrEqual(mistake.from);
      // The same turns can be written another way, held from another side.
      if (!alg?.turned || !CASES.some(({ id, algs }) => id === alg.id && algs.some(({ text }) => text === PLL[id]))) continue;
      named++;
      const step = solve.parts.slice(0, slip).flatMap((part) => part.alg.split(' ').filter((text) => !/^[xyz]/.test(text))).length
        + solve.parts[slip].alg.split(' ').slice(0, solve.parts[slip].slip).filter((text) => !/^[xyz]/.test(text)).length;
      const was = solve.truth.steps.filter(({ turns }) => turns.length)[step];
      expect(alg.turned, `${seed} ${JSON.stringify(solve.parts.slice(slip, again))} ${JSON.stringify(mistake.mistake)} ${solve.truth.ends[slip - 1]} ${now.states[mistake.from]}`).toBe(was.text);
      expect(alg.should).not.toBe(alg.turned);
    }
    expect(found).toBeGreaterThan(22);
    expect(named).toBeGreaterThan(8);
  });

  it('is always in the solve that shows what one looks like', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const random = seeded(seed);
      const now = addsUp(performSlip(applyTurns(SOLVED, randomScramble(random)), random));
      expect(kinds(now)).toBe(`${SEVEN.slice(0, SEVEN.lastIndexOf(' '))} mistake pll`);
      expect(now.takeaway).toMatchObject({ topic: 'mistake', step: 6 });
    }
  });

  it('in OLL is kept out of OLL', () => {
    let found = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const solve = whole(seed, { slip: { during: 'oll', more: 3 } });
      const now = addsUp(solve);
      if (!mistakes(now).length) continue;
      found++;
      const [{ mistake, from }] = mistakes(now);
      expect(mistake).toMatchObject({ during: 'oll', redone: { oll: false } });
      expect(from).toBe(now.states.findIndex((state) => factsOf(state).twoLayers));
    }
    expect(found).toBeGreaterThan(5);
  });

  it('in F2L is a pair that came out, or the cross, and had to be done again', () => {
    // The third pair is put in through a slot that was full.
    const out = addsUp(told(`U R U' R' (1) R U R' L' U2 L (1.5) R U R' (1) ${SUNE} (1) ${PLL.T}`));
    expect(kinds(out)).toBe('cross pair pair pair pair mistake oll pll');
    expect(mistakes(out)[0]).toMatchObject({ from: 11, to: 14, mistake: { during: 'pair', slip: 4, redone: { cross: false, pairs: ['green-orange'], oll: false } } });
    let [found, twice] = [0, 0];
    for (let seed = 1; seed <= 60; seed++) {
      const now = addsUp(whole(seed, { slip: { during: 'pair', more: 5 } }));
      // More than one in a solve, with a pair done in between.
      if (mistakes(now).length > 1) twice++;
      for (const { mistake, from, to } of mistakes(now)) {
        found++;
        expect(mistake!.redone.cross || mistake!.redone.pairs.length).toBeTruthy();
        // All that's called redone had been done before, wasn't whole at some point, and is again.
        for (const slot of mistake!.redone.pairs) {
          const s = now.steps.findIndex((step) => step.slot === slot);
          expect(now.steps[s].to).toBeLessThanOrEqual(from);
          expect(now.states.slice(from, to).some((state) => factsOf(state).cross && !factsOf(state).pairs[['red-green', 'green-orange', 'orange-blue', 'blue-red'].indexOf(slot)])).toBe(true);
        }
      }
    }
    expect(found).toBeGreaterThan(8);
    expect(twice).toBeGreaterThan(0);
  });

  it('in F2L can cost the cross as well', () => {
    let found = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const random = seeded(seed);
      const start = applyTurns(SOLVED, randomScramble(random));
      const before = solution(start, random).slice(0, 3);
      if (before.some(({ alg }) => /[xyz]/.test(alg))) continue;
      // Quite lost, with two pairs done.
      const lost = [...before, { kind: 'pair' as const, alg: "R F U' L B' R" }];
      const parts = [...lost, ...solution(applyTurns(start, perform(start, lost, random).recording.turns), random)];
      const made = perform(start, parts, random, { gyro: null, stuck: 0 });
      const now = addsUp(made);
      const [mistake] = mistakes(now);
      found++;
      expect(mistake.from).toBe(made.truth.ends[2]);
      expect(mistake.mistake).toMatchObject({ during: 'pair', redone: { cross: true } });
      expect(lessonsOf(now, [], {})[now.steps.indexOf(mistake)].text).toMatch(/^The cross came apart\. Redoing (it|the cross and (a pair|2 pairs)) cost [\d.]+ s\.$/);
      expect(now.steps.filter(({ kind }) => kind !== 'mistake')).toHaveLength(7);
    }
    expect(found).toBeGreaterThan(5);
  });

  it('that was never put right ends the solve', () => {
    let open = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { solve, recording, truth, parts } = whole(seed, { slip: { during: 'pll', more: 3 } });
      const slip = parts.findIndex((part) => part.slip !== undefined);
      if (slip < 0 || !mistakes(review({ solve, recording })).length) continue;
      // Given up a while after the first pair that had to go back in.
      const turns = truth.ends[slip + 1];
      const gaveUp = { ...solve, penalty: 'DNF' as const, time: recording.times[turns - 1] + 4_000 };
      const now = addsUp({ solve: gaveUp, recording: { ...recording, turns: recording.turns.split(' ').slice(0, turns).join(' '), times: recording.times.slice(0, turns) } });
      expect(now.finished).toBe(false);
      const last = now.steps.at(-1)!;
      if (last.kind !== 'mistake') continue;
      open++;
      expect(last).toMatchObject({ done: false, target: null });
      expect(now.takeaway).toMatchObject({ topic: 'unfinished', step: now.steps.length - 1 });
      expect(now.takeaway!.text).toMatch(/ That ended the solve\.$/);
    }
    expect(open).toBeGreaterThan(6);
  });

  it('counts for the case it happened in, and leaves the one that worked alone', () => {
    let seen = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { solve, recording } = whole(seed, { slip: { during: 'pll', more: 3 } });
      const now = review({ solve, recording });
      if (!mistakes(now)[0]?.mistake!.alg) continue;
      seen++;
      const cases = summarise(solve, recording)!.cases.filter(({ step }) => step === 6);
      expect(cases[0]).toMatchObject({ id: mistakes(now)[0].mistake!.alg!.id, ok: false, slip: true });
      expect(cases.slice(1).every(({ ok }) => ok)).toBe(true);
    }
    expect(seen).toBeGreaterThan(10);
  });
});

describe('no mistake', () => {
  it('is seen in a clean solve, however often they stop, nor while it’s going on', () => {
    for (let seed = 1; seed <= 40; seed++) {
      for (const habits of [{}, { twoLookPll: true, crossExtra: 4 }]) {
        const made = whole(seed, habits, { stuck: 0.3 });
        expect(kinds(addsUp(made))).toBe(SEVEN);
        if (seed <= 15) follow(made, (live) => expect(live.steps.every(({ mistake }) => !mistake)).toBe(true));
      }
    }
  });

  it('is an algorithm for the last layer with a stop anywhere in it', () => {
    for (const { algs, id } of CASES) {
      for (const { text } of algs) {
        for (let stop = 1; stop < doing(text).recording.times.length; stop += 2) {
          const made = doing(text, 300, { [stop]: 2_500 });
          expect(kinds(review(made)), `${id} ${text}, ${stop}`).toBe(SEVEN);
          follow(made, (live) => expect(live.steps.every(({ mistake }) => !mistake), `${id} ${text}, ${stop}`).toBe(true));
        }
      }
    }
  });

  it('is any usual way to put a pair in', () => {
    const random = seeded(7);
    for (let n = 0; n < 12; n++) {
      const start = applyTurns(SOLVED, randomScramble(random));
      const turns = parseTurns(perform(start, solution(start, random), random, { gyro: null }).recording.turns);
      const states = [start];
      for (const turn of turns) states.push(applyTurns(states.at(-1)!, turn.face + ['', '2', "'"][turn.quarters - 1]));
      const from = states.findIndex((state) => factsOf(state).cross && factsOf(state).pairs.filter(Boolean).length === 1);
      if (from < 0) continue;
      for (const slot of SLOTS) for (const way of waysToSolve(states[from], slot, SOLVING_HOLD)) {
        const text = parseTurns(way.turns).flatMap(({ face, quarters }) => (quarters === 2 ? [face, face] : [face + (quarters === 3 ? "'" : '')])).join(' ');
        const times = text.split(' ').map((_, i) => i * 300 + (i >= 3 ? 2_000 : 0));
        const made = doing('U', 300);
        const now = review({ solve: { ...made.solve, penalty: 'DNF', time: times.at(-1)! }, recording: { ...made.recording, start: states[from], turns: text, times } });
        expect(mistakes(now), way.turns).toEqual([]);
      }
    }
  });

  it('is a wrong turn taken back, at once or after looking at it', () => {
    for (const alg of [PLL.T, PLL.Y, PLL.F, SUNE, "F R U R' U' F'"]) {
      const steps = alg.split(' ');
      for (let i = 1; i < steps.length; i++) {
        for (const slip of ["R R'", "L' (2) L", "U F (2) F' U'", 'R2 (1.5) R2']) {
          const made = told([...steps.slice(0, i), slip, ...steps.slice(i)].join(' '));
          expect(kinds(review(made)), `${alg}, ${slip} after ${i}`).toBe(SEVEN);
        }
        // All the way back, and then once more from the beginning.
        const back = steps.slice(0, i).toReversed().map((text) => (text.endsWith('2') ? text : text.endsWith("'") ? text[0] : `${text}'`));
        expect(kinds(review(told(`${steps.slice(0, i).join(' ')} (2) ${back.join(' ')} (1) ${alg}`)))).toBe(SEVEN);
      }
    }
  });

  it('is an algorithm that was right but not for this case', () => {
    const now = review(told(`F R U R' U' F' (2) f R U R' U' f' (1) U2 ${SUNE}`));
    expect(mistakes(now)).toEqual([]);
    expect(kinds(review(told(`${PLL.Ua} (2) ${PLL.Ua}`)))).toBe(SEVEN);
    expect(kinds(review(told(`${PLL.T} (2) ${PLL.Ua}`)))).toBe(SEVEN);
  });
});

it('is worked out again for solves that were stored before mistakes were known', () => expect(REVIEW_VERSION).toBeGreaterThanOrEqual(5));
