import { describe, expect, it, vi } from 'vitest';
import { answers, warmUps } from '../src/app/answers';
import { catalogue, caseIn, caseOn, chunksOf, coachFor, firstLookOf, habitOf, itemOf, partFirst, partOf, quizCubes, withCorners } from '../src/app/coaches';
import { handLesson } from '../src/app/walks';
import { crossTurnsLeft } from '../src/cross';
import { SOLVED, applyTurns, formatTurns } from '../src/cube/state';
import { SLOTS, caseOf, crossDone, pairSolved, waysToSolve } from '../src/f2l';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { CASES, HANDLES, TWO_LOOK_OLL, TWO_LOOK_PLL, caseOf as caseOfLast, edgeShape, edgesOriented, f2lSolved, fromBracket, readyState } from '../src/lastlayer';
import { type Attempt, type ItemId, LOOK_FIRST, LOOK_PAIRS, type Made, Quiz, isLastLayer, whereIs } from '../src/training';
import { Follower } from '../src/training/follow';
import { remark } from '../src/training/say';
import { go as goAt, run } from './training-bench';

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

describe('the first of two looks', () => {
  const FIRST: ItemId[] = ['oll:45', 'oll:44', 'oll:2'];
  const yellow = (state: string) => [...state].map((sticker) => (sticker === 'D' ? 'D' : '.')).join('');
  const around = (start: string, alg: string) => ['', 'U', 'U2', "U'"].map((top) => run(start, `${top} ${alg}`));

  it('has other corners each time, and is over once the edges are yellow', () => {
    for (const item of FIRST) {
      const shape = firstLookOf(item)!;
      let state = SOLVED;
      const pictures = new Set<string>();
      for (let i = 0; i < 10; i++) {
        const coach = coachFor(item);
        const start = applyTurns(state, coach.setups(item, state)[0]);
        pictures.add(yellow(start));
        expect([f2lSolved(start), edgesOriented(start), edgeShape(start)]).toEqual([true, false, shape]);
        const isDone = coach.goal(item, start);
        expect(isDone(start)).toBe(false);
        const end = around(start, coach.solutions(item, start)[0]).find(isDone)!;
        expect(edgesOriented(end) && f2lSolved(end)).toBe(true);
        // Half of the time they do the corners too, and half of the time they go on from here.
        state = i % 2 ? end : SOLVED;
      }
      expect([item, pictures.size >= 5]).toEqual([item, true]);
    }
  });

  it('comes as often as in a solve', () => {
    let some = 0;
    for (let i = 0; i < 300; i++) if (caseOn(applyTurns(SOLVED, coachFor('oll:2').setups('oll:2', SOLVED)[0])) === 'oll:20') some++;
    // One Dot in 27 has all its corners yellow.
    expect(some).toBeLessThan(30);
  });

  it('goes on with the corners it leaves, from where the cube is, and counts only its own goes', () => {
    const go = (item: ItemId, ok = true) => ({ item, ok, mode: 'test' }) as Attempt;
    const start = applyTurns(SOLVED, formatTurns(algTurns("F R U' R' U' R U R' F'", SOLVING_HOLD)));
    const seen: ItemId[][] = [];
    let made: Made | null = null;
    const next = withCorners((done) => { seen.push(done.map(({ item }) => item)); return { item: 'oll:45', mode: 'help' }; }, () => made, (item) => item === 'oll:27');
    expect(next([])).toEqual({ item: 'oll:45', mode: 'help' });
    const sune = readyState(caseOfLast('OLL 27'));
    made = { start, turns: '', times: [] };
    // This cube isn't one with its edges done, so nothing comes in between.
    expect(next([go('oll:27')])).toEqual({ item: 'oll:45', mode: 'help' });
    made = { start: applyTurns(sune, "R U'"), turns: "U R'", times: [] };
    expect(next([go('oll:27'), go('oll:45')])).toEqual({ item: 'oll:27', start: sune, mode: 'test' });
    expect(coachFor('oll:27').setups('oll:27', sune)).toEqual(['']);
    expect(next([go('oll:27'), go('oll:45'), go('oll:27')])).toEqual({ item: 'oll:45', mode: 'help' });
    expect(seen).toEqual([[], ['oll:27'], ['oll:27', 'oll:45']]);
  });
});

describe('one case taken for another', () => {
  /** What's said after these turns (held names) at a case, set up by undoing its own algorithm. */
  const judged = (item: ItemId, alg: string) => {
    const coach = coachFor(item);
    const start = coach.start(item);
    const follower = new Follower(item, coach, start, coach.goal(item, start));
    const turns = algTurns(alg, SOLVING_HOLD);
    for (const turn of turns) follower.follow(turn);
    const { ok, mistake } = follower.judge(false, false, applyTurns(start, formatTurns(turns)));
    const apart = mistake?.item && coach.apart?.(item, mistake.item);
    return { ok, mistake, said: remark(goAt(item, 0, 0, { ok, mistake }), [], { again: false, angle: '', apart }) };
  };
  const algOf = (item: ItemId) => coachFor(item).solutions(item, SOLVED)[0];

  it('knows whose algorithm it was, and says what that one looks like', () => {
    expect(judged('pll:Jb', algOf('pll:Ja'))).toEqual({ ok: false, mistake: { kind: 'other', item: 'pll:Ja', name: 'Ja' }, said: `That was Ja. ${caseOfLast('Ja').look}` });
    expect(judged('oll:45', algOf('oll:44')).mistake).toMatchObject({ kind: 'other', item: 'oll:44', name: 'L' });
    // The same, begun from another side.
    expect(judged('pll:T', `y ${algOf('pll:T')}`).mistake).toEqual({ kind: 'angle' });
  });

  it('takes one wrong turn for a wrong turn', () => {
    const turns = algOf('pll:Ja').split(' ');
    turns.forEach((turn, i) => {
      if (/^[Uxyz]|2$/.test(turn)) return;
      const slipped = turns.with(i, turn.endsWith("'") ? turn.slice(0, -1) : `${turn}'`).join(' ');
      expect([slipped, judged('pll:Jb', slipped).mistake?.kind]).not.toEqual([slipped, 'other']);
    });
  });

  it('has one rule for Sune and Antisune, and it’s true', () => {
    const { said } = judged('oll:27', algOf('oll:26'));
    expect(said).toBe('That was Antisune. Corner front-left. Yellow in front: Sune. Front blank: Antisune.');
    // The front-left corner of the top and the front of the top layer, for yellow up and green in front.
    const [corner, front] = [29, [26, 25, 24]];
    for (const [id, isYellow] of [['OLL 27', true], ['OLL 26', false]] as const) {
      const lined = ['', 'D', 'D2', "D'"].map((top) => applyTurns(readyState(caseOfLast(id)), top)).filter((state) => state[corner] === 'D');
      expect(lined).toHaveLength(1);
      expect([id, front.some((i) => lined[0][i] === 'D')]).toEqual([id, isYellow]);
    }
  });
});

describe('the part of an algorithm that keeps going wrong', () => {
  const PREFERRED = {};
  const slip = (item: ItemId, step: number, did: string, i = 0) => {
    const due = chunksOf(item, PREFERRED).flatMap(({ text }) => text.split(' ')).filter((turn) => !/^[xyz]/.test(turn))[step];
    return goAt(item, 0, i, { ok: false, mistake: { kind: 'turn', step, due, did } });
  };

  it('says which bracket and which turn, once it went wrong there twice', () => {
    expect(chunksOf('pll:Jb', PREFERRED).map(({ text }) => text)).toEqual(["R U R' F'", "R U R' U'", "R' F", "R2 U' R'"]);
    expect(habitOf('pll:Jb', [slip('pll:Jb', 11, 'U')], PREFERRED)).toBeNull();
    const twice = [slip('pll:Jb', 11, 'U'), slip('pll:Jb', 2, 'R'), slip('pll:Jb', 11, 'U', 1)];
    expect(habitOf('pll:Jb', twice, PREFERRED)).toEqual({ said: "In (R2 U' R') it’s U', not U.", part: 'pll:Jb/2' });
    // Not any more, once it goes right.
    expect(habitOf('pll:Jb', [...twice, ...Array.from({ length: 7 }, (_, i) => goAt('pll:Jb', 1, i))], PREFERRED)).toBeNull();
    // The bracket before the second is the beginning, and that's the whole algorithm.
    expect(habitOf('pll:Jb', [4, 4].map((step) => slip('pll:Jb', step, 'F')), PREFERRED)?.part).toBeNull();
    // Those turns are from another algorithm.
    expect(habitOf('pll:Jb', [0, 1].map((i) => goAt('pll:Jb', 0, i, { ok: false, mistake: { kind: 'turn', step: 11, due: 'M2', did: 'M' } })), PREFERRED)).toBeNull();
  });

  it('sets the cube up so that the rest of the algorithm finishes it, for every algorithm it can begin in', () => {
    let count = 0;
    for (const { id, step } of CASES) {
      const whole = itemOf(step, id);
      chunksOf(whole, PREFERRED).forEach((_, i) => {
        const part = partOf(whole, i);
        if (!i || fromBracket(chunksOf(whole, PREFERRED), i) === null) return;
        count++;
        const coach = coachFor(part);
        const [rest] = coach.solutions(part, '');
        const start = coach.start(part);
        const end = applyTurns(start, formatTurns(algTurns(rest, SOLVING_HOLD)));
        expect([part, coach.goal(part, start)(end), coach.goal(part, start)(start), caseIn(part)]).toEqual([part, true, false, id]);
        // What's said follows the turns.
        const lesson = handLesson(part, { alg: 0, top: 0, front: 'F', done: 0, from: start }, PREFERRED);
        expect(lesson.ideas.flatMap(({ turns }) => turns.map(({ text }) => text)).join(' ')).toBe(rest);
      });
    }
    expect(count).toBeGreaterThan(80);
    const lesson = handLesson('pll:Jb/2', { alg: 0, top: 0, front: 'F', done: 0, from: coachFor('pll:Jb/2').start('pll:Jb/2') }, PREFERRED);
    expect(lesson.ideas.map(({ text }) => text)).toEqual(HANDLES.Jb.parts.slice(2).map(([, thought]) => thought));
    expect(coachFor('pll:Jb/2').setups('pll:Jb/2', SOLVED)[0].split(' ').length).toBeLessThan(8);
  });

  it('comes first, until it went right three times, and then the whole', () => {
    const played = (ok: (i: number) => boolean) => {
      const next = partFirst('pll:Jb/2', (goes) => (goes.length < 2 ? { item: 'pll:Jb', mode: 'test' } : null));
      const done: Attempt[] = [];
      for (let task = next(done); task; task = next(done)) done.push(goAt(task.item, 0, done.length, { mode: task.mode, ok: ok(done.length) }));
      return done.map(({ item, mode }) => `${item.slice(4)} ${mode}`).join(', ');
    };
    expect(played(() => true)).toBe('Jb/2 help, Jb/2 test, Jb/2 test, Jb test, Jb test');
    expect(played((i) => i !== 1)).toBe('Jb/2 help, Jb/2 test, Jb/2 help, Jb/2 test, Jb/2 test, Jb test, Jb test');
    const next = partFirst('pll:Jb/2', () => ({ item: 'pll:Jb', mode: 'test' }));
    expect([next([], { item: 'pll:Jb/2', mode: 'help' }), next([])]).toMatchObject([{ item: 'pll:Jb' }, { item: 'pll:Jb' }]);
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
    const { state, setup } = answers.practicePair(SOLVED);
    const start = applyTurns(SOLVED, "R U F2 L' D");
    const sent = [
      answers.planCross(start), answers.chooseNext(state, SOLVING_HOLD), setup, answers.catalogue(), answers.quizCubes(1),
      answers.planFor('cross:5', start, start, SOLVING_HOLD, {}), answers.storyOf('cross:5', { start, turns: 'R L F', times: [0, 300, 600] }, SOLVING_HOLD),
    ];
    for (const answer of sent) expect(structuredClone(answer)).toEqual(answer);
  });
});
