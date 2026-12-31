import { describe, expect, it } from 'vitest';
import { aimOf } from '../src/app/aim';
import { catalogue } from '../src/app/coaches';
import {
  type Attempt, type Focus, type FocusFacts, type ItemId, type SolveReport, focusOn, focusRun, itemTarget, recordsOf, skillsOf, streak,
} from '../src/training';
import { at, go, solve } from './training-bench';

const ALL = catalogue();
const GOAL = 40_000;
const info = (item: ItemId) => ALL.find(({ id }) => id === item)!;
const [EASY, OTHER, HARD] = ALL.filter(({ id }) => id.startsWith('f2l:')).map(({ id }) => id);
/** In a solve: a second to see it and half a second for each turn, unless told otherwise. */
const met = (item: ItemId, day: number, more: Partial<Attempt> = {}): Attempt => {
  const turns = more.turns ?? info(item).turns ?? 10;
  return go(item, day, 0, { source: 'solve', seeMs: 1_000, turnMs: turns * 500, turns, ...more });
};
const times = (count: number, what: (i: number) => Attempt) => Array.from({ length: count }, (_, i) => what(i));
const facts = (attempts: readonly Attempt[], more: Partial<FocusFacts> = {}): FocusFacts => {
  const knows = more.knows ?? new Set<ItemId>();
  const skills = skillsOf(ALL, attempts, GOAL, at(60), knows);
  return { catalogue: ALL, attempts, reports: [], skills, records: recordsOf(ALL, attempts, skills, knows, at(60)), knows, goalMs: GOAL, ...more };
};
const solves = (pll: number, ok = true): SolveReport[] => times(5, () => go('pll:T', 0)).map((_, i) => {
  const one = solve(i, 1, 5, [2, 2, 2, 2], [3, 3, 3, 3], 6, pll);
  return { ...one, steps: one.steps.map((step) => (step.step === 'pll' ? { ...step, cases: [{ item: 'pll:Jb', ok, seeing: step.seeing, turning: step.turning, turns: step.turns }] } : step)) };
});

describe('what to work on', () => {
  it('has nothing to say before there’s a solve', () => {
    expect([focusOn('f2l', facts([])), focusOn('oll', facts([])), focusOn('pll', facts([]))]).toEqual([[], [], []]);
  });

  it('puts the pairs first that cost the most, and says what costs it', () => {
    const attempts = [
      ...times(6, (i) => met(EASY, i)),
      ...times(6, (i) => met(OTHER, i, { seeMs: 9_000 })),
      ...times(6, (i) => met(HARD, i, { turns: info(HARD).turns! + 7, turnMs: 6_000, seeMs: 1_000 })),
    ];
    const found = focusOn('f2l', facts(attempts));
    expect(found[0]).toMatchObject({ item: OTHER, trouble: 'seeing', targetMs: 5_400 });
    expect(found[0].usualMs).toBeGreaterThan(8_000);
    expect(found.find(({ item }) => item === HARD)).toMatchObject({ trouble: 'turns', figure: { of: info(HARD).turns } });
    expect(found.map(({ item }) => item)).not.toContain(EASY);
  });

  it('doesn’t jump to conclusions from one slow pair', () => {
    const attempts = [...times(20, (i) => met(EASY, i)), met(OTHER, 21, { seeMs: 5_000 })];
    const [first] = focusOn('f2l', facts(attempts));
    // Four more like it would be needed to believe all of it.
    expect(first?.usualMs ?? 0).toBeLessThan(5_000 + 0.75 * info(OTHER).turns! * 500);
    // One that took ages was a dropped cube.
    expect(focusOn('f2l', facts([...times(20, (i) => met(EASY, i)), met(OTHER, 21, { seeMs: 60_000 })]))).toEqual([]);
  });

  it('knows a slow algorithm from one that goes wrong, and leaves the ones that are fast enough alone', () => {
    const attempts = [
      ...times(4, (i) => met('pll:T', i, { seeMs: 1_000, turnMs: 9_000 })), ...times(4, (i) => met('pll:Ja', i, { seeMs: 6_000, turnMs: 3_000 })),
      ...times(8, (i) => met('pll:Ua', i, { ok: i === 0 || i % 2 > 0, seeMs: 1_000, turnMs: 2_000 })), ...times(4, (i) => met('pll:H', i, { seeMs: 500, turnMs: 2_000 })),
    ];
    const found = focusOn('pll', facts(attempts));
    expect(Object.fromEntries(found.map(({ item, trouble }) => [item, trouble]))).toEqual({ 'pll:T': 'turning', 'pll:Ja': 'seeing', 'pll:Ua': 'wrong' });
  });

  it('teaches one new case at a time, and only where two looks take too long', () => {
    const known = times(4, (i) => met('pll:T', i, { seeMs: 500, turnMs: 2_000 }));
    const slow = focusOn('pll', facts(known, { reports: solves(12, false) }));
    expect(slow).toMatchObject([{ trouble: 'new', usualMs: 12_000, targetMs: 7_200 }]);
    expect(slow[0].item).not.toBe('pll:T');
    // Not one that waits its turn on the way to full PLL: the next one there, or none while an easier algorithm is being learned.
    const [first, second] = ALL.filter(({ id }) => id.startsWith('pll:') && id !== 'pll:T').map(({ id }) => id);
    expect(slow[0].item).toBe(first);
    expect(focusOn('pll', facts(known, { reports: solves(12, false), held: new Set([first]) }))).toMatchObject([{ trouble: 'new', item: second }]);
    expect(focusOn('pll', facts(known, { reports: solves(12, false), held: new Set(ALL.map(({ id }) => id)) }))).toEqual([]);
    expect(focusOn('pll', facts(known, { reports: solves(6, false) }))).toEqual([]);
  });

  it('moves on once a case was fast enough in practice, until a solve says otherwise', () => {
    const attempts = [...times(4, (i) => met('pll:T', i, { turnMs: 12_000 })), ...times(4, (i) => met('pll:Ja', i, { turnMs: 9_000 }))];
    const first = (more: Attempt[]) => focusOn('pll', facts([...attempts, ...more]))[0].item;
    const practice = [1, 2, 3].map((i) => go('pll:T', 10, i));
    expect([first([]), first(practice), first([...practice, met('pll:T', 11, { turnMs: 12_000 })])]).toEqual(['pll:T', 'pll:Ja', 'pll:T']);
  });

  it('asks more of everything for a faster goal', () => {
    const attempts = times(6, (i) => met(EASY, i, { seeMs: 2_000, turnMs: 3_000 }));
    expect(focusOn('f2l', facts(attempts))).toEqual([]);
    expect(focusOn('f2l', facts(attempts, { goalMs: 30_000 }))).toMatchObject([{ item: EASY, targetMs: itemTarget(info(EASY), 30_000) }]);
  });
});

describe('a run', () => {
  const focus = (item: ItemId, trouble: Focus['trouble'] = 'turning'): Focus => ({ item, trouble, usualMs: 9_000, targetMs: 5_000, costMs: 100 });
  const play = (list: readonly Focus[], more: (i: number) => Partial<Attempt> = () => ({})) => {
    const next = focusRun(list, () => 0);
    const done: Attempt[] = [];
    for (let task = next(done); task && done.length < 60; task = next(done)) done.push(go(task.item, 0, done.length, { mode: task.mode, helped: task.mode === 'learn', ...more(done.length) }));
    return done.map(({ item, mode }) => `${item.slice(4)} ${mode}`).join(', ');
  };

  it('stays with a case until it’s been fast enough three times in a row, and ends with all of them mixed', () => {
    expect(play([focus('pll:T'), focus('pll:Ja')])).toMatch(/^T test, T test, T test, Ja test, Ja test, Ja test, (T test, Ja test|Ja test, T test)$/);
    expect(play([focus('pll:T')], (i) => (i < 2 ? { turnMs: 8_000 } : {}))).toBe('T test, T test, T test, T test, T test');
    // It doesn't go on forever.
    expect(play([focus('pll:T')], () => ({ turnMs: 8_000 })).split(', ')).toHaveLength(8);
  });

  it('shows the turns first where there’s something to learn, and again after a mistake', () => {
    expect(play([focus('pll:T', 'new')], () => ({ turnMs: 20_000 }))).toBe('T learn, T learn, T learn');
    expect(play([focus('pll:T', 'wrong')])).toBe('T learn, T test, T test, T test');
    expect(play([focus(EASY, 'seeing')]).split(', ')).toHaveLength(4);
    expect(play([focus('pll:T')], (i) => ({ ok: i !== 1 }))).toBe('T test, T test, T learn, T test, T test, T test');
  });

  it('goes on to the next case when one is skipped', () => {
    const next = focusRun([focus('pll:T'), focus('pll:Ja')]);
    expect(next([])).toMatchObject({ item: 'pll:T' });
    expect(next([], { item: 'pll:T', mode: 'test' })).toMatchObject({ item: 'pll:Ja' });
  });

  it('counts how many in a row were fast enough', () => {
    const goes = [go('pll:T', 0, 0), go('pll:T', 0, 1, { turnMs: 8_000 }), go('pll:T', 0, 2), go('pll:Ja', 0, 3), go('pll:T', 0, 4)];
    expect([streak(goes, focus('pll:T')), streak(goes, focus('pll:T', 'new')), streak([], focus('pll:T'))]).toEqual([2, 3, 0]);
  });

  describe('among cases they know', () => {
    const mixed = (list: readonly Focus[], known: readonly ItemId[], more: (i: number, item: ItemId) => Partial<Attempt> = () => ({})) => {
      const next = focusRun(list, () => 0, known);
      const done: Attempt[] = [];
      for (let task = next(done); task && done.length < 60; task = next(done)) done.push(go(task.item, 0, done.length, { mode: task.mode, helped: task.mode === 'learn', ...more(done.length, task.item) }));
      return done.map(({ item, mode }) => `${item.slice(4)} ${mode}`).join(', ');
    };

    it('brings one that looks like it after every good go, or any other if there’s none', () => {
      expect(mixed([focus('pll:T')], ['pll:T', 'pll:Ja', 'pll:Ra', 'oll:27'])).toBe('T test, Ra test, T test, Ra test, T test');
      expect(mixed([focus('pll:T')], ['pll:Ra', 'pll:Rb'])).toBe('T test, Ra test, T test, Rb test, T test');
      expect(mixed([focus('pll:T')], ['pll:H', 'oll:27'])).toBe('T test, H test, T test, H test, T test');
      expect(mixed([focus('oll:26', 'new')], ['oll:27', 'oll:21'])).toBe('26 learn, 26 learn, 26 learn');
      // Pairs are looked for all the time anyway.
      expect(mixed([focus(EASY)], [OTHER])).toMatch(/^(\S+ test, ){2}\S+ test$/);
    });

    it('doesn’t give away one that’s still to come', () => {
      expect(mixed([focus('pll:T'), focus('pll:Ra')], ['pll:T', 'pll:Ra', 'pll:H'])).toMatch(/^T test, H test, T test, H test, T test, Ra test, T test, Ra test, T test, Ra test, /);
    });

    it('waits until it goes right alone, and goes on with it when the other is skipped', () => {
      expect(mixed([focus('pll:T')], ['pll:Ra'], (i) => ({ ok: i > 0 }))).toBe('T test, T learn, T test, Ra test, T test, Ra test, T test');
      const next = focusRun([focus('pll:T')], () => 0, ['pll:Ra']);
      const done = [go('pll:T', 0, 0)];
      expect([next(done), next(done, { item: 'pll:Ra', mode: 'test' })]).toMatchObject([{ item: 'pll:Ra' }, { item: 'pll:T' }]);
    });

    it('sets up the case it was taken for, and then the same one again without help', () => {
      const took = (item: ItemId) => (i: number): Partial<Attempt> => (i === 0 ? { ok: false, mistake: { kind: 'other', item, name: item.slice(4) } } : {});
      expect(mixed([focus('pll:Jb')], ['pll:Ja'], took('pll:Ja'))).toMatch(/^Jb test, Ja test, Jb test, /);
      expect(mixed([focus('pll:Jb')], ['pll:H'], took('pll:Ja'))).toMatch(/^Jb test, Ja learn, Jb test, /);
    });

    it('counts how long they looked only if they couldn’t know what was coming', () => {
      const [t, ra] = [focus('pll:T'), go('pll:Ra', 0, 9)];
      const [slow, again] = [1, 2].map((i) => go('pll:T', 0, i, { seeMs: 4_500, turnMs: 3_000 }));
      expect([streak([slow, again], t), streak([slow, ra, again], t), streak([ra, slow, again], t)]).toEqual([1, 0, 1]);
      // The turning has its own share of the target.
      expect(streak([ra, go('pll:T', 0, 1, { seeMs: 500, turnMs: 4_400 }), go('pll:T', 0, 2, { seeMs: 500, turnMs: 4_400 })], t)).toBe(0);
    });
  });
});

describe('what’s said before a case', () => {
  const aim = (focus: Partial<Focus>, goes: readonly Attempt[] = [], preferred?: string) =>
    aimOf({ item: 'pll:T', trouble: 'turning', usualMs: 9_000, targetMs: 7_200, costMs: 100, ...focus }, info(focus.item ?? 'pll:T'), preferred, goes);

  it('says what’s slow and what to do about it', () => {
    expect(aim({ figure: { value: 6_400, of: 4_800 } }).why).toBe('6.4 s to turn the T perm. Slower turns, but no stops.');
    expect(aim({ trouble: 'seeing', figure: { value: 3_100, of: 2_400 } }).why).toMatch(/^3\.1 s to see the T perm\. .+\.$/);
    expect(aim({ trouble: 'new' }).why).toBe('The T perm, in one look instead of two.');
    expect(aim({ item: EASY, trouble: 'turns', figure: { value: 11, of: 7 } }).why).toBe('You use 11 turns for this one. 7 are enough.');
  });

  it('brings an easier algorithm if there’s one, until they’ve chosen', () => {
    const theirs = "L' U' L F L' U' L U L F' L2 U L";
    const goes = times(4, (i) => met('pll:Ja', i, { turnMs: 9_000, turns: 13, alg: theirs }));
    const slow = { item: 'pll:Ja', figure: { value: 9_000, of: 4_800 } } as const;
    expect(aim(slow, goes)).toMatchObject({ trouble: 'new', why: 'An easier Ja perm: 3 turns shorter, mostly R and U.', choice: { theirs } });
    expect(aim(slow, goes, theirs)).toMatchObject({ trouble: 'turning', why: '9.0 s to turn the Ja perm. Slower turns, but no stops.' });
    // Being slow to see it has nothing to do with the algorithm.
    expect(aim({ ...slow, trouble: 'seeing' }, goes).choice).toBeUndefined();
  });
});
