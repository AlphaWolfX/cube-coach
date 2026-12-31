import { describe, expect, it } from 'vitest';
import { type Better, type Way, lessonsOf } from '../src/app/lessons';
import { type Walk, endOf, stateAfter, turnsIn } from '../src/app/walks';
import { STEP_ORDER, stepsOf } from '../src/app/steps';
import { SOLVING_HOLD, readAlg } from '../src/cube/hold';
import { SOLVED, type Turn, applyTurn, applyTurns, formatTurns, isSolved } from '../src/cube/state';
import { SLOTS, crossDone, pairSolved, practicePair, rankPairs, readPairs } from '../src/f2l';
import { PLL, f2lSolved, oriented } from '../src/lastlayer';
import { type Review, reviewSolve } from '../src/review';
import { type Habits, type Part, doing, perform, randomScramble, seeded, solution } from '../src/review/synthetic';
import type { ItemId } from '../src/training';

const EVERY_PLL = PLL.map(({ id }): ItemId => `pll:${id}`);

function reviewed(seed: number, habits: Habits = { crossExtra: 3, twoLookPll: true }): Review {
  const random = seeded(seed);
  const start = applyTurns(SOLVED, randomScramble(random));
  const { solve, recording } = perform(start, solution(start, random, habits), random);
  return reviewSolve(solve, recording)!;
}
const REVIEWS = Array.from({ length: 24 }, (_, seed) => reviewed(seed + 1));
const turnsOf = (walk: Walk): Turn[] => turnsIn(walk).flatMap(({ turns }) => turns);
/** Each walk goes on where the one before it ends. */
const after = ({ walks }: Better) => {
  walks.forEach((walk, i) => { if (i) expect(walk.start).toBe(endOf(walks[i - 1]).state); });
  return endOf(walks.at(-1)!).state;
};
const all = (knows: readonly ItemId[] = []) => REVIEWS.flatMap((review) => lessonsOf(review, knows, {}).map((lesson, i) => ({ review, i, lesson, step: review.steps[i] })));

/** For a pattern that's cut in another way in the row below. */
const flat = ({ groups }: Way) => groups.flat();

describe('what a teacher says about each step', () => {
  it('shows what they did and what’s best, and a line only where there’s something to learn', () => {
    const kinds = new Set<string>();
    for (const { lesson: { yours, best, fine, line, better, marks: _, ...lesson }, review, step } of all(EVERY_PLL).map((one) => ({ ...one, lesson: { marks: null, ...one.lesson } }))) {
      expect(fine).toBe(!line && !best && !better);
      if (step.kind === 'mistake') continue;
      expect(yours, step.kind).not.toBeNull();
      expect(yours!.at).toHaveLength(flat(yours!).length);
      if (yours!.marks) expect(yours!.marks).toHaveLength(flat(yours!).length);
      // Each turn is one they made, and they stand in order.
      yours!.at.forEach((at, i) => { expect(at).toBeGreaterThanOrEqual(i ? yours!.at[i - 1] : step.from); expect(at).toBeLessThan(step.to); });
      expect(lesson.stand.turns).toBeLessThanOrEqual(step.to);
      if (!best) continue;
      kinds.add(step.kind);
      expect(line).toBeDefined();
      expect(better).not.toBeNull();
      expect(flat(best)).toEqual(turnsIn(best.walk).map(({ text }) => text));
      expect(review.states).toContain(best.walk.start);
      if (step.kind !== 'pair') expect(best.count, step.kind).toBeLessThan(yours!.count!);
    }
    expect([...kinds].sort()).toEqual(['cross', 'oll', 'pair', 'pll']);
  });

  it('is one sentence of eight words at most', () => {
    for (const { lesson, step } of all()) {
      // A time with its unit is read as one.
      if (lesson.line) expect(lesson.line.replace(/(\d) s\b/g, '$1s').replace(/\(.*?\)/g, 'bracket').split(' ').length, lesson.line).toBeLessThanOrEqual(8);
      const texts = [lesson.line, ...lesson.better?.walks.flatMap(({ ideas }) => ideas.map(({ text }) => text)) ?? []];
      for (const text of texts) {
        if (!text) continue;
        expect(text, step.kind).toMatch(/^[A-Zf0-9].*\.$/);
        expect(text.split(' ').length, text).toBeLessThanOrEqual(22);
        expect(text).not.toMatch(/undefined|NaN|null|lookahead|recognition|execution/i);
      }
    }
  });

  it('puts a dot below the turn that brings each edge home, and pales only turns that didn’t help', () => {
    let longer = 0;
    for (const { lesson: { yours, best }, step } of all()) {
      if (step.kind !== 'cross') continue;
      for (const way of [yours!, best]) {
        const dots = way?.marks?.flatMap((mark) => mark?.dot ?? []) ?? [];
        expect(new Set(dots).size).toBe(dots.length);
        // Those that were in place already have none.
        expect(dots.length).toBeLessThanOrEqual(4);
        if (way === best && best) expect(dots.length).toBeGreaterThan(0);
      }
      const wasted = yours!.marks!.filter((mark) => mark?.mark === 'wasted').length;
      if (best) longer++;
      else expect(wasted).toBe(0);
    }
    expect(longer).toBeGreaterThan(5);
  });

  it('is pale from where they left the best way, and the cube stands there with the better turn', () => {
    let found = 0;
    for (const { review, lesson: { yours, best, stand }, step } of all()) {
      if (step.kind !== 'pair' || !best) continue;
      const shared = yours!.marks!.findIndex((mark) => mark?.mark === 'wasted');
      if (shared < 0) continue;
      expect(stand.turns).toBe(yours!.at[shared]);
      expect(stand.lit?.pieces?.length).toBeGreaterThan(1);
      const steps = turnsIn(best.walk).filter(({ turns }) => turns.length);
      const state = review.states[stand.turns];
      const next = steps.find((_, n) => stateAfter(best.walk.start, steps.slice(0, n)) === state)!;
      expect(stand.next ?? next.turns[0]).toEqual(next.turns[0]);
      found++;
    }
    expect(found).toBeGreaterThan(0);
  });

  it('has one lesson about looking, for the pair that was found the latest', () => {
    // Three of them took long.
    const { solve, recording } = doing("U R U' R' U' L' U L U L U' L' U' R' U R R U R' U R U2 R' R U R' U' R' F R2 U' R' U' R U R' F'", 300, { 4: 2_600, 8: 4_300, 12: 3_000 });
    const review = reviewSolve(solve, recording)!;
    const lessons = lessonsOf(review, [], {});
    const about = lessons.filter(({ better }) => better?.ahead);
    expect(about).toHaveLength(1);
    const step = review.steps[lessons.indexOf(about[0])];
    expect(step.thinking).toBe(Math.max(...review.steps.map(({ thinking }) => thinking)));
    const { line, stand, better } = about[0];
    expect(line).toBe('Find pair 3 while pair 2 goes in.');
    // It's done with the end of the pair before it, from the opening of its insert.
    const { state, slot, first, was } = better!.ahead!;
    expect(state).toBe(review.states[stand.turns]);
    expect(stand.turns).toBeLessThan(step.from);
    expect(first.reduce(applyTurn, state)).toBe(step.state);
    expect(pairSolved(state, slot)).toBe(false);
    expect(crossDone(state)).toBe(true);
    expect(was).toBe(step.thinking);
    expect(stand.lit).toMatchObject({ others: 'ghost' });
    // The finished screen and the review say the same, in the same words.
    expect(review.takeaway!.text).toBe(line);
    for (const one of REVIEWS) expect(lessonsOf(one, [], {}).filter(({ better: way }) => way?.ahead).length).toBeLessThanOrEqual(1);
  });

  it('points once at a pair that lay ready in plain view while they did a harder one', () => {
    let found = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const random = seeded(seed);
      const start = applyTurns(SOLVED, randomScramble(random));
      const [cross] = solution(start, random);
      const after = applyTurns(start, perform(start, [cross], random).recording.turns);
      const hardest = cross.kind === 'cross' && rankPairs(after, SOLVING_HOLD).findLast(({ way }) => !way.rotation);
      if (!hardest) continue;
      const begun: Part[] = [cross, { kind: 'pair', alg: hardest.way.held }];
      const { solve, recording } = perform(start, [...begun, ...solution(applyTurns(start, perform(start, begun, random).recording.turns), random)], random, { stuck: 0 });
      const review = reviewSolve(solve, recording)!;
      const about = lessonsOf(review, [], {}).flatMap((lesson, i) => (/ was (already together|ready to go in)\.$/.test(lesson.line ?? '') ? [{ ...lesson, step: review.steps[i] }] : []));
      expect(about.length).toBeLessThanOrEqual(1);
      for (const { step, yours, best, better, stand } of about) {
        found++;
        expect(yours!.count! - best!.count! >= 4 || step.thinking > 1_500).toBe(true);
        const { slot } = better!.practice;
        expect(readPairs(step.state)!.find((pair) => pair.slot === slot)!.status).toMatch(/^(together|ready)$/);
        expect(better!.redo).toBe('Try that pair');
        expect(pairSolved(endOf(better!.walks[0]).state, slot!)).toBe(true);
        expect(stand).toMatchObject({ turns: step.from, next: turnsOf(best!.walk)[0] });
      }
    }
    expect(found).toBeGreaterThan(1);
    // Whoever takes the best one each time hears nothing of it.
    for (const { lesson } of all()) expect(lesson.line ?? '').not.toMatch(/ was (already together|ready to go in)\.$/);
  });

  it('says what was said right after the solve, in the same words', () => {
    let said = 0;
    for (const { lesson, review: { takeaway }, i } of all()) {
      if (takeaway?.step !== i || ['cross-turns', 'long-pair', 'rotations', 'oll-extra', 'pll-extra', 'pll-two-looks'].includes(takeaway.topic)) continue;
      said++;
      // Where another algorithm is offered, the sentence is about that.
      if (!lesson.better?.choice) expect(lesson.line).toBe(takeaway.text);
    }
    expect(said).toBeGreaterThan(8);
  });

  it('says which bracket they stopped before, and stands the cube there', () => {
    const { solve, recording } = doing("R U R' U' R' F R2 U' R' U' R U R' F'", 300, { 6: 4_000 });
    const lesson = lessonsOf(reviewSolve(solve, recording)!, EVERY_PLL, {}).at(-1)!;
    expect(lesson.line).toBe('You stopped 4.0 s before (R2 U′ R′ U′).');
    expect(lesson.stand.turns).toBe(6);
    expect(lesson.better!.practice.items).toEqual(['pll:T']);
  });

  it('names the algorithms they did, as long as that fits in the row', () => {
    const inARow = (...ids: string[]) => {
      const { solve, recording } = doing(ids.map((id) => PLL.find((it) => it.id === id)!.algs[0].text).join(' '), 150);
      return lessonsOf(reviewSolve(solve, recording)!, EVERY_PLL, {}).at(-1)!.yours!;
    };
    expect(inARow('T', 'Ua').name).toMatch(/^\w+, then \w+$/);
    expect(inARow('T', 'Ja', 'T', 'Ja', 'Ua').name).toBe('Your own way');
  });

  it('has the cross done again from memory if it was the plan that was missing', () => {
    const { solve, recording } = doing("F D R' U R U' R'", 300, { 2: 3_000 });
    const [cross] = lessonsOf(reviewSolve(solve, recording)!, [], {});
    expect(cross).toMatchObject({ line: 'Plan all four edges before your first turn.', best: null, better: { redo: 'Redo the cross', practice: { blind: true } } });
  });

  it('judges nothing where the app showed the turns, and has them practise that case', () => {
    const { solve, recording } = doing("F R U R' U' F' U R U R' U R U2 R' R U R' U' R' F R2 U' R' U' R U R' F'", 300, { 0: 4_000, 6: 5_000, 14: 6_000 });
    const lessons = lessonsOf(reviewSolve({ ...solve, helped: ['f2l', 'oll', 'pll'] }, recording)!, [], {});
    const [oll, pll] = lessons.slice(-2);
    expect(pll).toMatchObject({ line: 'Practice the T perm while it’s fresh.', best: null, fine: false, better: { practice: { items: ['pll:T'] } } });
    expect(oll.line).toMatch(/^Practice .* while it’s fresh\.$/);
    expect(oll.line).not.toMatch(/\d/);
    expect(oll.better).not.toBeNull();
  });

  it('shows a better way that does the step, from the cube as it was', () => {
    const shown = { cross: 0, pair: 0, oll: 0, pll: 0, mistake: 0 };
    for (const { review, i, lesson: { better }, step } of all(['oll:33', ...EVERY_PLL])) {
      if (!better) continue;
      shown[step.kind]++;
      const end = after(better);
      const start = step.state;
      if (step.kind === 'cross') expect(crossDone(end)).toBe(true);
      if (step.kind === 'pair') {
        expect(pairSolved(end, better.practice.slot!)).toBe(true);
        for (const slot of SLOTS) if (pairSolved(start, slot)) expect(pairSolved(end, slot)).toBe(true);
      }
      if (step.kind === 'oll') expect(f2lSolved(end) && oriented(end)).toBe(true);
      if (step.kind === 'pll') expect(isSolved(end)).toBe(true);
      // It may begin with the end of the step before, so that this one can be watched meanwhile.
      const [{ start: first }] = better.walks;
      if (first !== start) expect(review.states.slice(review.steps[i - 1].from, step.from)).toContain(first);
      expect(better.practice.items.length).toBeGreaterThan(0);
    }
    for (const kind of ['cross', 'pair', 'oll', 'pll'] as const) expect(shown[kind]).toBeGreaterThan(5);
  });

  it('writes the turns for the way the cube is held by then', () => {
    for (const { lesson: { better } } of all(EVERY_PLL)) {
      for (const walk of better?.walks ?? []) {
        const written = turnsIn(walk).map(({ text }) => text).join(' ');
        expect(formatTurns(readAlg(written, walk.hold).flatMap(({ turns }) => turns))).toBe(formatTurns(turnsOf(walk)));
      }
    }
  });

  it('never takes more turns than were used', () => {
    for (const { lesson: { better } } of all(EVERY_PLL)) {
      const [now, before] = better?.headline.map((text) => Number(/\d+/.exec(text)?.[0])) ?? [];
      // Too much turning of the whole cube is worth showing even where the turns are as many.
      if (before) expect(now).toBeLessThanOrEqual(before);
    }
  });

  it('names the PLL that two looks were used for', () => {
    // The T for the corners, then Ua for the edges.
    const { solve, recording } = doing("F R U' R' U' R U R' F' R U R' U' R' F R F' U M2 U M U2 M' U M2");
    const review = reviewSolve(solve, recording)!;
    const { yours, line, best, better, stand } = lessonsOf(review, [], {}).at(-1)!;
    expect(yours).toMatchObject({ name: 'Y, then Ua', groups: [] });
    expect([line, better!.redo]).toEqual(['One algorithm solves this.', 'Learn it']);
    expect(best!.count).toBeLessThan(yours!.count!);
    // It's known by its look, before the first turn, so there's no arrow.
    expect(stand).toMatchObject({ turns: review.steps.at(-1)!.from });
    expect(stand.next).toBeUndefined();
    expect(isSolved(after(better!))).toBe(true);
  });

  it('says that one was enough, where the right PLL was done from the wrong side', () => {
    const Y = "F R U' R' U' R U R' F' R U R' U' R' F R F'";
    const edges = ['M2 U M U2 M\' U M2', "M2 U' M U2 M' U' M2", 'M2 U M2 U2 M2 U M2'];
    const found = edges.flatMap((second) => ['', 'U ', 'U2 ', "U' "].flatMap((turn) => {
      const { solve, recording } = doing(`${Y} ${turn}${second}`);
      const lesson = lessonsOf(reviewSolve(solve, recording)!, [], {}).at(-1)!;
      return lesson.line?.startsWith('Right ') ? [lesson] : [];
    }));
    expect(found.length).toBeGreaterThan(0);
    for (const { yours, line, better } of found) {
      expect(yours!.name).toMatch(/^Y, then \w+$/);
      expect(line).toBe('Right algorithm, wrong side of the cube.');
      expect(isSolved(after(better!))).toBe(true);
    }
  });

  it('says when to look, where a two-look OLL waited', () => {
    const waited = (first: number, second: number) => {
      const { solve, recording } = doing("F R U R' U' F' U R U R' U R U2 R'", 200, { 0: first, 6: second });
      return lessonsOf(reviewSolve(solve, recording)!, [], {})[5];
    };
    expect(waited(300, 300)).toMatchObject({ fine: true, best: null });
    expect(waited(300, 4_000)).toMatchObject({ line: 'Watch the corners while you finish the edges.' });
    expect(waited(4_000, 300)).toMatchObject({ line: 'Watch yellow as the last pair goes in.' });
  });

  it('leaves a good two-look OLL alone until every PLL is known', () => {
    const line = doing("F R U R' U' F' U R U R' U R U2 R'");
    const oll = (knows: readonly ItemId[]) => lessonsOf(reviewSolve(line.solve, line.recording)!, knows, {})[5];
    expect(oll([])).toMatchObject({ fine: true, yours: { name: 'Line, then Sune', count: 14 }, best: null, better: null });
    expect(oll(EVERY_PLL).better!.practice.items).toHaveLength(1);
  });

  it('shows OLL in two looks when it took more', () => {
    const { solve, recording } = doing("F R U R' U' F' U R U R' U R U2 R' U R U R' U R U2 R'");
    const review = reviewSolve(solve, recording)!;
    const { yours, better } = lessonsOf(review, [], {})[5];
    expect(yours!.name).toBe('Line, then Sune, then Sune');
    expect(better!.practice.items).toEqual(['oll:45', 'oll:22']);
    expect(oriented(after(better!)) && f2lSolved(after(better!))).toBe(true);
    expect(better!.walks.map(({ ideas }) => ideas.map(({ text }) => text).filter(Boolean).at(-1))).toEqual(['Open the front, sexy move, close the front.', expect.any(String)]);
  });
});

describe('trying it on the cube', () => {
  it('brings back exactly the pair it was about, in a few turns', () => {
    const random = seeded(9);
    let state = SOLVED;
    for (const { lesson: { better }, step } of all()) {
      if (step.kind !== 'pair' || !better || better.practice.state !== step.state) continue;
      const { setup, state: now } = practicePair(state, better.walks[0].hold, { slot: better.practice.slot, like: step.state }, random);
      expect(setup!.count).toBeLessThanOrEqual(15);
      // What comes before is only there to be watched.
      const end = turnsOf(better.walks.at(-1)!).reduce(applyTurn, now);
      expect(pairSolved(end, better.practice.slot!)).toBe(true);
      state = end;
      if (!crossDone(state) || SLOTS.some((slot) => !pairSolved(state, slot))) state = SOLVED;
    }
  });
});

describe('the bar of a review', () => {
  // A pair put in, taken out, and only put back after the next one.
  const { solve, recording } = doing("U R U' R' R U R' L' U2 L R U R'", 300, { 4: 900, 11: 1_500 });
  const review = reviewSolve(solve, recording)!;

  it('has the mistake where it happened, and every moment once', () => {
    const { steps, status } = stepsOf(review, [1, 2, 3, 4, 5, 6, 7]);
    expect(status).toBe('done');
    expect(steps.map(({ kind }) => kind)).toEqual(STEP_ORDER.toSpliced(5, 0, 'mistake'));
    expect(steps.map(({ usual }) => usual)).toEqual([1, 2, 3, 4, 5, 0, 6, 7]);
    expect(steps.reduce((sum, { time }) => sum + time!, 0)).toBe(solve.time);
  });

  it('is pale for as long as nothing was turned, stops in the middle too', () => {
    const { steps } = stepsOf(review, [1, 2, 3, 4, 5, 6, 7]);
    review.steps.forEach(({ start, end, turning }, i) => expect(end - start - turning).toBeCloseTo(steps[i].thinking ?? 0, 3));
    // The solve that stops in the middle of an algorithm.
    const stopped = doing("R U R' U' R' F R2 U' R' U' R U R' F'", 300, { 6: 4_000 });
    expect(stepsOf(reviewSolve(stopped.solve, stopped.recording)!, [1, 2, 3, 4, 5, 6, 7]).steps.at(-1)!.thinking).toBe(4_000);
  });

  it('says what happened, and nothing to do instead', () => {
    expect(lessonsOf(review, [], {})[5]).toMatchObject({ line: 'The green-orange pair came out.', yours: null, best: null, fine: false, better: null });
  });
});

describe('the one sentence a step is left with in the review', () => {
  it('is about the algorithm that is offered, where one is, even after a long look: the row and the button below are too', () => {
    const T = PLL.find(({ id }) => id === 'T')!.algs[0].text;
    const { solve, recording } = doing(`F R U R' U' R U R' U' R U R' U' F' ${T}`, 260, { 0: 1_800 });
    const lessons = lessonsOf(reviewSolve(solve, recording)!, [], {});
    const offered = lessons.find((lesson) => lesson.better?.choice)!;
    // Said so that nobody has to think: there's one, and the button is how to get it.
    expect([offered.line, offered.better!.redo]).toEqual(['There’s a shorter algorithm for this.', 'Learn it']);
  });

  it('says something at every step with a better way', () => {
    for (const { lesson } of all()) {
      if (lesson.better && !lesson.fine) expect(lesson.line ?? lesson.best, JSON.stringify(lesson.better.redo)).toBeTruthy();
    }
  });
});
