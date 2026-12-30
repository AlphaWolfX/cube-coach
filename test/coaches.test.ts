import { describe, expect, it, vi } from 'vitest';
import { answers, warmUps } from '../src/app/answers';
import { catalogue, caseIn, coachFor, itemOf, quizCubes } from '../src/app/coaches';
import { crossTurnsLeft } from '../src/cross';
import { SOLVED, applyTurns, formatTurns } from '../src/cube/state';
import { SLOTS, caseOf, crossDone, pairSolved, waysToSolve } from '../src/f2l';
import { SOLVING_HOLD } from '../src/cube/hold';
import { CASES, TWO_LOOK_OLL, TWO_LOOK_PLL } from '../src/lastlayer';
import { type ItemId, LOOK_FIRST, LOOK_PAIRS, Quiz, isLastLayer, whereIs } from '../src/training';
import { run } from './training-bench';

vi.setConfig({ testTimeout: 30_000 });

const CATALOGUE = catalogue();
const open = (state: string) => SLOTS.filter((slot) => !pairSolved(state, slot));

describe('what there is to learn', () => {
  it('is every case once, the 2-look last layer first', () => {
    expect(CATALOGUE).toHaveLength(CASES.length + 41);
    expect(new Set(CATALOGUE.map(({ id }) => id)).size).toBe(CATALOGUE.length);
    expect(CATALOGUE.slice(0, 16).map(({ id }) => caseIn(id))).toEqual([...TWO_LOOK_OLL, ...TWO_LOOK_PLL]);
    expect(CATALOGUE.slice(0, 3).map(({ name }) => name)).toEqual(['Line', 'L', 'Dot']);
    expect(CATALOGUE.slice(16, 20).map(({ id }) => id.slice(0, 3))).toEqual(['pll', 'f2l', 'pll', 'f2l']);
    expect(itemOf('oll', 'OLL 27')).toBe('oll:27');
  });

  it('knows how often each comes up', () => {
    const share = (id: string) => CATALOGUE.find((item) => item.id === id)!.share;
    // Published: Sune once in 54 solves, Ja once in 18. In two looks, every seventh or so ends in a Sune.
    expect(1 / share('pll:Ja')).toBeCloseTo(18);
    expect(1 / share('oll:33')).toBeCloseTo(54);
    // One time in 27 the corners are already yellow. The seven cases share the rest, give or take which side the edges were done from.
    const corners = ['27', '26', '23', '24', '25', '22', '21'].reduce((sum, id) => sum + share(`oll:${id}`), 0);
    expect(corners).toBeCloseTo(26 / 27, 1);
    expect(CATALOGUE.filter(({ id }) => id.startsWith('f2l')).reduce((sum, item) => sum + item.share, 0)).toBeCloseTo(3, 1);
  });
});

describe('setting things up', () => {
  const items: ItemId[] = [...CATALOGUE.map(({ id }) => id), 'cross:3', 'cross:6', LOOK_FIRST, LOOK_PAIRS];

  it('works for everything there is, from a solved cube and from another practice cube', () => {
    for (const item of items) {
      const coach = coachFor(item);
      for (const from of [SOLVED, coachFor('f2l:top-front/right-r').start('f2l:top-front/right-r')]) {
        // The last layer needs the pairs done, so from there it's a longer way.
        const [turns] = coach.setups(item, from);
        const start = turns === undefined ? coach.start(item) : applyTurns(from, turns);
        if (turns === undefined) expect(isLastLayer(item) && from !== SOLVED, item).toBe(true);
        const isDone = coach.goal(item, start);
        expect(isDone(start), item).toBe(false);
        const [way] = coach.solutions(item, start);
        if (item.startsWith('look')) expect(way).toBeUndefined();
        else expect(['', 'U', 'U2', "U'"].some((top) => ['', 'y ', 'y2 ', "y' "].some((side) => isDone(run(start, `${side}${top} ${way}`)))), `${item} ${way}`).toBe(true);
      }
    }
  });

  it('gives crosses of the length asked for, and pairs of the case', () => {
    expect(crossTurnsLeft(applyTurns(SOLVED, coachFor('cross:5').setups('cross:5', SOLVED)[0]))).toBe(5);
    const start = coachFor('f2l:in/in-flipped').start('f2l:in/in-flipped');
    expect(open(start).map((slot) => caseOf(start, slot))).toEqual(['in/in-flipped']);
  });

  it('sets up pairs from a scrambled cube by doing the cross first', () => {
    const from = applyTurns(SOLVED, "R U2 F' L D B2 R' U F2 D' L2 B U' R2 F D2 L' B' U R");
    for (const item of ['f2l:top-front/right-r', LOOK_PAIRS] as const) {
      const [turns] = coachFor(item).setups(item, from);
      const start = applyTurns(from, turns);
      expect([crossDone(start), coachFor(item).goal(item, start)(start)]).toEqual([true, false]);
      expect(turns.split(' ').length).toBeLessThan(18);
      if (item !== LOOK_PAIRS) expect(open(start).map((slot) => caseOf(start, slot))).toContain('top-front/right-r');
      else expect(open(start)).toHaveLength(4);
    }
  });

  it('ends the easy cross with the first pair, not before', () => {
    const coach = coachFor(LOOK_FIRST);
    for (let i = 0; i < 5; i++) {
      const start = applyTurns(SOLVED, coach.setups(LOOK_FIRST, SOLVED)[0]);
      const isDone = coach.goal(LOOK_FIRST, start);
      const crossed = applyTurns(start, answers.planCross(start).route.text);
      expect([crossDone(crossed), isDone(crossed)]).toEqual([true, false]);
      expect(isDone(applyTurns(crossed, waysToSolve(crossed, open(crossed)[0], SOLVING_HOLD)[0].turns))).toBe(true);
    }
  });
});

describe('the quiz', () => {
  it('asks where the next pair’s pieces go, and knows', () => {
    const cubes = quizCubes(3);
    const next = new Map(cubes.flat().map(({ state, ...pair }) => [state, pair]));
    let cube = 0;
    const quiz = new Quiz({ source: { start: () => cubes[cube++ % 3][0].state, next: (state) => next.get(state) ?? null }, goes: 5, before: [], save: () => {} });
    for (let i = 0; i < 5; i++) {
      const { question, state } = quiz;
      const there = whereIs(applyTurns(state, formatTurns(question!.turns)), question!.piece);
      expect(quiz.answer(there)).toBe(true);
      quiz.next();
    }
    expect(quiz.question).toBeNull();
    expect(cubes[0].map(({ state }) => open(state).length)).toEqual([4, 3, 2, 1]);
    expect(cubes[0].map(({ pieces }) => pieces.length)).toEqual([2, 2, 2, 0]);
    expect(caseOf(cubes[0][0].state, 'FR')).not.toBeNull();
  });
});

describe('answers from the worker', () => {
  it('can all be sent', () => {
    warmUps.forEach((warmUp) => warmUp());
    const cube = answers.practiceAll(SOLVED, true).state;
    const sent = [
      answers.planCross(answers.nextCross(SOLVED, { turns: 4 }).state), answers.crossRoutes(cube), answers.chooseNext(cube, SOLVING_HOLD),
      answers.rankPairs(cube, SOLVING_HOLD), answers.practicePair(SOLVED), answers.recognise(answers.lastLayerDrill('T').state),
      answers.twoLook(answers.lastLayerDrill('T').state), answers.learningOrder(), answers.nextToLearn(TWO_LOOK_OLL), answers.catalogue(), answers.quizCubes(1),
    ];
    for (const answer of sent) expect(structuredClone(answer)).toEqual(answer);
  });
});
