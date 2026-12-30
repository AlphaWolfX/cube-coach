import { describe, expect, it } from 'vitest';
import { type Better, type Lesson, lessonsOf } from '../src/app/lessons';
import { type Walk, endOf, turnsIn } from '../src/app/walks';
import { momentAt, partsOf, placeAt } from '../src/app/steps';
import { readAlg } from '../src/cube/hold';
import { SOLVED, type Turn, applyTurn, applyTurns, formatTurns, isSolved } from '../src/cube/state';
import { SLOTS, crossDone, pairSolved, practicePair } from '../src/f2l';
import { PLL, f2lSolved, oriented } from '../src/lastlayer';
import { type Review, reviewSolve } from '../src/review';
import { type Habits, doing, perform, randomScramble, seeded, solution } from '../src/review/synthetic';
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

describe('what a teacher says about each step', () => {
  it('says what to try instead of what they did, where that was longer', () => {
    const kinds = new Set<string>();
    for (const { lesson, step } of all(EVERY_PLL)) {
      if (!lesson.instead) continue;
      kinds.add(step.kind);
      // A 2-look OLL is right for now: only the looking can be quicker.
      if (!/^Seeing the /.test(lesson.instead)) expect(lesson.better).not.toBeNull();
      expect(lesson.instead).toMatch(/^[A-Z].*\.$/);
      expect(lesson.instead.split(' ').length, lesson.instead).toBeLessThanOrEqual(22);
      expect(lesson.instead).not.toMatch(/undefined|null/);
    }
    expect([...kinds].sort()).toEqual(['cross', 'oll', 'pair', 'pll']);
  });

  it('is one short sentence or two', () => {
    for (const { lesson, step } of all()) {
      const texts = [lesson.text, ...lesson.better?.walks.flatMap(({ ideas }) => ideas.map(({ text }) => text)) ?? []];
      expect(lesson.text).not.toBe('');
      for (const text of texts) {
        if (!text) continue;
        expect(text, step.kind).toMatch(/^[A-Z0-9].*\.$/);
        expect(text.split(' ').length, text).toBeLessThanOrEqual(22);
        expect(text).not.toMatch(/undefined|NaN|null/);
      }
    }
  });

  it('shows a better way that does the step, from the cube as it was', () => {
    const shown = { cross: 0, pair: 0, oll: 0, pll: 0 };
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
    for (const count of Object.values(shown)) expect(count).toBeGreaterThan(5);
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
      if (before) expect(now).toBeLessThan(before);
    }
  });

  it('names the PLL that two looks were used for', () => {
    // The T for the corners, then Ua for the edges.
    const { solve, recording } = doing("F R U' R' U' R U R' F' R U R' U' R' F R F' U M2 U M U2 M' U M2");
    const review = reviewSolve(solve, recording)!;
    const { text, instead, better } = lessonsOf(review, [], {}).at(-1) as Lesson;
    expect(text).toBe('Two looks: Y, then Ua.');
    expect(instead).toMatch(/^Instead of two looks, try one: this is the \w+ perm\.$/);
    expect(better!.walks[0].ideas[0].text).not.toBe('');
    expect(isSolved(after(better!))).toBe(true);
  });

  it('says that one was enough, where the right PLL was done from the wrong side', () => {
    const Y = "F R U' R' U' R U R' F' R U R' U' R' F R F'";
    const edges = ['M2 U M U2 M\' U M2', "M2 U' M U2 M' U' M2", 'M2 U M2 U2 M2 U M2'];
    const found = edges.flatMap((second) => ['', 'U ', 'U2 ', "U' "].flatMap((turn) => {
      const { solve, recording } = doing(`${Y} ${turn}${second}`);
      const lesson = lessonsOf(reviewSolve(solve, recording)!, [], {}).at(-1)!;
      return lesson.instead?.startsWith('One ') ? [lesson] : [];
    }));
    expect(found.length).toBeGreaterThan(0);
    for (const { text, instead, better } of found) {
      expect(text).toMatch(/^Two looks: Y, then \w+\.$/);
      expect(instead).toMatch(/^One Y perm was enough, held right: [a-z].*\.$/);
      expect(isSolved(after(better!))).toBe(true);
    }
  });

  it('says when to look, where a two-look OLL waited', () => {
    const waited = (first: number, second: number) => {
      const { solve, recording } = doing("F R U R' U' F' U R U R' U R U2 R'", 200, { 0: first, 6: second });
      return lessonsOf(reviewSolve(solve, recording)!, [], {})[5];
    };
    expect(waited(300, 300).instead).toBeUndefined();
    expect(waited(300, 4_000).instead).toMatch(/^Seeing the corners took \d\.\d s: watch them while finishing the edges\.$/);
  });

  it('leaves a good two-look OLL alone until every PLL is known', () => {
    const line = doing("F R U R' U' F' U R U R' U R U2 R'");
    const oll = (knows: readonly ItemId[]) => lessonsOf(reviewSolve(line.solve, line.recording)!, knows, {})[5];
    expect(oll([])).toEqual({ text: 'Two looks: Line, then Sune.', better: null });
    expect(oll(EVERY_PLL).better!.practice.items).toHaveLength(1);
  });

  it('shows OLL in two looks when it took more', () => {
    const { solve, recording } = doing("F R U R' U' F' U R U R' U R U2 R' U R U R' U R U2 R'");
    const review = reviewSolve(solve, recording)!;
    const { text, better } = lessonsOf(review, [], {})[5];
    expect(text).toBe('Three looks: Line, then Sune, then Sune.');
    expect(better!.practice.items).toEqual(['oll:45', 'oll:22']);
    expect(oriented(after(better!)) && f2lSolved(after(better!))).toBe(true);
    expect(better!.walks.map(({ ideas }) => ideas.map(({ text }) => text).filter(Boolean).at(-1))).toEqual(["F, sexy move, F'.", expect.any(String)]);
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
  const { solve, recording } = doing("U R U' R' R U R' L' U2 L R U R'", 300, { 4: 900 });
  const review = reviewSolve(solve, recording)!;
  const parts = partsOf(review);

  it('has every moment once, with both goes at a pair in one place', () => {
    expect(parts.reduce((sum, { start, end }) => sum + end - start, 0)).toBe(solve.time);
    expect(parts.every(({ place }, i) => !i || place === parts[i - 1].place + parts[i - 1].end - parts[i - 1].start)).toBe(true);
    const twice = parts.filter(({ step }, _, all) => all.filter((one) => one.step === step).length === 2);
    expect(twice).toHaveLength(2);
    expect(twice[1].start).toBeGreaterThan(twice[0].end);
    expect(twice[1].place).toBe(twice[0].place + twice[0].end - twice[0].start);
  });

  it('goes from a place to its moment and back', () => {
    for (let place = 0; place < solve.time; place += 50) expect(placeAt(parts, momentAt(parts, place))).toBe(place);
    expect(placeAt(parts, -500)).toBe(parts[0].place);
    expect(placeAt(parts, solve.time)).toBe(parts.at(-1)!.place + parts.at(-1)!.end - parts.at(-1)!.start);
    expect(momentAt(parts, solve.time)).toBe(parts.at(-1)!.end);
  });
});
