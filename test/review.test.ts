import { describe, expect, it, vi } from 'vitest';
import { SOLVED, applyTurns, formatTurns, parseTurns, toPieces } from '../src/cube/state';
import { LiveSteps, type Review, type StepReview, reviewSolve, stretchesOf, summarise } from '../src/review';
import { crossTurnsLeft } from '../src/cross';
import { PLL, type Part, type Performance, doing, perform, randomScramble, seeded, solution, solvedBy } from '../src/review/synthetic';
import type { Recording, Solve } from '../src/solve/solve';

vi.setConfig({ testTimeout: 30_000 });

// Checked through the pieces, not the stickers that the review looks at.
const home = (state: string, corners: number[], edges: number[]) => {
  const { cp, co, ep, eo } = toPieces(state);
  return corners.every((i) => cp[i] === i && !co[i]) && edges.every((i) => ep[i] === i && !eo[i]);
};
const crossHome = (state: string) => home(state, [], [0, 1, 2, 3]);
const PAIR = { 'red-green': [0, 8], 'green-orange': [1, 9], 'orange-blue': [2, 10], 'blue-red': [3, 11] } as const;
const pairHome = (state: string, slot: keyof typeof PAIR) => home(state, [PAIR[slot][0]], [PAIR[slot][1]]);
const twoLayers = (state: string) => home(state, [0, 1, 2, 3], [0, 1, 2, 3, 8, 9, 10, 11]);
const yellowUp = (state: string) => {
  const { co, eo } = toPieces(state);
  return twoLayers(state) && [...co, ...eo].every((twist) => !twist);
};

const review = ({ solve, recording }: { solve: Solve; recording: Recording }, history: Review[] = []) => reviewSolve(solve, recording, history)!;
const timeOf = (step: StepReview) => stretchesOf(step).reduce((sum, { start, end }) => sum + end - start, 0);
const spans = (steps: StepReview[]) => steps.map(({ kind, from, to }) => `${kind} ${from}-${to}`);

const random = seeded(2024);
const SOLVES = Array.from({ length: 24 }, (_, i) => {
  const start = applyTurns(SOLVED, randomScramble(random));
  const parts = solution(start, random, { crossExtra: i % 4 ? 0 : 5, twoLookPll: i % 3 === 0 });
  return { parts, ...perform(start, parts, random) };
});
const REVIEWS = SOLVES.map((solve) => review(solve));

describe('made-up solves', () => {
  it('are solved, start with a shortest cross and take about 50 seconds', () => {
    const times = SOLVES.map(({ solve }) => solve.time).sort((a, b) => a - b);
    expect(times[12]).toBeGreaterThan(42_000);
    expect(times[12]).toBeLessThan(60_000);
    SOLVES.forEach(({ recording }) => expect(applyTurns(recording.start, recording.turns)).toBe(SOLVED));
    const crosses = [['', 0], ["B' R'", 2], ["F2 R2 D'", 3], ["F' L' B2 D2 U'", 5], ["U L' U R2 D' F R'", 6]] as const;
    for (const [scramble, turns] of crosses) expect(crossTurnsLeft(applyTurns(SOLVED, scramble))).toBe(turns);
  });
});

describe('splitting', () => {
  it('finds every step where the pieces say it ends', () => {
    for (const { steps, states, times, turnCount } of REVIEWS) {
      expect(steps.map(({ kind }) => kind)).toEqual(['cross', 'pair', 'pair', 'pair', 'pair', 'oll', 'pll']);
      const [cross, , , , last, oll, pll] = steps;
      expect(cross.to).toBe(states.findIndex(crossHome));
      expect(last.to).toBe(states.findIndex(twoLayers));
      expect(oll.to).toBe(states.findIndex(yellowUp));
      expect(pll.to).toBe(states.length - 1);
      expect(new Set(steps.map(({ slot }) => slot)).size).toBe(5);
      steps.slice(1, 5).forEach((step, i) => {
        // From the end of its step on, a pair is only out while another one goes in.
        expect(states.slice(step.to, last.to + 1).filter((state) => crossHome(state) && !pairHome(state, step.slot!))).toEqual([]);
        if (!step.free) expect(steps.slice(1, i + 1).every(({ slot }) => pairHome(states[step.to], slot!))).toBe(true);
      });
      // Steps touch, so nothing is counted twice or left out.
      steps.forEach((step, i) => expect(step.from).toBe(i ? steps[i - 1].to : 0));
      expect(steps.reduce((sum, { start, end }) => sum + end - start, 0)).toBe(times[times.length - 1]);
      expect(steps.reduce((sum, { turns }) => sum + turns, 0)).toBe(turnCount);
    }
  });

  it('agrees with how the solve was made', () => {
    SOLVES.forEach(({ parts, truth }, i) => {
      const { steps } = REVIEWS[i];
      const ends = steps.flatMap(({ kind, from, to, looks, lineUp }) =>
        (kind === 'cross' || kind === 'pair' ? (to > from ? [to] : []) : [...looks.map((look) => look.to), ...(lineUp ? [lineUp.to] : [])]));
      expect(ends).toEqual(truth.ends);
      expect(steps[6].lineUp !== null).toBe(parts.some(({ kind }) => kind === 'lineUp'));
    });
  });

  it('calls all 57 OLLs and 21 PLLs one look', () => {
    expect(OLLS).toHaveLength(57);
    const shapes = new Set<string>();
    for (const alg of OLLS) {
      const start = solvedBy(alg);
      expect(twoLayers(start) && !yellowUp(start), alg).toBe(true);
      const sides = [0, 1, 2, 3].map((quarters) => [...applyTurns(start, 'D '.repeat(quarters))].map((c) => (c === 'D' ? 1 : 0)).join(''));
      shapes.add(sides.sort()[0]);
      const { steps } = review(doing(alg));
      expect([steps[5].looks.length, steps[5].misses.length, steps[6].looks.length], alg).toEqual([1, 0, 0]);
    }
    expect(shapes.size).toBe(57);
    for (const [name, alg] of Object.entries(PLL)) {
      const { steps } = review(doing(alg));
      expect([steps[5].looks.length, steps[6].looks.length, steps[6].misses.length], name).toEqual([0, 1, 0]);
    }
  });

  it('sees two looks', () => {
    const { steps } = review(doing(`F R U R' U' F' U R U R' U R U2 R' ${PLL.T} ${PLL.Ua} U2`, 200, { 7: 900, 30: 1_200 }));
    expect(steps[5].looks.map(({ from, to }) => [from, to])).toEqual([[0, 6], [6, 15]]);
    expect(steps[6].looks.map(({ from, to }) => [from, to])).toEqual([[15, 30], [30, 46]]);
    expect(steps[6].lineUp).toMatchObject({ from: 46, to: 48, turns: 1 });
    expect(steps[6].looks[1].state).toBe(solvedBy(`${PLL.Ua} U2`));
    // OLL 56 can be done as two short algorithms. Without a stop between them, that's one look.
    const joined = "F R U R' U' F' r U R' U' r' F R F'";
    expect([0, 1_000].map((stop) => review(doing(joined, 200, { 6: stop })).steps[5].looks.length)).toEqual([1, 2]);
  });

  it('keeps skipped steps, with no time', () => {
    // The last pair finishes the cube.
    const last = review(doing("R U R'")).steps;
    expect(spans(last)).toEqual(['cross 0-0', 'pair 0-0', 'pair 0-0', 'pair 0-0', 'pair 0-3', 'oll 3-3', 'pll 3-3']);
    expect(last[4]).toMatchObject({ slot: 'green-orange', free: false, done: true });
    // PLL skipped, but not the last turn of the yellow side.
    const lined = review(doing("R U R' U R U2 R' U")).steps[6];
    expect(lined).toMatchObject({ looks: [], done: true, turns: 1, lineUp: { from: 8, to: 9 } });
  });

  it('counts two pairs solved at once as one with turns and one free', () => {
    const { steps } = review(doing("R2 U R2 U' R2"));
    expect(spans(steps)).toEqual(['cross 0-0', 'pair 0-0', 'pair 0-0', 'pair 0-8', 'pair 8-8', 'oll 8-8', 'pll 8-8']);
    expect(steps.map(({ free }) => free)).toEqual([false, true, true, false, true, false, false]);
    expect(steps.map(({ pairs }) => pairs)).toEqual([0, 0, 0, 2, 0, 0, 0]);
    // Two pairs may take as long as two.
    expect(steps[3].target).toBeCloseTo(steps[3].end * 0.54, -1);
    // Pairs finished by the last turn of the cross belong to the cross, which may take longer for it.
    const [cross, first, second] = review(doing(`U R' F' U R D R' L' U R U' R' U' L' U L ${PLL.T}`)).steps;
    expect([cross, first, second].map(({ pairs, free, to }) => [pairs, free, to])).toEqual([[2, false, 8], [0, true, 8], [0, true, 8]]);
    expect(cross.target! / (cross.target! + 2 * steps[3].target!)).toBeGreaterThan(0.12);
  });

  it('moves a pair that was taken out to where it went back in', () => {
    const { steps, takeaway } = review(doing("R U R' L' U2 L R U R'", 400));
    expect(steps.slice(3, 5).map(({ slot, from, to, redone }) => [slot, from, to, redone])).toEqual([
      ['red-green', 0, 7, false], ['green-orange', 7, 10, true],
    ]);
    expect(takeaway).toMatchObject({ topic: 'pair-undone', step: 4, text: 'Taking the green-orange pair back out cost 1.2 s: open an empty slot instead.' });
  });

  it('counts every go at a pair for that pair, and for no other', () => {
    // Put in, taken straight back out and put back, then the next pair.
    const straight = "U R U' R' R U R' R U' R' U' L' U L";
    // Put in, and only put back after the next pair.
    const later = "U R U' R' R U R' L' U2 L R U R'";
    for (const [alg, order, goes, turns] of [
      [straight, ['green-orange', 'red-green'], [[0, 4], [4, 10]], [10, 4]],
      [later, ['red-green', 'green-orange'], [[0, 4], [11, 14]], [6, 3]],
    ] as const) {
      const made = doing(alg, 300, { 4: 900 });
      const live = new LiveSteps(made.recording.start);
      parseTurns(made.recording.turns).forEach((turn, i) => live.turn(turn, made.recording.times[i]));
      const { steps, turnCount, time } = review(made);
      for (const list of [steps, live.steps]) {
        const pairs = list.filter(({ kind, free }) => kind === 'pair' && !free);
        expect(pairs.map(({ slot }) => slot)).toEqual(order);
        expect(pairs.map(({ redone }) => redone)).toEqual(order.map((slot) => slot === 'green-orange'));
        expect(pairs.find(({ redone }) => redone)!.goes.map(({ from, to }) => [from, to])).toEqual(goes);
      }
      // The next pair isn't charged for the first one's turns, and still nothing is lost or counted twice.
      expect(steps.filter(({ kind, free }) => kind === 'pair' && !free).map((step) => step.turns)).toEqual(turns);
      const stretches = steps.flatMap(stretchesOf);
      expect(stretches.reduce((sum, one) => sum + one.turns, 0)).toBe(turnCount);
      expect(stretches.reduce((sum, { start, end }) => sum + end - start, 0)).toBe(time);
      const { pairs } = summarise(made.solve, made.recording)!;
      expect(pairs.reduce((sum, one) => sum + one.turns, 0)).toBe(turnCount);
    }
    // This one only moves aside, and comes back on the very turn that finishes the other. That's no mistake.
    const aside = review(doing("R U R' U R U2 R2 U R"));
    expect(aside.states.filter((state) => crossHome(state) && !pairHome(state, 'green-orange')).length).toBeGreaterThan(0);
    expect(aside.steps.every(({ redone }) => !redone)).toBe(true);
  });

  it('splits what there is of a solve that stopped', () => {
    const { solve, recording, truth } = SOLVES[1];
    const GAVE_UP = 90_000;
    const cut = (turns: number) => reviewSolve({ ...solve, penalty: 'DNF', time: GAVE_UP }, {
      ...recording, turns: recording.turns.split(' ').slice(0, turns).join(' '), times: recording.times.slice(0, turns),
    })!;
    const partway = cut(truth.ends[2] + 2);
    expect(partway.steps.map(({ kind, done }) => `${kind} ${done}`)).toEqual(['cross true', 'pair true', 'pair true', 'pair false']);
    expect(partway.steps[3]).toMatchObject({ slot: null, target: null, against: null, from: truth.ends[2], to: truth.ends[2] + 2 });
    // The time until giving up belongs to the step that was never finished.
    expect(partway.time).toBe(GAVE_UP);
    expect(partway.steps[3].end).toBe(GAVE_UP);
    expect(partway.steps[3].pauses.at(-1)).toEqual({ at: recording.times[truth.ends[2] + 1], length: GAVE_UP - recording.times[truth.ends[2] + 1] });
    expect(partway.steps.reduce((sum, { start, end }) => sum + end - start, 0)).toBe(GAVE_UP);
    expect(cut(2)).toMatchObject({ steps: [{ kind: 'cross', done: false }], takeaway: null });
    expect(cut(truth.ends[4]).steps.at(-1)).toMatchObject({ kind: 'oll', done: false, turns: 0 });
  });
});

describe('following a solve live', () => {
  it('ends with the steps the review shows', () => {
    SOLVES.forEach(({ recording }, i) => {
      const live = new LiveSteps(recording.start);
      parseTurns(recording.turns).forEach((turn, t) => live.turn(turn, recording.times[t]));
      live.steps.forEach((step, s) => {
        const { kind, slot, from, to, start, end, done, free, redone } = REVIEWS[i].steps[s];
        expect(step).toMatchObject({ kind, slot, from, to, start, end, done, free, redone, time: timeOf(REVIEWS[i].steps[s]) });
      });
    });
  });

  it('times a pair with every go at it, and never more than the solve so far', () => {
    const made = doing("U R U' R' R U R' L' U2 L R U R'", 300, { 4: 900 });
    const live = new LiveSteps(made.recording.start);
    parseTurns(made.recording.turns).forEach((turn, i) => {
      const done = live.turn(turn, made.recording.times[i]).reduce((sum, { time }) => sum + (time ?? 0), 0);
      expect(done).toBeLessThanOrEqual(made.recording.times[i]);
    });
    expect(live.steps.map(({ time }) => time)).toEqual(review(made).steps.map(timeOf));
  });

  it('always knows the step being done, and never takes back a finished one unless the pair came out', () => {
    for (const { recording } of SOLVES.slice(0, 10)) {
      const live = new LiveSteps(recording.start);
      let finished: string[] = [];
      parseTurns(recording.turns).forEach((turn, i) => {
        const steps = live.turn(turn, recording.times[i]);
        expect(steps.slice(0, -1).every(({ done }) => done)).toBe(true);
        const now = steps.filter(({ done }) => done).map(({ kind, slot, to }) => `${kind} ${slot} ${to}`);
        expect(now.slice(0, finished.length)).toEqual(finished);
        finished = now;
      });
      expect(finished).toHaveLength(7);
    }
  });

  it('reopens a pair that comes out', () => {
    const alg = "R U R' L' U2 L R U R'";
    const live = new LiveSteps(solvedBy(alg));
    const done = () => live.steps.filter((step) => step.kind === 'pair' && step.done).map(({ slot }) => slot);
    expect(done()).toContain('green-orange');
    const seen = parseTurns(doing(alg).recording.turns).map((turn, i) => {
      live.turn(turn, i * 300);
      return done();
    });
    expect(seen[6]).toHaveLength(3);
    expect(seen[6]).not.toContain('green-orange');
    expect(live.steps[4]).toMatchObject({ slot: 'green-orange', redone: true, start: 1_800, firstTurn: 2_100, end: 2_700 });
  });
});

describe('timing', () => {
  it('adds up, and matches the time each part was given', () => {
    REVIEWS.forEach(({ steps, moves }, i) => {
      for (const step of steps) {
        const stopped = step.pauses.reduce((sum, { length }) => sum + length, 0);
        expect(step.thinking + stopped + step.turning).toBeCloseTo(step.end - step.start, 6);
        expect(step.turning).toBeGreaterThanOrEqual(0);
        for (const pause of step.pauses) expect(pause.length).toBeGreaterThan(200);
      }
      expect(moves).toHaveLength(SOLVES[i].truth.steps.length);
    });
  });

  it('counts half turns and slices once, but not two separate turns', () => {
    expect(review(doing(`${PLL.Ua} U'`)).turnCount).toBe(8);
    // The solve's own count sees two sides turning for every slice. Without slices they agree.
    expect(doing(`${PLL.Ua} U'`).solve.turns).toBeGreaterThan(8);
    for (const name of ['T', 'Y', 'Ja', 'Gc', 'Nb']) {
      const { solve, recording } = doing(PLL[name].replace("r'", "L'").replace(' r ', ' L '));
      expect(reviewSolve(solve, recording)!.turnCount, name).toBe(solve.turns);
    }
    const [half, separate] = [200, 900].map((gap) => review(doing('U U', gap)).turnCount);
    expect([half, separate]).toEqual([1, 2]);
  });

  it('tells thinking from turning at any speed', () => {
    for (const gap of [150, 300, 420]) {
      // A long look before the pair, one stop inside it, and a look after turning the yellow side.
      const alg = `U R U' R' U R U R' U ${PLL.T}`;
      const { steps, fluency, time } = review(doing(alg, gap, { 1: 0, 4: 1_500, 9: 2_000 }));
      const [pair, pll] = [steps[4], steps[6]];
      expect(pair.pauses).toEqual([{ at: 3 * gap, length: 1_500 }]);
      expect(pll.thinking).toBe(2_000);
      expect(pll.pauses).toEqual([]);
      expect(pll.turnsPerSecond).toBeCloseTo((pll.turns * 1_000) / (pll.end - pll.start - 2_000), 5);
      expect(fluency).toBe(Math.round((100 * (time - 3_500)) / time));
    }
  });

  it('never takes slow, steady turning for stopping', () => {
    for (const gap of [300, 900, 1_050, 1_300, 1_600]) {
      const { fluency, steps } = review(doing(`U R U' R' ${PLL.T}`, gap));
      expect([gap, fluency, steps.flatMap(({ pauses }) => pauses).length]).toEqual([gap, 100, 0]);
      // A real stop still shows.
      const stopped = review(doing(`U R U' R' ${PLL.T}`, gap, { 10: 5_000 }));
      expect(stopped.steps[6].pauses.map(({ length }) => length)).toEqual([5_000]);
    }
    const slow = seeded(31);
    for (const { solve, recording } of [2.2, 2.8].map((speed) => {
      const start = applyTurns(SOLVED, randomScramble(slow));
      return perform(start, solution(start, slow), slow, { speed, stuck: 0, thinking: { pair: [0, 300], oll: [0, 300], pll: [0, 300], lineUp: [0, 300] }, gyro: null });
    })) expect(reviewSolve(solve, recording)!.fluency).toBeGreaterThan(88);
  });

  it('counts looking after a yellow turn as looking', () => {
    const { steps } = review(doing(`U R U' R' ${PLL.T} U R U R'`, 400, { 1: 3_000 }));
    expect(steps.find(({ slot, free }) => slot === 'green-orange' && !free)).toMatchObject({ thinking: 3_000 });
    expect(steps.flatMap(({ pauses }) => pauses)).toEqual([]);
  });

  it('gives progress the same times, quickly', () => {
    SOLVES.forEach(({ solve, recording }, s) => {
      const summary = summarise(solve, recording)!;
      const { steps } = REVIEWS[s];
      const all = [summary.cross, ...summary.pairs, summary.oll, summary.pll];
      expect(all.reduce((sum, { thinking, turning }) => sum + thinking + turning, 0)).toBe(solve.time);
      expect(summary.pairs.reduce((sum, { thinking, turning }) => sum + thinking + turning, 0)).toBe(summary.f2l.thinking + summary.f2l.turning);
      expect(all.map(({ turns }) => turns)).toEqual(steps.map(({ turns }) => turns));
      all.forEach((step, i) => expect(Math.abs(step.turning - steps[i].turning)).toBeLessThan(1));
    });
    const { solve, recording } = doing('R U', 200, {}, solvedBy("R U R'"));
    expect(summarise(solve, recording)).toBeNull();
  });

  it('notes the cases, and which of them the solver knew', () => {
    const last = (alg: string, stops: Record<number, number> = {}) => summarise(...entries(doing(alg, 200, stops)))!.cases.map(({ step, id, ok, turns }) => [step, id, ok, turns]);
    const entries = ({ solve, recording }: { solve: Solve; recording: Recording }) => [solve, recording] as const;
    expect(last(`R U R' U R U2 R' ${PLL.T}`)).toEqual([[5, 'OLL 27', true, 7], [6, 'T', true, 14]]);
    // Two looks: each of their cases is known, and the one they stood for isn't.
    const edges = "F R U R' U' F'";
    expect(last(`${edges} R U R' U R U2 R'`, { 6: 900 }).map(([, id, ok]) => [id, ok])).toEqual([['OLL 45', true], ['OLL 27', true], [expect.stringMatching(/^OLL/), false]]);
    // A pair put in the shortest way, and one put in twice.
    const pair = (alg: string) => summarise(...entries(doing(alg)))!.cases.map(({ id, ok }) => [id, ok]);
    expect(pair("U R U' R'")).toEqual([['top-front/right-r', true]]);
    expect(pair("U R U' R' R U R' R U' R' U' L' U L").map(([, ok]) => ok)).toEqual([false, true]);
    for (const [i, { solve, recording }] of SOLVES.entries()) {
      const { cases, pairs } = summarise(solve, recording)!;
      for (const { step, thinking, turning, turns } of cases.filter(({ step }) => step < 5)) expect({ thinking, turning, turns }).toEqual(pairs[step - 1]);
      expect(cases.some(({ step, ok }) => step === 6 && !ok)).toBe(REVIEWS[i].steps[6].looks.length > 1);
    }
  });
});

describe('turns that never arrived', () => {
  const lose = ({ solve, recording }: Performance, at: number, count: number): { solve: Solve; recording: Recording } => {
    const turns = recording.turns.split(' ');
    turns.splice(at, count);
    const times = [...recording.times];
    times.splice(at, count);
    return { solve: { ...solve, complete: false }, recording: { ...recording, turns: turns.join(' '), times } };
  };

  it('finds one, wherever it was', () => {
    const whole = SOLVES[2];
    const steps = REVIEWS[2].steps.map(({ end }) => end);
    let same = 0;
    const places = whole.recording.times.map((_, at) => at).filter((at) => at % 2);
    places.forEach((at) => {
      const found = review(lose(whole, at, 1));
      expect(found.recovered).toBe(1);
      expect(applyTurns(found.states[0], formatTurns(found.turns))).toBe(SOLVED);
      expect(found.times).toHaveLength(whole.recording.times.length);
      if (found.steps.every(({ end }, i) => Math.abs(end - steps[i]) < 400)) same++;
    });
    // Two turns of the same side can swap places, so a few land one step along.
    expect(same / places.length).toBeGreaterThan(0.9);
  });

  it('finds up to four in a row, and otherwise doesn’t guess', () => {
    for (const [at, count] of [[10, 2], [25, 3], [40, 4]]) {
      const found = review(lose(SOLVES[3], at, count));
      expect(found.recovered).toBeGreaterThan(0);
      expect(found.recovered).toBeLessThanOrEqual(count);
      expect(found.steps).toHaveLength(7);
      expect(found.states.at(-1)).toBe(SOLVED);
    }
    const { solve, recording } = lose(SOLVES[3], 12, 9);
    const lost = reviewSolve(solve, recording)!;
    expect(lost).toMatchObject({ steps: [], takeaway: null, recovered: 0, time: recording.times.at(-1) });
    expect(lost.fluency).toBeGreaterThan(20);
    expect(summarise(solve, recording)).toBeNull();
  });

  it('finds two turns lost in different places', () => {
    const whole = SOLVES[4];
    const count = whole.recording.times.length;
    for (const [first, second] of [[3, 20], [11, 48], [30, count - 4]]) {
      const found = review(lose({ ...whole, ...lose(whole, second, 1) }, first, 1));
      expect([found.recovered, found.steps.length, found.states.at(-1)]).toEqual([2, 7, SOLVED]);
      found.times.reduce((before, time) => {
        expect(time).toBeGreaterThanOrEqual(before);
        return time;
      }, 0);
    }
  });

  it('puts a turn back where hands would have made it, not in the middle of a long look', () => {
    // The last turn of a pair is lost, just before six seconds of looking.
    const parts = `U R U' R' U' L' U L ${PLL.T}`;
    const whole = doing(parts, 400, { 4: 6_000 });
    const lost = { ...whole, truth: SOLVES[0].truth };
    const found = review(lose(lost, 3, 1));
    const [end, meant] = [found, review(whole)].map(({ steps }) => steps.find(({ slot }) => slot === 'green-orange')!.end);
    expect(Math.abs(end - meant)).toBeLessThan(300);
    expect(found.recovered).toBe(1);
  });

  it('has nothing to say about an empty recording', () => {
    expect(reviewSolve(SOLVES[0].solve, { ...SOLVES[0].recording, turns: '', times: [] })).toBeNull();
  });
});

describe('targets', () => {
  it('compares each step with a fair share of the usual time', () => {
    const { steps, time } = REVIEWS[4];
    const total = steps.reduce((sum, { target }) => sum + target!, 0);
    expect(Math.abs(total - time)).toBeLessThan(10);
    for (const { start, end, target, against } of steps) {
      if (against === 'ahead') expect(end - start).toBeLessThan(target!);
      if (against === 'behind') expect(end - start).toBeGreaterThan(target!);
    }
    // With five solves behind it, the usual time decides, not this one.
    const history = REVIEWS.slice(5, 10);
    const usual = history.map((one) => one.time).sort((a, b) => a - b)[2];
    expect(review(SOLVES[4], history).steps[0].target).toBe(Math.round(usual * 0.12));
  });
});

/** One algorithm for each OLL, 1 to 57. */
const OLLS = `R U2 R' R' F R F' U2 R' F R F'|F R U R' U' S R U R' U' f'|f R U R' U' f' U' F R U R' U' F'|f R U R' U' f' U F R U R' U' F'
r' U2 R U R' U r|r U2 R' U' R U' r'|r U R' U R U2 r'|r' U' R U' R' U2 r|R U R' U' R' F R R U R' U' F'
R U R' U R' F R F' R U2 R'|M R U R' U R U2 R' U M'|M' R' U' R U' R' U2 R U' M|F U R U' R' R' F' R U R U' R'
R' F R U R' F' R F U' F'|r' U' r R' U' R U r' U r|r U r' R U R' U' r U' r'|R U R' U R' F R F' U2 R' F R F'
r U R' U R U2 r' r' U' R U' R' U2 r|M U R U R' U' M' R' F R F'|r U R' U' M2 U R U' R' U' M'|R U R' U R U' R' U R U2 R'
R U2 R2 U' R2 U' R2 U2 R|R2 D R' U2 R D' R' U2 R'|r U R' U' r' F R F'|F' r U R' U' r' F R|R U2 R' U' R U' R'|R U R' U R U2 R'
r U R' U' M U R U' R'|R U R' U' R U' R' F' U' F R U R'|F R' F R2 U' R' U' R U R' F2|R' U' F U R U' R' F' R
S R U R' U' R' F R f'|R U R' U' R' F R F'|R U R' R' U' R' F R U R U' F'|R U2 R' R' F R F' R U2 R'
L' U' L U' L' U L U L F' L' F|F R U' R' U' R U R' F'|R U R' U R U' R' U' R' F R F'|L F' L' U' L U F U' L'
R' F R U R' U' F' U R|R U R' U R U2 R' F R U R' U' F'|R' U' R U' R' U2 R F R U R' U' F'|R' U' F' U F R|f R U R' U' f'
F R U R' U' F'|R' U' R' F R F' U R|R' U' R' F R F' R' F R F' U R|F R U R' U' R U R' U' F'|r U' r2 U r2 U r2 U' r
r' U r2 U' r2 U' r2 U r'|f R U R' U' R U R' U' f'|R' F' U' F U' R U R' U R|r' U' R U' R' U R U' R' U2 r
r U R' U R U' R' U R U2 r'|R U2 R' R' U' R U' R' U2 F R F'|F R U R' U' F' r U R' U' r' F R F'|R U R' U' M' U R U' r'`.split(/[|\n]/);
