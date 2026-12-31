import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import { answers } from '../src/app/answers';
import type { AskCoach } from '../src/app/answers';
import { catalogue, itemOf } from '../src/app/coaches';
import { Stuck } from '../src/app/stuck';
import { easierThan, isChanging } from '../src/app/walks';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, formatTurns, invertTurns, parseTurns } from '../src/cube/state';
import { type CaseId, TWO_LOOK_PLL, caseOf } from '../src/lastlayer';
import {
  type Attempt, type CaseRecord, type Easier, type ItemId, type PathStep, heldBack, kindOf, nowOn, pathOf, planSession, recordsOf, skillsOf,
} from '../src/training';
import { dayOf } from '../src/training/days';
import { CATALOGUE, at, go, learned, usual } from './training-bench';

const ALL = catalogue();
const PLLS = ALL.filter(({ id }) => kindOf(id) === 'pll');
const GOAL = 40_000;
const perm = (name: string) => itemOf('pll', name);

/** The path on a day, from the goes so far and what they say they know. */
function pathOn(day: number, goes: readonly Attempt[] = [], said: readonly string[] = [], easier?: ReadonlyMap<ItemId, Easier>) {
  const knows = new Set(said.map(perm));
  const path = pathOf('pll', { catalogue: ALL, skills: skillsOf(ALL, goes, GOAL, at(day), knows), said: knows, ...(easier && { easier }) });
  return { path, now: nowOn(path), names: (is: PathStep['is']) => path.filter((one) => one.is === is).map(({ name }) => name).join(' ') };
}
/** It came up in a solve and went right in one look. */
const inSolve = (name: string, day: number, minute = 0, more: Partial<Attempt> = {}) =>
  go(perm(name), day, minute, { source: 'solve', firstMs: null, seeMs: 1_200, turnMs: 2_400, turns: 12, ...more });
/** The first go with the turns in view, and then three alone. */
const threeInARow = (name: string, day: number) => learned(perm(name), day).slice(0, 4);

describe('the order of the perms', () => {
  it('begins with those two looks need, most common first, and then goes by what a perm wins for what it takes', () => {
    const { path } = pathOn(0);
    const names = path.map(({ name }) => name);
    expect(names.join(' ')).toBe('T Ua Ub Y Z H Jb Aa Ab Ja Rb V Gc Gd Gb Ga Ra F E Nb Na');
    expect(names.slice(0, TWO_LOOK_PLL.length).toSorted()).toEqual([...TWO_LOOK_PLL].toSorted());
    // Among the first six, and among the rest that come up as often as each other, nothing rarer comes first.
    const shares = path.map(({ share }) => share);
    expect(shares.slice(0, 6)).toEqual(shares.slice(0, 6).toSorted((a, b) => b - a));
    expect(shares.slice(6)).toEqual(shares.slice(6).toSorted((a, b) => b - a));
    expect(names.slice(-3)).toEqual(['E', 'Nb', 'Na']);
  });

  it('has every perm once, and exactly one to learn', () => {
    const { path, now, names } = pathOn(0);
    expect(new Set(path.map(({ item }) => item)).size).toBe(21);
    expect(path.filter(({ is }) => is === 'now')).toHaveLength(1);
    expect(now).toMatchObject({ item: 'pll:T', is: 'now', phase: 'new' });
    expect([names('known'), names('later').split(' ').length]).toEqual(['', 20]);
  });
});

describe('what they know already', () => {
  it('is skipped, whether they say so or their solves show it', () => {
    // Twice in one look in solves, and never practised.
    const goes = [inSolve('Ub', 0), inSolve('Ub', 1), inSolve('Jb', 1, 5), inSolve('Jb', 2)];
    const { now, names } = pathOn(3, goes, ['T', 'Ua']);
    expect(names('known')).toBe('T Ua Ub Jb');
    expect(now).toMatchObject({ item: 'pll:Y', phase: 'new' });
    expect(names('later')).toBe('Z H Aa Ab Ja Rb V Gc Gd Gb Ga Ra F E Nb Na');
  });

  it('is not known from a solve that took two looks, or one where the turns were shown', () => {
    const goes = [inSolve('T', 0, 0, { ok: false, split: true }), inSolve('T', 1, 0, { helped: true }), inSolve('T', 2, 0, { ok: false, split: true })];
    expect(pathOn(3, goes).now).toMatchObject({ item: 'pll:T' });
  });

  it('leaves nothing to learn once all of them are known', () => {
    const { now, names } = pathOn(0, [], PLLS.map(({ name }) => name));
    expect([now, names('later'), names('known').split(' ').length]).toEqual([null, '', 21]);
  });
});

describe('the next perm', () => {
  const T = perm('T');

  it('opens only once the last one has stuck: three in a row, then right on a later day, and again', () => {
    const first = threeInARow('T', 0);
    // Begun, and not yet three alone in a row.
    expect(pathOn(0, first.slice(0, 2)).now).toMatchObject({ item: T, phase: 'learning' });
    // Three in a row today say nothing about tomorrow.
    const day0 = pathOn(0, first);
    expect(day0.now).toEqual({ item: T, name: 'T', share: expect.any(Number), is: 'now', phase: 'check', due: dayOf(at(1)) });
    expect(day0.names('later').startsWith('Ua Ub Y')).toBe(true);
    // More of it on the same day doesn't open the next one either.
    expect(pathOn(0, [...first, go(T, 0, 10), go(T, 0, 11), go(T, 0, 12)]).now).toMatchObject({ item: T, phase: 'check' });
    // Right first try the next day: one more check.
    const day1 = pathOn(1, [...first, go(T, 1)]);
    expect(day1.now).toMatchObject({ item: T, phase: 'check' });
    expect(day1.now!.due).toBeGreaterThan(dayOf(at(1)));
    // And again: it has stuck, and the next one opens.
    const day3 = pathOn(3, learned(T, 0));
    expect([day3.names('known'), day3.now]).toEqual(['T', expect.objectContaining({ item: 'pll:Ua', phase: 'new' })]);
  });

  it('is the one that was begun, even out of turn: that one is finished first', () => {
    const { now, path } = pathOn(0, threeInARow('V', 0), ['T', 'Ua']);
    expect(now).toMatchObject({ item: 'pll:V', phase: 'check' });
    expect(path.filter(({ is }) => is === 'now')).toHaveLength(1);
    expect(path.find(({ name }) => name === 'Ub')).toMatchObject({ is: 'later' });
    // Of two that were begun, the one that comes first.
    expect(pathOn(0, [...threeInARow('V', 0), ...threeInARow('Y', 0).slice(0, 2)], ['T', 'Ua']).now).toMatchObject({ item: 'pll:Y', phase: 'learning' });
  });

  it('stays the same one when the check goes wrong', () => {
    const goes = [...threeInARow('T', 0), go(T, 1, 0, { ok: false })];
    expect(pathOn(1, goes).now).toMatchObject({ item: T });
    expect(pathOn(1, goes).names('known')).toBe('');
  });

  it('opens when a solve shows the last one in one look', () => {
    const goes = [...threeInARow('T', 0), inSolve('T', 0, 30)];
    expect(pathOn(0, goes).now).toMatchObject({ item: 'pll:Ua' });
  });

  it('is the only one today’s training begins', () => {
    const [known, reports] = [learned('pll:T', 0), usual(4)];
    const plan = (held?: ReadonlySet<ItemId>) => planSession({ minutes: 20, now: at(4), catalogue: CATALOGUE, attempts: known, reports, goalMs: 30_000, ...(held && { held }) });
    const fresh = (parts: ReturnType<typeof plan>) => parts.find(({ part }) => part === 'new')?.items[0];
    expect(fresh(plan())).toBe('pll:Ja');
    // The path says H comes before the J perms here: those wait.
    const path = pathOf('pll', { catalogue: [CATALOGUE[0], CATALOGUE[3], CATALOGUE[1], CATALOGUE[2]], skills: skillsOf(CATALOGUE, known, 30_000, at(4)), said: new Set() });
    expect([nowOn(path)?.item, [...heldBack(path)]]).toEqual(['pll:H', ['pll:Ja', 'pll:Jb']]);
    expect(fresh(plan(heldBack(path)))).toBe('pll:H');
  });
});

describe('an easier algorithm than theirs', () => {
  const [Ua, Ja] = [perm('Ua'), perm('Ja')];
  // The right side twice, then front and back together: the Ua perm they said they use and don't like.
  const [easy, theirs] = ["M2 U M U2 M' U M2", "R2 U' F B' R2 F' B U' R2"];
  const solves = [0, 1, 2].map((day) => inSolve('Ua', day, 0, { alg: theirs, turnMs: 4_000 }));
  const practiced = (day: number, minute: number, way = easy) => go(Ua, day, minute, { way });
  // A Ja perm from the left, where a listed one is shorter and mostly R and U.
  const [left, listed] = ["L' U' L F L' U' L U L F' L2 U L", "R' U L' U2 R U' R' U2 R L"];
  const lefts = [0, 1, 2].map((day) => inSolve('Ja', day, 0, { alg: left, turnMs: 4_000 }));

  it('is the one to learn for a perm they know, where the app has one that’s clearly better', () => {
    const one = easierThan(Ja, undefined, lefts);
    expect(caseOf('Ja').algs.map(({ text }) => text)).toContain(listed);
    expect(one).toEqual({ alg: listed, why: '3 turns shorter, mostly R and U' });
    const { now, names } = pathOn(3, lefts, ['T', 'Ua', 'Ub', 'Y', 'Z', 'H', 'Jb', 'Aa', 'Ab'], new Map([[Ja, one!]]));
    expect(now).toEqual({ item: Ja, name: 'Ja', share: expect.any(Number), is: 'now', phase: 'easier', easier: one });
    expect(names('known')).toBe('T Ua Ub Y Z H Jb Aa Ab');
    expect(names('later').startsWith('Rb V')).toBe(true);
    // Without one, the perm is simply known.
    expect(pathOn(3, lefts, ['T', 'Ua', 'Ub', 'Y', 'Z', 'H', 'Jb', 'Aa', 'Ab']).now).toMatchObject({ item: 'pll:Rb' });
  });

  it('waits behind a perm that comes first, unless they’ve begun to change', () => {
    const { now, path } = pathOn(3, lefts, [], new Map([[Ja, { alg: listed, why: 'Shorter' }]]));
    expect(now).toMatchObject({ item: 'pll:T' });
    expect(path.find(({ item }) => item === Ja)).toMatchObject({ is: 'known', easier: { alg: listed } });
    const taken = pathOn(3, lefts, [], new Map([[Ja, { alg: listed, why: 'Shorter', taken: true }]]));
    expect(taken.now).toMatchObject({ item: Ja, phase: 'easier' });
    expect(taken.path[0]).toMatchObject({ item: 'pll:T', is: 'later' });
    // A new perm that's begun is finished before that, wherever it comes in the order.
    for (const name of ['Z', 'V']) {
      const begun = pathOn(3, [...lefts, ...threeInARow(name, 3)], [], new Map([[Ja, { alg: listed, why: 'Shorter', taken: true }]]));
      expect(begun.now).toMatchObject({ item: perm(name), phase: 'check' });
      expect(begun.path.filter(({ is }) => is === 'now')).toHaveLength(1);
      expect(begun.path.find(({ item }) => item === Ja)).toMatchObject({ is: 'known', easier: { taken: true } });
    }
  });

  it('stays the one to learn once they’ve taken it, until it has stuck, and is gone for whoever keeps theirs', () => {
    const one = easierThan(Ja, undefined, lefts)!;
    expect(easierThan(Ja, listed, lefts)).toEqual({ ...one, taken: true });
    expect(easierThan(Ja, listed, [...lefts, ...[0, 1, 2].map((minute) => go(Ja, 3, minute, { way: listed }))])).toBeNull();
    expect(easierThan(Ja, left, lefts)).toBeNull();
  });

  it('is also one they chose themselves, for a perm whose algorithm they don’t like', () => {
    // Theirs is on the list too, as they turn it: two sides, one of them at the back. The one with the middle layer is offered, and it's theirs to take.
    expect(easierThan(Ua, undefined, solves)).toEqual({ alg: easy, why: expect.stringMatching(/back/) });
    expect(easierThan(Ua, easy, solves)).toEqual({ alg: easy, why: '2 turns shorter, nothing at the back', taken: true });
    expect(easierThan(Ua, easy, [...solves, practiced(3, 0), practiced(3, 1), practiced(3, 2)])).toBeNull();
  });

  it('has stuck after three in a row with it, and not before', () => {
    expect(isChanging(Ua, easy, solves)).toBe(true);
    expect(isChanging(Ua, easy, [...solves, practiced(3, 0), practiced(3, 1)])).toBe(true);
    // Practice the old way says nothing for the new one, and a go with the turns in view ends the row.
    expect(isChanging(Ua, easy, [...solves, practiced(3, 0), practiced(3, 1), practiced(3, 2, "R2 U' R' U' R U R U R U' R")])).toBe(true);
    expect(isChanging(Ua, easy, [...solves, practiced(3, 0), go(Ua, 3, 1, { way: easy, helped: true }), practiced(3, 2), practiced(3, 3)])).toBe(true);
    const done = [...solves, practiced(3, 0), practiced(3, 1), practiced(3, 2)];
    expect(isChanging(Ua, easy, done)).toBe(false);
    // One solve the old way is a slip. Two of the last three, and it's the old one again.
    const slip = [...done, inSolve('Ua', 4, 0, { alg: theirs })];
    expect(isChanging(Ua, easy, slip)).toBe(false);
    expect(isChanging(Ua, easy, [...slip, inSolve('Ua', 5, 0, { alg: theirs })])).toBe(true);
  });

  it('is nothing to learn for whoever uses it, or has no way of their own', () => {
    expect(easierThan(Ua, undefined, [0, 1, 2].map((day) => inSolve('Ua', day, 0, { alg: easy })))).toBeNull();
    expect(easierThan(Ua, undefined, [])).toBeNull();
    expect(isChanging(Ua, easy, [0, 1, 2].map((day) => inSolve('Ua', day, 0, { alg: easy })))).toBe(false);
    expect(isChanging(Ua, easy, [])).toBe(false);
    expect(isChanging(Ua, theirs, solves)).toBe(false);
  });
});

describe('help in a solve', () => {
  const ask = (async (name: keyof typeof answers, ...args: never[]) => (answers[name] as (...args: never[]) => unknown)(...args)) as AskCoach;

  /** Someone whose last pair has just gone in, with this perm on top, and these goes behind them. */
  function stuckOn(id: CaseId, goes: readonly Attempt[], said: readonly string[] = []) {
    const knows = new Set(said.map(perm));
    const skills = skillsOf(ALL, goes, GOAL, at(9), knows);
    const training = {
      records: signal<ReadonlyMap<ItemId, CaseRecord>>(recordsOf(ALL, goes, skills, knows, at(9))),
      taught: signal({}),
      path: signal(pathOf('pll', { catalogue: ALL, skills, said: knows })),
    };
    const stuck = new Stuck({
      ask, cues: { talk: (_, over) => over?.(), finish: () => {}, isTalking: false, listen: () => {} },
      link: { hold: signal(SOLVING_HOLD), asked: signal(SOLVING_HOLD) }, helper: signal({ on: false, when: 'next' }), training: () => training,
    });
    const last = "R U R'";
    const start = applyTurns(SOLVED, invertTurns(formatTurns(algTurns(caseOf(id).algs[0].text, SOLVING_HOLD))));
    let state = applyTurns(start, invertTurns(last));
    stuck.ready(state);
    for (const turn of parseTurns(last)) stuck.turn(turn, state = applyTurn(state, turn));
    return { stuck, path: training.path.value };
  }
  const twoLooks = ['T perm', 'Y perm'];

  it('shows nothing until they ask', () => {
    const { stuck } = stuckOn('Jb', learned(perm('Jb'), 0), ['T', 'Ua', 'Ub', 'Y', 'Z', 'H']);
    expect([stuck.name.value, stuck.alg.value, stuck.next.value]).toEqual(['', null, undefined]);
  });

  it('names a perm they’ve learned and shows it as that one perm', () => {
    const { stuck, path } = stuckOn('Jb', learned(perm('Jb'), 0), ['T', 'Ua', 'Ub', 'Y', 'Z', 'H']);
    expect(path.find(({ name }) => name === 'Jb')).toMatchObject({ is: 'known' });
    stuck.help(true);
    expect(stuck.name.value).toBe('Jb perm');
    expect(stuck.alg.value?.patterns.flat().join(' ')).toBe(caseOf('Jb').algs[0].text);
  });

  it('does the same for the one they’re learning now', () => {
    const { stuck, path } = stuckOn('Jb', threeInARow('Jb', 8), ['T', 'Ua', 'Ub', 'Y', 'Z', 'H']);
    expect(path.find(({ name }) => name === 'Jb')).toMatchObject({ is: 'now', phase: 'check' });
    stuck.help(true);
    expect(stuck.name.value).toBe('Jb perm');
  });

  it('keeps one they haven’t learned in two looks', () => {
    const { stuck, path } = stuckOn('Jb', [], ['T', 'Ua', 'Ub', 'Y', 'Z', 'H']);
    expect(path.find(({ name }) => name === 'Jb')).toMatchObject({ is: 'now', phase: 'new' });
    stuck.help(true);
    expect(twoLooks).toContain(stuck.name.value);
  });

  it('keeps one that waits its turn in two looks, even if it was tried before', () => {
    // The V perm was tried once. The J perm, which comes first, was begun too, and is the one to learn.
    const tried = [go(perm('V'), 7, 0, { mode: 'learn', helped: true }), go(perm('V'), 7, 1), ...threeInARow('Jb', 8)];
    const { stuck, path } = stuckOn('V', tried, ['T', 'Ua', 'Ub', 'Y', 'Z', 'H']);
    expect(path.filter(({ is }) => is !== 'known' && is !== 'later').map(({ name }) => name)).toEqual(['Jb']);
    expect(path.find(({ name }) => name === 'V')).toMatchObject({ is: 'later' });
    stuck.help(true);
    expect(twoLooks).toContain(stuck.name.value);
  });
});
