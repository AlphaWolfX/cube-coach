import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Store } from '../src/storage/store';
import {
  type Attempt, type SolveReport,
  PracticeLog, Race, firstTempo, fromSolves, gapText, isClean, learning, learningText, loadAims, missedBeats,
  nextTarget, nextTempo, pace, paceFor, paceText, pairStops, practiceDays, practiceDaysText,
  rival, saveAim, skillOf, skillsOf, tempoNow, weakSpots,
} from '../src/training';
import { parseTurns } from '../src/cube/state';
import { dayOf } from '../src/training/days';
import { type Grade, type Memory, recall, review } from '../src/training/fsrs';
import { remark } from '../src/training/say';
import { progressText } from '../src/training/targets';
import { CATALOGUE, at, go, learned, solve, usual } from './training-bench';

const [T] = CATALOGUE;

describe('memory', () => {
  it('matches the published FSRS-6 (values from ts-fsrs 5.4.2, no same-day reviews)', () => {
    const follow = (grades: Grade[], gaps: number[]) => {
      let memory: Memory | null = null;
      return grades.map((grade, i) => {
        memory = review(memory, grade, i ? gaps[i - 1] : 0);
        return [memory.stability, memory.difficulty].map((v) => v.toFixed(3)).join(' ');
      });
    };
    expect(follow(['good', 'good', 'good', 'again', 'good', 'good'], [3, 14, 57, 3, 8]))
      .toEqual(['2.307 2.118', '13.827 2.111', '56.957 2.104', '3.188 7.390', '8.081 7.378', '19.135 7.366']);
    expect(follow(['hard', 'hard', 'good', 'good'], [2, 4, 12])).toEqual(['1.293 5.112', '4.469 6.740', '11.845 6.729', '30.069 6.717']);
    expect(follow(['again', 'good', 'good', 'good'], [1, 3, 8])).toEqual(['0.212 6.413', '1.887 6.402', '7.638 6.391', '21.608 6.380']);
    expect(follow(['good', 'good', 'good', 'again'], [1, 2, 10])[3]).toBe('1.768 7.390');
  });

  it('expects 90% to be left when a review is due', () => {
    expect(recall({ stability: 12, difficulty: 5 }, 12)).toBeCloseTo(0.9, 10);
    expect(recall({ stability: 12, difficulty: 5 }, 0)).toBe(1);
  });
});

describe('days', () => {
  it('start at 4 in the morning', () => {
    const day = (...time: [number, number, number, number]) => dayOf(new Date(2026, ...time));
    expect(day(5, 2, 1, 30)).toBe(day(5, 1, 22, 0));
    expect(day(5, 2, 4, 0)).toBe(day(5, 1, 22, 0) + 1);
    expect(day(6, 1, 12, 0)).toBe(day(5, 30, 12, 0) + 1);
  });

  it('counts days without punishing a gap, and stays quiet when there are few', () => {
    const dates = [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13].flatMap((day) => [at(day), at(day, 5)]);
    expect(practiceDaysText(practiceDays(dates, at(13)))).toBe('11 of the last 14 days.');
    expect(practiceDaysText(practiceDays([at(0), at(13)], at(13)))).toBe('');
  });
});

describe('skill', () => {
  const skill = (attempts: Attempt[], goalMs = 45_000) => skillOf(T, attempts, goalMs);

  it('goes from new to learning to solid, by days', () => {
    expect(skill([])).toMatchObject({ state: 'new', due: null, goes: 0 });
    const all = learned('pll:T', 0);
    expect(skill(all.slice(0, 1))).toMatchObject({ state: 'new', goes: 1 });
    expect(skill(all.slice(0, 2))).toMatchObject({ state: 'learning', due: dayOf(at(1)), check: null });
    // Three good ones in a row, the first with its turns in view.
    expect(skill(all.slice(0, 3))).toMatchObject({ state: 'learning', due: dayOf(at(1)), check: 1 });
    expect(skill(all.slice(0, 4))).toMatchObject({ state: 'learning', due: dayOf(at(1)), check: 1 });
    expect(skill(all.slice(0, 5))).toMatchObject({ state: 'learning', due: dayOf(at(3)), check: 2 });
    // Good on days 0, 1 and 3 is remembered for 16 days.
    expect(skill(all)).toMatchObject({ state: 'known', due: dayOf(at(3 + 16)), learnedOn: dayOf(at(3)) });
  });

  it('asks the day after for one that went right with its turns in view, and counts nothing as known before that', () => {
    const seen = [0, 1, 2].map((minute) => go('pll:T', 0, minute, { mode: 'learn', helped: true }));
    expect(skill(seen.slice(0, 2))).toMatchObject({ state: 'new', due: null, check: null });
    expect(skill(seen)).toMatchObject({ state: 'learning', due: dayOf(at(1)), check: 1, memory: null });
    expect(skill([seen[0], { ...seen[1], slips: 1 }, seen[2]])).toMatchObject({ state: 'new', check: null });
    expect(skill([...seen, go('pll:T', 1)])).toMatchObject({ state: 'learning', due: dayOf(at(3)), check: 2 });
    expect(skill([...seen, go('pll:T', 1), go('pll:T', 3)])).toMatchObject({ state: 'known' });
    expect(skill([...seen, go('pll:T', 1, 0, { ok: false })])).toMatchObject({ state: 'learning', due: dayOf(at(2)), check: null });
  });

  it('starts over if a check goes wrong', () => {
    const all = learned('pll:T', 0).slice(0, 4);
    expect(skill([...all, go('pll:T', 1, 0, { ok: false })])).toMatchObject({ state: 'learning', due: dayOf(at(2)), check: null, slipped: true });
    const retry = [0, 1, 2].map((minute) => go('pll:T', 1, minute + 1));
    expect(skill([...all, go('pll:T', 1, 0, { ok: false }), ...retry])).toMatchObject({ state: 'learning', due: dayOf(at(2)), check: 1, slipped: false });
  });

  it('always comes back the next day until it’s solid', () => {
    const goes = [go('pll:T', 0, 0, { mode: 'learn', helped: true })];
    for (let day = 0; day < 30; day++) {
      goes.push(go('pll:T', day, 1, { ok: false }), go('pll:T', day, 2));
      expect(skill(goes)).toMatchObject({ state: 'learning', due: dayOf(at(day + 1)) });
    }
  });

  it('learns from someone who’s right every time but slow to start', () => {
    // Shown twice, then helped because recalling it took a while, then right alone.
    const first = [0, 1].map((minute) => go('pll:T', 0, minute, { mode: 'learn', helped: true }));
    const goes = [...first, go('pll:T', 0, 2, { mode: 'help', helped: true }), go('pll:T', 0, 3), go('pll:T', 0, 5)];
    expect(skill([...goes, go('pll:T', 1)])).toMatchObject({ state: 'learning', check: 2, due: dayOf(at(3)) });
    expect(skill([...goes, go('pll:T', 1), go('pll:T', 3)])).toMatchObject({ state: 'known' });
  });

  it('forgives one slip in a case the solver already knew, but not two days running', () => {
    const slip = [go('pll:T', 0, 0, { ok: false }), go('pll:T', 0, 1, { mode: 'help' }), go('pll:T', 0, 2)];
    expect(skill(slip)).toMatchObject({ state: 'forgotten', due: dayOf(at(1)) });
    expect(skill([...slip, go('pll:T', 1)])).toMatchObject({ state: 'known' });
    expect(skill([...slip, go('pll:T', 1, 0, { ok: false })])).toMatchObject({ state: 'learning' });
    // Never right alone: it wasn't known.
    expect(skill(slip.slice(0, 2))).toMatchObject({ state: 'learning' });
  });

  it('ignores a go from the future, so a wrong clock can’t hide a case', () => {
    const wrong = [...learned('pll:T', 0), go('pll:T', 365)];
    const now = (goes: Attempt[], day: number) => skillsOf(CATALOGUE, goes, 45_000, at(day)).get('pll:T')!;
    expect(now(wrong, 4)).toEqual(now(learned('pll:T', 0), 4));
    expect(now([...wrong, go('pll:T', 20, 0, { ok: false }), go('pll:T', 21, 0, { ok: false })], 21)).toMatchObject({ state: 'learning', due: dayOf(at(22)) });
  });

  it('comes out the same in any order, and from any time zone', () => {
    const goes = [...learned('pll:T', 0), go('pll:T', 19, 0, { ok: false }), ...learned('pll:Ja', 14)];
    const skills = (list: Attempt[]) => skillsOf(CATALOGUE, list, 45_000, at(20));
    expect(skills(goes.toReversed())).toEqual(skills(goes));
    // A go keeps the day it was made on. Nine hours later it's already tomorrow somewhere else.
    const here = goes.map((attempt) => ({ ...attempt, day: dayOf(attempt.at) }));
    const elsewhere = here.map((attempt) => ({ ...attempt, at: new Date(Date.parse(attempt.at) + 9 * 3_600_000).toISOString() }));
    expect(skills(elsewhere)).toEqual(skills(here));
    // Flying west can make a day come round again.
    const west = [go('pll:T', 5, 0, { day: 105 }), go('pll:T', 5, 1, { day: 104 }), go('pll:T', 5, 2, { day: 104 })];
    expect(skill(west)).toMatchObject({ state: 'known', lastDay: 105 });
  });

  it('believes a first try that’s right: it was known before', () => {
    expect(skill([go('pll:T', 0)])).toMatchObject({ state: 'known', due: dayOf(at(2)), learnedOn: null });
    expect(skill([go('pll:T', 0, 0, { helped: true })])).toMatchObject({ state: 'learning' });
    // Two algorithms where one would do is solving it, not knowing it.
    expect(skill([go('pll:T', 0, 0, { mistake: { kind: 'long', turns: 14 } })])).toMatchObject({ state: 'learning' });
  });

  it('tells knowing from luck in a solve', () => {
    const met = (day: number, more: Partial<Attempt> = {}) => go('pll:T', day, 0, { source: 'solve', seeMs: 1_500, turnMs: 5_000, turns: 14, ...more });
    const known = { state: 'known', hunch: false };
    // Once may have been luck, so it's checked. If they said so, it was the check.
    expect(skill([met(0)])).toMatchObject({ state: 'new', goes: 0, hunch: true });
    expect(skillOf(T, [met(0)], 45_000, true)).toMatchObject(known);
    expect(skill([met(0), met(0)])).toMatchObject({ state: 'new', hunch: true });
    expect(skill([met(0), met(3)])).toMatchObject({ ...known, goes: 2, learnedOn: null });
    expect(skill([met(0), met(1, { ok: false }), met(2)])).toMatchObject(known);
    expect(skill([met(0), met(1, { ok: false }), met(2, { ok: false })])).toMatchObject({ state: 'new', hunch: true });
    // Read from somewhere: a long look, or a stop after every turn.
    expect(skill([met(0, { seeMs: 12_000 }), met(1, { turnMs: 20_000 })])).toMatchObject({ state: 'new', hunch: true });
    expect(skill([met(0, { ok: false }), met(1, { ok: false })])).toMatchObject({ state: 'new', hunch: false });
    // The check goes right, or wrong.
    expect(skill([met(0), go('pll:T', 1)])).toMatchObject(known);
    expect(skill([met(0), go('pll:T', 1, 0, { ok: false })])).toMatchObject({ state: 'learning' });
    // What was learned here is known as soon as it's done in solves.
    expect(skill([go('pll:T', 0, 0, { ok: false }), met(1), met(1, { at: at(1, 30) })])).toMatchObject({ ...known, learnedOn: dayOf(at(1)) });
    // And it's forgotten there in the same way, but not by one slip.
    const sure = [met(0), met(1)];
    expect(skill([...sure, met(2, { ok: false }), met(3)])).toMatchObject(known);
    expect(skill([...sure, met(2, { ok: false }), met(3, { ok: false })])).toMatchObject({ state: 'learning' });
  });

  it('takes pairs as they come', () => {
    expect(skillOf({ id: 'f2l:a' }, [go('f2l:a', 0, 0, { source: 'solve' })])).toMatchObject({ state: 'known' });
  });

  it('calls it forgotten only when a first try goes wrong, never because time passed', () => {
    const all = learned('pll:T', 0);
    expect(skill([...all, go('pll:T', 200)]).state).toBe('known');
    const wrong = [...all, go('pll:T', 19, 0, { ok: false })];
    expect(skill([...wrong, go('pll:T', 19, 1), go('pll:T', 19, 2)])).toMatchObject({ state: 'forgotten', due: dayOf(at(20)) });
    expect(skill([...wrong, go('pll:T', 20)]).state).toBe('known');
  });

  it('lets only the first go of a day change when it comes back', () => {
    const once = skill([go('pll:T', 0), go('pll:T', 2)]);
    expect(skill([go('pll:T', 0), go('pll:T', 0, 1), go('pll:T', 2), go('pll:T', 2, 1, { ok: false })]).memory).toEqual(once.memory);
    // Seeing the turns first makes the next go no test at all.
    expect(skill([go('pll:T', 0), go('pll:T', 2, 0, { mode: 'learn', helped: true }), go('pll:T', 2, 1)]).due).toBe(dayOf(at(2)));
  });

  it('is slow over the target, but isn’t reviewed any sooner for it', () => {
    const quick = [0, 2, 16].map((day) => go('pll:T', day));
    const slow = quick.map((attempt) => ({ ...attempt, turnMs: 7_500 }));
    // PLL is 18% of a solve: 8.1 seconds of 45.
    expect(skill(quick).state).toBe('known');
    expect(skill(slow).state).toBe('slow');
    expect(skill(slow).due).toBe(skill(quick).due);
    expect(skillOf({ ...T, looks: 2 }, quick, 40_000).state).toBe('slow');
  });

  it('counts real solves, and trusts them for how long looking takes', () => {
    const solve = (day: number, ok: boolean): SolveReport => ({
      id: `${day}`, at: at(day), time: 48_000,
      steps: [{ step: 'pll', end: 48_000, seeing: 3_000, turning: 3_000, turns: 14, cases: [{ item: 'pll:T', ok, seeing: 3_000, turning: 3_000, turns: 14 }] }],
    });
    const drills = [0, 1, 2].map((day) => go('pll:T', day));
    expect(skill([...drills, ...fromSolves([solve(3, true), solve(4, true)])]).seeMs).toBe(1_500);
    expect(skill([...drills, ...fromSolves([solve(3, true), solve(4, true), solve(5, true)])]).seeMs).toBe(3_000);
    // Meeting a case before learning it isn't failing it.
    expect(skill(fromSolves([solve(0, false)]))).toMatchObject({ state: 'new', goes: 0 });
  });
});

describe('targets', () => {
  it('aims for the next 5 seconds, not the end of the road', () => {
    expect([50_300, 48_000, 45_900, 46_100, 21_500].map(nextTarget)).toEqual([45_000, 45_000, 40_000, 45_000, 20_000]);
  });

  it('finds the step that costs the most over its share', () => {
    expect(weakSpots(usual(0, 4), 45_000)).toEqual([]);
    const [first] = weakSpots(usual(0), 45_000);
    // Looking for pairs takes 12.8 seconds. A third of the pairs' 54% of 45 seconds is 8.1.
    expect(first).toMatchObject({ spot: 'finding', ms: 12_800, why: 'Finding the first pair costs you 4 seconds.' });
    expect(first.over).toBeCloseTo(4_700);
    const cross = Array.from({ length: 5 }, (_, i) => solve(i, 0, 11, [2, 2, 2, 2], [4, 4, 4, 4], 6, 8));
    expect(weakSpots(cross, 45_000)[0]).toMatchObject({ spot: 'cross', why: 'Your cross takes 11 seconds.' });
  });

  it('says how much better a step got, and nothing if it didn’t', () => {
    const [first] = weakSpots(usual(0), 45_000);
    expect(first.pair).toBe(0);
    expect(progressText(first, 5_000)).toBe('First pair: 4.2 seconds, was 5.0.');
    expect([progressText(first, 4_300), progressText(first, 3_900)]).toEqual(['', '']);
    const pairs = weakSpots(usual(0), 45_000).find(({ spot }) => spot === 'pairs')!;
    expect([progressText(pairs, 10), progressText(pairs, 9.4)]).toEqual(['Turns a pair: 9, was 10.', '']);
  });
});

describe('goals', () => {
  /** Six weeks of solves around 48 seconds, faster by `weekly` each week, always the same ones. */
  const weeks = (weekly: number, seed = 5) => {
    let x = seed;
    const random = () => (x = (x * 48_271) % 2_147_483_647) / 2_147_483_647;
    const spread = () => (random() + random() + random() - 1.5) * 0.26;
    return Array.from({ length: 42 * 5 }, (_, i) => ({ at: at(41 - Math.floor(i / 5), i % 5), time: 48_000 * Math.exp((weekly * Math.floor(i / 5)) / 7 + spread()) }));
  };

  it('gives a range of weeks only when solves are clearly getting faster', () => {
    const say = (solves: { at: string; time: number }[]) => paceText(pace(solves, 48_000, 45_000, at(41)), 48_000);
    // At 3% a week, 48 to 45 takes ln(48 / 45) / 0.03 = 2.2 weeks. The range should hold that most of the time.
    const ranges = Array.from({ length: 10 }, (_, i) => pace(weeks(0.03, 21 + i), 48_000, 45_000, at(41)))
      .flatMap((result) => (result.kind === 'gaining' && result.weeks ? [result.weeks] : []));
    expect(ranges.length).toBeGreaterThanOrEqual(9);
    expect(ranges.filter(([soon, late]) => soon <= 2.2 && late >= 2).length).toBeGreaterThanOrEqual(7);
    expect(say(weeks(0.03))).toMatch(/^(About \d|\d to \d+) weeks away\.$/);
    expect(say(weeks(-0.04))).toBe('A little slower lately.');
    expect(say(weeks(0.03).slice(0, 30))).toBe('');
    // Nothing changing is hardly ever taken for progress.
    const steady = Array.from({ length: 12 }, (_, i) => say(weeks(0, 11 + i)));
    expect(steady.filter((text) => text === 'Holding at 48.').length).toBeGreaterThanOrEqual(9);
  });

  it('counts what’s solid, and works out the rest from how fast cases were learned here', () => {
    const items = CATALOGUE.map(({ id }) => id);
    const say = (attempts: Attempt[]) => learningText(learning(items, skillsOf(CATALOGUE, attempts, 45_000, at(20)), at(20)));
    expect(say([go('pll:T', 0)])).toBe('1 of 5.');
    // The first took until day 9 and the second until day 17: about 7 days each, so 21 for the last three.
    expect(say([...learned('pll:T', 6), ...learned('pll:Ja', 14)])).toBe('2 of 5, about 3 weeks to go.');
  });
});

describe('racing', () => {
  const [best, fair] = [solve(1, 0, 6, [2, 2, 2, 2], [3, 3, 3, 3], 5, 7), solve(2, 1, 7, [3, 3, 3, 3], [3, 3, 3, 3], 5, 7)];
  const slow = Array.from({ length: 4 }, (_, i) => solve(3 + i, 2, 8, [4, 4, 4, 4], [4, 4, 4, 4], 6, 8));

  it('offers a solve that can be beaten, or the best', () => {
    expect(rival([best, fair, ...slow], 'fair')?.id).toBe('2');
    expect(rival([best, fair, ...slow], 'best')?.id).toBe('1');
    expect(rival([], 'fair')).toBeNull();
  });

  it('gives one number a step, counting each step only the first time', () => {
    const race = new Race(rival([fair], 'best')!);
    expect(gapText(race.reach(0, 7_500)!)).toBe('+0.5');
    expect(gapText(race.reach(1, 12_200)!)).toBe('−0.8');
    expect(race.reach(0, 13_000)).toBeNull();
    // Two pairs on one turn: both count, and the number is for the later one.
    expect(race.reach(3, 25_000)).toBe(0);
    expect(race.gaps).toEqual([500, -800, 6_000, 0]);
    expect(gapText(race.finish(42_960))).toBe('0.0');
  });
});

describe('look-ahead', () => {
  it('starts a little under the solver’s own pace', () => {
    expect(Math.round(firstTempo(34, 29_000))).toBe(63);
    // Faster only after a go without a stop. One stop is a slip, and more are too many.
    expect(nextTempo(60, 0)).toBeCloseTo(61.5);
    expect(nextTempo(60, 1)).toBe(60);
    expect(nextTempo(60, 2)).toBeCloseTo(54);
    expect([go('look:ahead', 0, 0, { bpm: 60, missed: 0 }), go('look:ahead', 0, 0, { bpm: 60, missed: 1 }), go('look:ahead', 0, 0, { bpm: 60, missed: 0, ok: false })].map(paceFor)).toEqual(['faster', 'same', 'slower']);
    expect(tempoNow([], 60, 'look:pairs')).toBe(60);
    // Every exercise has its own tempo, and one that went wrong gets slower, not faster.
    const goes = [go('look:first', 0, 0, { bpm: 80, missed: 0 }), go('look:pairs', 0, 1, { bpm: 60, missed: 0, ok: false })];
    expect(tempoNow(goes, 60, 'look:first')).toBeCloseTo(82);
    expect(tempoNow(goes, 60, 'look:pairs')).toBeCloseTo(54);
  });

  it('counts a stop, but not a half turn, a slice or turning the whole cube', () => {
    // At 60 a minute a stop is over 2.5 seconds.
    expect(missedBeats("R U R'", [0, 1_000, 2_000], 60)).toBe(0);
    expect(missedBeats("R U R'", [0, 2_400, 4_800], 60)).toBe(0);
    expect(missedBeats("R U R'", [0, 2_600, 5_200], 60)).toBe(2);
    // The wait is measured from the start of the turn before, not from its second half.
    expect(missedBeats("U U R", [0, 300, 2_600], 60)).toBe(1);
    expect(missedBeats("R L' U", [0, 80, 2_600], 60)).toBe(1);
  });

  it('says where each stop was: before a pair began, or in the middle of one', () => {
    // Two pairs of three turns each, and the second begins with the fourth turn.
    const turns = parseTurns("R U R' F' U' F");
    const at = (...gaps: number[]) => gaps.reduce<number[]>((times, gap) => [...times, times.at(-1)! + gap], [0]);
    expect(pairStops(turns, at(500, 500, 500, 500, 500), 60, [3])).toEqual([]);
    expect(pairStops(turns, at(500, 500, 3_100, 500, 500), 60, [3])).toEqual([{ pair: 1, between: true, ms: 3_100 }]);
    expect(pairStops(turns, at(500, 2_700, 500, 500, 4_000), 60, [3])).toEqual([{ pair: 0, between: false, ms: 2_700 }, { pair: 1, between: false, ms: 4_000 }]);
    // A faster pace forgives less.
    expect(pairStops(turns, at(500, 500, 1_600, 500, 500), 120, [3])).toMatchObject([{ pair: 1, between: true }]);
    // Two opposite sides are one turn when they're made together, and two with a stop between them.
    expect(pairStops(parseTurns("R U R' L' U' L"), at(500, 500, 3_100, 500, 500), 60, [3])).toEqual([{ pair: 1, between: true, ms: 3_100 }]);
    expect(pairStops(parseTurns("R U R' L' U' L"), at(500, 500, 100, 3_000, 500), 60, [3])).toEqual([{ pair: 1, between: false, ms: 3_100 }]);
  });
});

describe('what’s said after a go', () => {
  const facts = { again: false, angle: '' };
  const say = (more: Partial<Attempt>, earlier: Attempt[] = []) => remark(go('pll:T', 1, 0, more), earlier, facts);

  it('is usually nothing', () => {
    expect(say({})).toBe('');
    expect(say({ ok: false })).toBe('');
    expect(say({ mode: 'learn', helped: true, seeMs: 9_000 })).toBe('');
    expect(isClean(go('pll:T', 1, 0, { mode: 'learn', helped: true }))).toBe(false);
  });

  it('is one sentence about what stands out', () => {
    const pause = { step: 6, before: 'R2' };
    expect(say({ pause }, [go('pll:T', 0, 0, { pause })])).toBe('You stop before R2 each time.');
    expect(say({ turnMs: 1_900 }, [0, 1, 2, 3, 4].map((minute) => go('pll:T', 0, minute)))).toBe('Your fastest yet.');
  });

  it('leaves crosses, pairs and the beat to their own coaches', () => {
    for (const item of ['cross:4', 'f2l:a', 'look:pairs'] as const) expect(remark(go(item, 1, 0, { bpm: 60, missed: 5, mistake: { kind: 'long', turns: 4 } }), [], facts)).toBe('');
  });
});

describe('saving', () => {
  it('keeps one note for a block, saved after every go, and reads it back', async () => {
    const store = new Store('training-test');
    const log = await PracticeLog.open(store);
    const save = log.begin('weak', 'cross');
    expect(await store.notes('practice')).toEqual([]);
    await Promise.all([save(go('cross:3', 0, 0, { mode: 'blind' })), save(go('cross:3', 0, 1, { mode: 'blind' }))]);
    await log.begin('review')(go('pll:T', 1));
    expect(await store.notes('practice')).toHaveLength(2);

    const again = await PracticeLog.open(store);
    expect(again.attempts.map(({ item }) => item)).toEqual(['cross:3', 'cross:3', 'pll:T']);
    expect(again.spots).toEqual([{ spot: 'cross', at: at(0) }]);
    expect(again.secondsPerGo('cross')).toBeNull();
  });

  it('measures how long a go takes, leaving out breaks', async () => {
    const store = new Store('training-pace');
    const log = await PracticeLog.open(store);
    const save = log.begin('review');
    const start = Date.parse(at(0));
    for (let i = 0; i <= 12; i++) await save({ ...go('pll:T', 0), at: new Date(start + i * 18_000 + (i > 6 ? 600_000 : 0)).toISOString() });
    expect(log.secondsPerGo('pll')).toBe(18);
  });

  it('keeps one goal of each kind', async () => {
    const store = new Store('training-aims');
    await saveAim(store, { kind: 'average', ms: 30_000 });
    await saveAim(store, { kind: 'average', ms: 20_000 });
    await saveAim(store, { kind: 'learn', set: 'pll' });
    expect(await loadAims(store)).toEqual([{ kind: 'average', ms: 20_000 }, { kind: 'learn', set: 'pll' }]);
  });
});
