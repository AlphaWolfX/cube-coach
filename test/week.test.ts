import { describe, expect, it } from 'vitest';
import { type Attempt, type Focus, type ItemId, type SessionInput, type SolveReport, LOOK_AHEAD, LOOK_PAIRS, chooseWeek, planSession, weekFocus, weekOf, weekWords } from '../src/training';
import { CATALOGUE, at, go, learned, solve, usual } from './training-bench';

const GOAL = 40_000;
/** Day 0 is Monday 1 June 2026. */
const MONDAY = weekOf(at(0));
/** Solves on one day that all go the same way. */
const solves = (day: number, cross: number, see: number[], turn: number[], oll: number, pll: number, count = 5): SolveReport[] =>
  Array.from({ length: count }, (_, i) => solve(i, day, cross, see, turn, oll, pll));
/** About 48 seconds, but for the cross. */
const slowCross = (day: number, count = 5) => solves(day, 14, [4.2, 3.4, 3, 2.2], [4, 4, 4, 4], 6.5, 8, count);
/** Everything within what 40 seconds allow. */
const fast = (day: number, count = 25) => solves(day, 4, [1.5, 1.5, 1.5, 1.5], [3, 3, 3, 3], 5, 6, count);
/** A PLL of `looking` and `turning` seconds, in solves that are fine otherwise. */
const pll = (day: number, looking: number, turning: number): SolveReport[] => fast(day, 5).map((one) => ({
  ...one, steps: one.steps.map((step) => (step.step === 'pll' ? { ...step, seeing: looking * 1000, turning: turning * 1000 } : step)),
}));
const wrong = (item: ItemId, costMs: number): Focus => ({ item, trouble: 'wrong', usualMs: 9_000, targetMs: 5_000, costMs, figure: { value: 3, of: 8 } });
const line = (reports: readonly SolveReport[], now = at(0), cases: readonly Focus[] = []) => {
  const choice = chooseWeek(reports, GOAL, now, null, cases);
  return choice && weekWords(weekFocus(choice, reports, GOAL, cases), GOAL, 'T perm').line;
};

describe('a week', () => {
  it('runs from Monday to Sunday', () => {
    expect(new Date(2026, 5, 1).getDay()).toBe(1);
    for (let day = 1; day <= 7; day++) expect(weekOf(new Date(2026, 5, day, 12))).toBe(MONDAY);
    expect(weekOf(new Date(2026, 4, 31, 12))).toBe(MONDAY - 1);
    expect(weekOf(new Date(2026, 5, 8, 12))).toBe(MONDAY + 1);
  });

  it('turns over in local time, when the app’s Monday begins', () => {
    expect(weekOf(new Date(2026, 5, 7, 23, 59))).toBe(MONDAY);
    // Still Sunday evening for whoever is up late: the app's days begin at four.
    expect(weekOf(new Date(2026, 5, 8, 3, 59))).toBe(MONDAY);
    expect(weekOf(new Date(2026, 5, 8, 4, 0))).toBe(MONDAY + 1);
    // The same moment written as the time it is elsewhere is the same week.
    expect(weekOf(new Date(2026, 5, 8, 4, 0).toISOString())).toBe(MONDAY + 1);
  });

  it('is seven days long all year, also when the clocks change', () => {
    let before = weekOf(new Date(2026, 0, 1, 12));
    for (let day = 2; day <= 400; day++) {
      const date = new Date(2026, 0, day, 12);
      expect(weekOf(date) - before, date.toDateString()).toBe(date.getDay() === 1 ? 1 : 0);
      before = weekOf(date);
    }
  });
});

describe('what a week is about', () => {
  it('is the one thing furthest over what the goal allows', () => {
    // Looking for the pairs: 12.8 seconds, and 7.2 allowed.
    expect(chooseWeek(usual(0), GOAL, at(0), null)).toEqual({ week: MONDAY, spot: 'finding' });
    expect(line(usual(0))).toBe('Pairs: 5.6 s of looking over your 40 s pace');
    expect(line(slowCross(0))).toBe('Cross: 9.2 s over your 40 s pace');
    expect(line(solves(0, 4, [1.5, 1.5, 1.5, 1.5], [6.5, 6.5, 6.5, 6.5], 5, 6))).toBe('Pairs: 12 s of turning over your 40 s pace');
  });

  it('says whether a last-layer step loses it looking or turning, where it’s clearly one of them', () => {
    // 7.2 seconds allowed: 2.4 to look and 4.8 to turn.
    expect(line(pll(0, 9, 5))).toBe('PLL: 6.6 s of looking over your 40 s pace');
    expect(line(pll(0, 2, 12))).toBe('PLL: 7.2 s of turning over your 40 s pace');
    expect(line(pll(0, 5.8, 8.2))).toBe('PLL: 6.8 s over your 40 s pace');
  });

  it('is a name and the one number that matters, for a row', () => {
    const row = (reports: SolveReport[]) => { const { name, figure } = weekWords(weekFocus(chooseWeek(reports, GOAL, at(0), null)!, reports, GOAL), GOAL); return `${name} | ${figure}`; };
    // The same seconds as the line that says all of it.
    expect(row(usual(0))).toBe('finding pairs | 5.6 s over');
    expect(row(slowCross(0))).toBe('the cross | 9.2 s over');
    expect(row(solves(0, 4, [1.5, 1.5, 1.5, 1.5], [6.5, 6.5, 6.5, 6.5], 5, 6))).toBe('turning pairs | 12 s over');
    expect(row(pll(0, 9, 5))).toBe('PLL, looking | 6.6 s over');
    expect(row(pll(0, 5.8, 8.2))).toBe('PLL | 6.8 s over');
  });

  it('is nothing with too few solves to tell', () => {
    expect(chooseWeek([], GOAL, at(0), null)).toBeNull();
    expect(chooseWeek(usual(0, 4), GOAL, at(0), null)).toBeNull();
    expect(chooseWeek(usual(0, 4), GOAL, at(0), null, [wrong('pll:T', 5_000)])).toBeNull();
    expect(chooseWeek(usual(0, 5), GOAL, at(0), null)).not.toBeNull();
  });

  it('is nothing when all of it is within the goal', () => {
    expect(chooseWeek(fast(0), GOAL, at(0), null)).toBeNull();
  });

  it('is a case that keeps going wrong, if that costs the most', () => {
    const slowPll = pll(0, 4, 7.2);
    // Four seconds over in PLL, and the T perm is most of that.
    expect(chooseWeek(slowPll, GOAL, at(0), null, [wrong('pll:T', 2_000), wrong('pll:Ja', 300)])).toEqual({ week: MONDAY, spot: 'pll', item: 'pll:T' });
    expect(line(slowPll, at(0), [wrong('pll:T', 2_000)])).toBe('T perm: wrong 3 of 8 times');
    expect(chooseWeek(slowPll, GOAL, at(0), null, [wrong('pll:T', 300)])).toEqual({ week: MONDAY, spot: 'pll' });
    // Finding the pairs loses 5.6 seconds: more than a case of another step does.
    expect(chooseWeek(usual(0), GOAL, at(0), null, [wrong('pll:T', 3_000)])).toEqual({ week: MONDAY, spot: 'finding' });
    expect(chooseWeek(usual(0), GOAL, at(0), null, [wrong('pll:T', 6_000)])).toEqual({ week: MONDAY, spot: 'pll', item: 'pll:T' });
    // And the only thing there is, with all the rest within the goal.
    expect(chooseWeek(fast(0), GOAL, at(0), null, [wrong('oll:27', 200)])).toEqual({ week: MONDAY, spot: 'oll', item: 'oll:27' });
    // Slow isn't wrong.
    expect(chooseWeek(fast(0), GOAL, at(0), null, [{ ...wrong('pll:T', 900), trouble: 'turning' }])).toBeNull();
  });
});

describe('a week’s focus, once chosen', () => {
  const monday = chooseWeek(usual(0), GOAL, at(0), null)!;

  it('stays put until Sunday, whatever later solves say', () => {
    const later = [...usual(0), ...slowCross(3, 25)];
    expect(chooseWeek(later, GOAL, at(3), null)).toEqual({ week: MONDAY, spot: 'cross' });
    for (const day of [0, 1, 3, 6]) expect(chooseWeek(later, GOAL, at(day, 30), monday)).toBe(monday);
    expect(chooseWeek(later, GOAL, new Date(2026, 5, 8, 3, 59), monday)).toBe(monday);
    // On Monday it's chosen anew.
    expect(chooseWeek(later, GOAL, at(7), monday)).toEqual({ week: MONDAY + 1, spot: 'cross' });
  });

  it('stays when it’s met before the week ends, and says so', () => {
    const friday = [...usual(0), ...fast(4)];
    expect(chooseWeek(friday, GOAL, at(4, 30), monday)).toBe(monday);
    const focus = weekFocus(monday, friday, GOAL);
    expect(focus).toMatchObject({ spot: 'finding', part: 'looking', isMet: true });
    expect(weekWords(focus, GOAL).line).toBe('Pairs: looking within your 40 s pace');
    // And a case, once it goes right again.
    const t = { week: MONDAY, spot: 'pll', item: 'pll:T' } as const;
    expect(weekFocus(t, friday, GOAL, [wrong('pll:T', 2_000)])).toMatchObject({ isMet: false, wrong: { value: 3, of: 8 } });
    expect(weekFocus(t, friday, GOAL, [{ ...wrong('pll:T', 400), trouble: 'turning' }])).toMatchObject({ isMet: true });
    expect(weekWords(weekFocus(t, friday, GOAL), GOAL, 'T perm').line).toBe('T perm: going right again');
  });

  it('is nothing the week after, if all is within the goal by then', () => {
    expect(chooseWeek([...usual(0), ...fast(4)], GOAL, at(7), monday)).toBeNull();
  });
});

describe('this week against the last', () => {
  const lastWeek = usual(-3);
  const words = (thisWeek: readonly SolveReport[]) => {
    const reports = [...lastWeek, ...thisWeek];
    const { change, better } = weekWords(weekFocus({ week: MONDAY, spot: 'finding' }, reports, GOAL), GOAL);
    return [change, better];
  };
  const finding = (day: number, first: number, count = 5) => solves(day, 7, [first, 3.4, 3, 2.2], [4, 4, 4, 4], 6.5, 8, count);

  it('says how much faster or slower the same thing is', () => {
    expect(words(finding(1, 3))).toEqual(['1.2 s faster than last week', true]);
    expect(words(finding(1, 4.9))).toEqual(['0.7 s slower than last week', false]);
    expect(words(finding(1, 4.25))).toEqual(['Same as last week', null]);
  });

  it('says nothing with too few solves in either week', () => {
    expect(words(finding(1, 3, 2))).toEqual(['', null]);
    expect(words([])).toEqual(['', null]);
    const { change } = weekWords(weekFocus({ week: MONDAY, spot: 'finding' }, finding(1, 3), GOAL), GOAL);
    expect(change).toBe('');
  });

  it('counts how often a case went right this week', () => {
    const met = (day: number, oks: boolean[]): SolveReport[] => oks.map((ok, i) => {
      const one = solve(i, day, 7, [4.2, 3.4, 3, 2.2], [4, 4, 4, 4], 6.5, 8);
      return { ...one, steps: one.steps.map((step) => (step.step === 'pll' ? { ...step, cases: [{ item: 'pll:T', ok, seeing: 2_000, turning: 6_000, turns: 14 }] } : step)) };
    });
    const t = { week: MONDAY, spot: 'pll', item: 'pll:T' } as const;
    const focus = weekFocus(t, [...met(-3, [false, false, true]), ...met(1, [true, true, false, true])], GOAL, [wrong('pll:T', 2_000)]);
    expect(focus).toMatchObject({ met: { wrong: 1, of: 4 }, thisWeek: 1 / 4, lastWeek: 2 / 3 });
    expect(weekWords(focus, GOAL, 'T perm')).toEqual({ line: 'T perm: wrong 3 of 8 times', name: 'T perm', figure: 'wrong 3 of 8', change: 'Right 3 of 4 times this week', better: true });
    expect(weekWords(weekFocus(t, met(-3, [false, false]), GOAL, [wrong('pll:T', 2_000)]), GOAL, 'T perm').change).toBe('');
  });
});

describe('practice in a week with a focus', () => {
  const plan = (more: Partial<SessionInput> = {}) => planSession({ minutes: 10, now: at(20), catalogue: CATALOGUE, attempts: [], reports: usual(19), goalMs: GOAL, ...more });
  const parts = (more: Partial<SessionInput> = {}) => plan(more).map(({ part, items, spot }) => [part, items.join(' '), spot ?? '']);
  const two = [...learned('pll:T', 1), ...learned('pll:Ja', 14)];

  it('starts with it, also when something else is further over by now', () => {
    // The cross is 9.2 seconds over, and looking for the pairs 5.6.
    const reports = slowCross(19);
    expect(parts({ reports, attempts: two })[0]).toEqual(['weak', 'cross:4', 'cross']);
    // The cross still gets its part of the time, after it.
    expect(parts({ reports, attempts: two, week: { spot: 'finding' } })).toEqual([
      ['weak', LOOK_AHEAD, 'finding'], ['weak', 'cross:4', 'cross'], ['new', 'pll:Jb', ''], ['review', 'pll:T', ''], ['solves', '', ''],
    ]);
    // A step that needs another case begins with that one: it's the week's own practice, and the weak points follow.
    expect(parts({ attempts: two })[0]).toEqual(['weak', 'cross:4', 'cross']);
    expect(parts({ attempts: two, week: { spot: 'pll' } }).slice(0, 2)).toEqual([['new', 'pll:Jb', ''], ['weak', 'cross:4', 'cross']]);
    expect(plan({ attempts: two, week: { spot: 'pll' } })[0].why).toBe('PLL takes you 8 seconds, so here’s Jb.');
  });

  it('never begins a perm that waits its turn on the way to full PLL', () => {
    // The week is about PLL, and Jb would be the new one. Where that one waits, it's the next that doesn't.
    expect(parts({ attempts: two, week: { spot: 'pll' } })[0]).toEqual(['new', 'pll:Jb', '']);
    expect(parts({ attempts: two, week: { spot: 'pll' }, held: new Set(['pll:Jb']) })[0]).toEqual(['new', 'pll:H', '']);
    // With every perm waiting, behind an easier algorithm that's learned first, the week brings no new perm at all.
    const none = plan({ attempts: two, week: { spot: 'pll' }, held: new Set(['pll:Jb', 'pll:H']) });
    expect(none.flatMap(({ part, items }) => (part === 'new' ? items : [])).filter((item) => item.startsWith('pll:'))).toEqual([]);
    expect(none.flatMap(({ items, focus = [] }) => [...items, ...focus.map(({ item }) => item)]).filter((item) => ['pll:Jb', 'pll:H'].includes(item))).toEqual([]);
  });

  it('comes before the cross, which a session begins with otherwise', () => {
    const stopping = usual(19).map((one) => ({ ...one, steps: one.steps.map((step) => (step.step === 'cross' ? { ...step, seeing: 4_000, turning: 3_000 } : step)) }));
    const weak = (more: Partial<SessionInput>) => parts({ reports: stopping, attempts: two, ...more }).filter(([part]) => part === 'weak').map(([, , spot]) => spot);
    expect(weak({})).toEqual(['cross', 'finding', 'finding']);
    expect(weak({ week: { spot: 'finding' } })).toEqual(['finding', 'finding', 'cross']);
    expect(plan({ reports: stopping, attempts: two })[0].why).toBe('You stop for 4 s in each cross.');
  });

  it('is the usual session once the focus is within the goal', () => {
    const reports = fast(19);
    expect(plan({ reports, attempts: two, week: { spot: 'finding' } })).toEqual(plan({ reports, attempts: two }));
  });

  it('drills the one case that keeps going wrong', () => {
    const bad = (day: number): Attempt => go('pll:T', day, 0, { source: 'solve', ok: false, turnMs: 20_000 });
    const attempts = [...two, go('pll:T', 15, 0, { source: 'solve' }), bad(16), bad(17), bad(18)];
    // Three wrong in a row, and it's no longer solid: it's learned again, and that comes first.
    expect(parts({ attempts })[0]).toEqual(['weak', 'cross:4', 'cross']);
    expect(parts({ attempts, week: { spot: 'pll', item: 'pll:T' } })).toEqual([
      ['new', 'pll:T', ''], ['weak', 'cross:4', 'cross'], ['weak', LOOK_AHEAD, 'finding'], ['weak', LOOK_PAIRS, 'finding'], ['solves', '', ''],
    ]);
    // Right again in practice, and still wrong in most solves: that one alone, before anything else.
    const first = (more: Attempt[]) => plan({ attempts: [...attempts, ...more], week: { spot: 'pll', item: 'pll:T' } }).map(({ part, items, spot, why }) => [part, items.join(' '), spot, why])[0];
    expect(first([go('pll:T', 19, 0), go('pll:T', 19, 1)])).toEqual(['weak', 'pll:T', 'pll', 'T went wrong 3 of the last 4 times.']);
    // Three in a row in practice, and it rests until a solve shows how it goes now.
    const held = [go('pll:T', 19, 0), go('pll:T', 19, 1), go('pll:T', 19, 2)];
    expect(first(held)).toEqual(['weak', 'cross:4', 'cross', 'Your cross takes 7 seconds.']);
    expect(plan({ attempts: [...attempts, ...held], week: { spot: 'pll', item: 'pll:T' } }).flatMap(({ part, items }) => (part === 'weak' ? items : []))).not.toContain('pll:T');
    expect(first([...held, go('pll:T', 19, 30, { source: 'solve', ok: false, turnMs: 20_000 })])).toEqual(['weak', 'pll:T', 'pll', 'T went wrong 4 of the last 5 times.']);
    // Without a week about it, it's a short go after the weak points that cost more.
    const usualWeek = plan({ attempts: [...attempts, go('pll:T', 19, 0), go('pll:T', 19, 1)] }).filter(({ part }) => part === 'weak');
    expect(usualWeek.map(({ spot }) => spot)).toEqual(['cross', 'finding', 'finding', 'pll']);
    expect(usualWeek.at(-1)).toMatchObject({ items: ['pll:T'], why: 'T went wrong 3 of the last 4 times.' });
    expect(usualWeek.at(-1)!.seconds).toBeLessThanOrEqual(100);
  });
});
