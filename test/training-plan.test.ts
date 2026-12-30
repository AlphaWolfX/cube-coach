import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { CORNER_SLOTS, SOLVED, applyTurn, applyTurns, formatTurns } from '../src/cube/state';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { Store } from '../src/storage/store';
import {
  type Attempt, type CatalogueItem, type ItemId, type NextTask, type SessionInput, type SolveReport, type StepReport,
  PracticeLog, Race, ask, blindCrosses, blindLevel, firstTempo, fromSolves, gapText, learning, learningText, loadAims, missedBeats,
  newCase, newItem, nextTarget, nextTempo, pace, paceText, placeText, planSession, practiceDays, practiceDaysText, questionText, reviews,
  rival, saveAim, skillOf, skillsOf, tasksFor, tempoNow, toTheBeat, turnsAhead, wayTo, weakSpots,
} from '../src/training';
import { dayOf } from '../src/training/days';
import { type Grade, type Memory, recall, review } from '../src/training/fsrs';
import { remark } from '../src/training/say';

const at = (day: number, minute = 0) => new Date(2026, 5, 1 + day, 18, minute).toISOString();
const go = (item: ItemId, day: number, minute = 0, more: Partial<Attempt> = {}): Attempt => ({
  item, at: at(day, minute), source: 'drill', mode: 'test', ok: true, helped: false,
  firstMs: 900, seeMs: 1_500, turnMs: 2_500, turns: 14, slips: 0, pauses: 0, ...more,
});
const T: CatalogueItem = { id: 'pll:T', name: 'T', share: 1 / 18 };
const CATALOGUE: CatalogueItem[] = [
  T, { id: 'pll:Ja', name: 'Ja', share: 1 / 18, twin: 'pll:Jb' }, { id: 'pll:Jb', name: 'Jb', share: 1 / 18, twin: 'pll:Ja' },
  { id: 'pll:H', name: 'H', share: 1 / 72 }, { id: 'oll:27', name: '27', share: 1 / 54 },
];
/** Learned properly: three in a row, then right on days 1 and 3 after it. */
const learned = (item: ItemId, day: number): Attempt[] => [
  go(item, day, 0, { mode: 'learn', helped: true }), go(item, day, 1), go(item, day, 2), go(item, day, 3), go(item, day + 1), go(item, day + 3),
];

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
    expect(skill(all.slice(0, 3))).toMatchObject({ state: 'learning', due: null, settling: false });
    expect(skill(all.slice(0, 4))).toMatchObject({ state: 'learning', due: dayOf(at(1)), settling: true });
    expect(skill(all.slice(0, 5))).toMatchObject({ state: 'learning', due: dayOf(at(3)) });
    // Good on days 0, 1 and 3 is remembered for 16 days.
    expect(skill(all)).toMatchObject({ state: 'known', due: dayOf(at(3 + 16)), learnedOn: dayOf(at(3)) });
  });

  it('starts over if a check goes wrong', () => {
    const all = learned('pll:T', 0).slice(0, 4);
    expect(skill([...all, go('pll:T', 1, 0, { ok: false })])).toMatchObject({ state: 'learning', due: null, settling: false });
    const retry = [0, 1, 2].map((minute) => go('pll:T', 1, minute + 1));
    expect(skill([...all, go('pll:T', 1, 0, { ok: false }), ...retry])).toMatchObject({ state: 'learning', due: dayOf(at(2)), settling: true });
  });

  it('believes a first try that’s right: it was known before', () => {
    expect(skill([go('pll:T', 0)])).toMatchObject({ state: 'known', due: dayOf(at(2)), learnedOn: null });
    expect(skill([go('pll:T', 0, 0, { source: 'solve' })])).toMatchObject({ state: 'known' });
    expect(skill([go('pll:T', 0, 0, { helped: true })])).toMatchObject({ state: 'learning' });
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

describe('the order of goes', () => {
  /** Runs a block with someone who gets the goes in `misses` wrong. */
  const play = (next: NextTask, misses: number[] = [], pausesIn: number[] = []) => {
    const done: Attempt[] = [];
    for (let i = 0; i < 30; i++) {
      const task = next(done);
      if (!task) break;
      done.push(go(task.item, 0, i, {
        mode: task.mode, bpm: task.bpm, missed: pausesIn.includes(i) ? 3 : 0, pauses: pausesIn.includes(i) ? 2 : 0,
        ok: !misses.includes(i), helped: task.mode === 'learn',
      }));
    }
    return done;
  };
  const text = (done: Attempt[]) => done.map(({ item, mode }) => `${item.slice(4)} ${mode}`).join(', ');

  it('introduces a new case: shown, then helped, then alone with a known one in between', () => {
    expect(text(play(newCase('pll:Jb', ['pll:T', 'pll:Ja'])))).toBe('Jb learn, Jb learn, Jb help, Jb test, T test, Jb test');
    expect(text(play(newCase('pll:Jb', [])))).toBe('Jb learn, Jb learn, Jb help, Jb test, Jb test');
    // A miss brings help back, and three in a row are needed again.
    expect(text(play(newCase('pll:Jb', ['pll:T']), [3]))).toBe('Jb learn, Jb learn, Jb help, Jb test, Jb help, Jb test, T test, Jb test');
    expect(text(play(newCase('pll:Jb', ['pll:T'], true)))).toBe('Jb help, Jb test, T test, Jb test');
  });

  it('stops a new case after eight goes, however it’s going', () => {
    const done = play(newCase('pll:Jb', ['pll:T']), Array.from({ length: 30 }, (_, i) => i));
    expect(done.filter(({ item }) => item === 'pll:Jb')).toHaveLength(8);
  });

  it('brings a missed review back after one other, once', () => {
    expect(text(play(reviews(['pll:T', 'pll:Ja', 'pll:H'])))).toBe('T test, Ja test, H test');
    expect(text(play(reviews(['pll:T', 'pll:Ja', 'pll:H']), [0]))).toBe('T test, T help, Ja test, T test, H test');
    expect(text(play(reviews(['pll:T']), [0, 2]))).toBe('T test, T help, T test');
  });

  it('makes blind crosses harder after four clean ones of five, and easier after four bad ones', () => {
    const levels = (done: Attempt[]) => done.map(({ item }) => item.slice(6)).join('');
    expect(levels(play(blindCrosses(9, [])))).toBe('333344445');
    expect(levels(play(blindCrosses(6, []), [], [1]))).toBe('333334');
    expect(levels(play(blindCrosses(6, []), [0, 1, 2, 3, 4]))).toBe('333332');
    expect(blindLevel(play(blindCrosses(4, [])))).toBe(4);
  });

  it('speeds the beat up while there are no stops, and slows it down after some', () => {
    const beats = play(toTheBeat('look:pairs', 4, 60), [], [2]).map(({ bpm }) => Math.round(bpm! * 10) / 10);
    expect(beats).toEqual([60, 61.5, 63, 56.7]);
  });
});

/** Steps of a made-up solve: the cross, looking and turning for each pair, OLL and PLL, in seconds. */
const solve = (id: number, day: number, cross: number, see: number[], turn: number[], oll: number, pll: number): SolveReport => {
  let end = 0;
  const step = (name: StepReport['step'], seeing: number, turning: number, turns: number): StepReport =>
    ({ step: name, end: Math.round((end += seeing + turning) * 1000), seeing: seeing * 1000, turning: turning * 1000, turns });
  const steps = [step('cross', 0, cross, 8), ...see.map((s, i) => step('pair', s, turn[i], 9)), step('oll', oll / 3, (oll * 2) / 3, 10), step('pll', pll / 3, (pll * 2) / 3, 14)];
  return { id: `${id}`, at: at(day, id), time: Math.round(end * 1000), steps };
};
const usual = (day: number, count = 5) => Array.from({ length: count }, (_, i) => solve(i, day, 7, [4.2, 3.4, 3, 2.2], [4, 4, 4, 4], 6.5, 8));

describe('targets', () => {
  it('aims for the next 5 seconds, not the end of the road', () => {
    expect([50_300, 48_000, 45_900, 46_100, 21_500].map(nextTarget)).toEqual([45_000, 45_000, 40_000, 45_000, 20_000]);
    expect(wayTo(20_000, 48_000, 50_000).next).toBe(45_000);
    expect(wayTo(20_000, 20_400, 50_000).next).toBe(20_000);
    expect(wayTo(25_000, Math.sqrt(50_000 * 25_000), 50_000).share).toBeCloseTo(0.5);
    expect([wayTo(20_000, 55_000, 50_000).share, wayTo(20_000, 19_000, 50_000).share]).toEqual([0, 1]);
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
});

describe('today’s session', () => {
  const plan = (more: Partial<SessionInput>) => planSession({
    minutes: 10, now: at(20), catalogue: CATALOGUE, attempts: [], reports: usual(19), goalMs: 45_000, ...more,
  });
  const short = (parts: ReturnType<typeof plan>) => parts.map(({ part, items, why }) => [part, items.join(' '), why]);

  it('puts reviews first, then the weak spot, one new case, and solves', () => {
    const attempts = [...learned('pll:T', 1), ...learned('pll:Ja', 14)];
    const parts = plan({ attempts });
    expect(short(parts)).toEqual([
      ['review', 'pll:T', 'Last seen 16 days ago.'],
      ['weak', 'look:pairs', 'Finding the first pair costs you 4 seconds.'],
      ['new', 'pll:Jb', 'Ja is solid, so here’s Jb.'],
      ['solves', '', ''],
    ]);
    expect(parts.reduce((sum, { seconds }) => sum + seconds, 0)).toBeGreaterThan(8 * 60);
    expect(parts.reduce((sum, { seconds }) => sum + seconds, 0)).toBeLessThanOrEqual(10.5 * 60);
  });

  it('fits the time there is', () => {
    const attempts = [...learned('pll:T', 1), ...learned('pll:Ja', 14)];
    expect(plan({ attempts, minutes: 3 }).map(({ part }) => part)).toEqual(['review', 'solves']);
    expect(plan({ attempts, minutes: 6 }).map(({ part }) => part)).toEqual(['review', 'weak', 'solves']);
    expect(plan({ attempts, minutes: 30 }).at(-1)!.goes).toBeGreaterThan(8);
  });

  it('starts nothing new until the last one is solid', () => {
    const learning = [...learned('pll:T', 14), ...learned('pll:Ja', 19).slice(0, 4)];
    expect(short(plan({ attempts: learning }))[0]).toEqual(['review', 'pll:Ja', 'Did Ja stick?']);
    expect(plan({ attempts: learning }).some(({ part }) => part === 'new')).toBe(false);
    // Not three in a row yet: carry on with it.
    const unfinished = [...learned('pll:T', 14), ...learned('pll:Ja', 19).slice(0, 2)];
    expect(short(plan({ attempts: unfinished })).find(([part]) => part === 'new')).toEqual(['new', 'pll:Ja', 'Ja isn’t solid yet.']);
    const forgot = [...learned('pll:T', 1), go('pll:T', 19, 0, { ok: false })];
    expect(short(plan({ attempts: forgot }))[0]).toEqual(['review', 'pll:T', 'T slipped last time.']);
    expect(plan({ attempts: forgot }).some(({ part }) => part === 'new')).toBe(false);
  });

  it('drops the new case if a review goes wrong on the way there', () => {
    const attempts = [...learned('pll:T', 1), ...learned('pll:Ja', 14)];
    const part = plan({ attempts }).find(({ part }) => part === 'new')!;
    const facts = (all: Attempt[]) => ({ now: at(20, 9), skills: skillsOf(CATALOGUE, all, 45_000), attempts: all, bpm: 60 });
    expect(tasksFor(part, facts([...attempts, go('pll:T', 20)]))([])).toEqual({ item: 'pll:Jb', mode: 'learn' });
    expect(tasksFor(part, facts([...attempts, go('pll:T', 20, 0, { ok: false })]))([])).toBeNull();
  });

  it('checks what the solver says they know, instead of teaching it', () => {
    const knows = new Set<ItemId>(['pll:T', 'oll:27']);
    const parts = plan({ knows });
    expect(short(parts)[0]).toEqual(['review', 'pll:T oll:27', 'A quick check of the ones you know.']);
    expect(parts.some(({ part }) => part === 'new')).toBe(false);
    const checked = [go('pll:T', 19), go('oll:27', 19)];
    expect(newItem(CATALOGUE, skillsOf(CATALOGUE, checked, 45_000), knows)).toEqual({ item: 'pll:Ja', why: 'Ja comes up once in 18 solves.' });
  });

  it('gives a slow case a second go', () => {
    const slow = learned('pll:T', 1).map((attempt) => ({ ...attempt, turnMs: 9_000 }));
    const [part] = plan({ attempts: slow });
    expect(part).toMatchObject({ part: 'review', items: ['pll:T'], goes: 2 });
    const next = tasksFor(part, { now: at(20), skills: skillsOf(CATALOGUE, slow, 45_000), attempts: slow, bpm: 60 });
    expect([next([]), next([go('pll:T', 20)]), next([go('pll:T', 20), go('pll:T', 20, 1)])]).toEqual([
      { item: 'pll:T', mode: 'test' }, { item: 'pll:T', mode: 'test' }, null,
    ]);
  });

  it('needs five solves before it says where the time goes', () => {
    expect(short(plan({ reports: usual(19, 2) })).at(-1)).toEqual(['solves', '', 'Five solves show where your time goes.']);
    expect(plan({ reports: [] }).some(({ part }) => part === 'weak')).toBe(false);
  });

  it('changes the weak spot after two days, unless nothing else comes close', () => {
    const spots = [18, 19].map((day) => ({ spot: 'finding' as const, at: at(day) }));
    expect(plan({ spots }).find(({ part }) => part === 'weak')).toMatchObject({ spot: 'finding' });
    const reports = Array.from({ length: 5 }, (_, i) => solve(i, 19, 9.2, [4.2, 3.4, 3, 2.2], [4, 4, 4, 4], 6.5, 8));
    expect(plan({ reports }).find(({ part }) => part === 'weak')).toMatchObject({ spot: 'finding' });
    expect(plan({ reports, spots })).toContainEqual(expect.objectContaining({ part: 'weak', spot: 'cross', items: ['cross:3'] }));
    expect(plan({ reports, spots: spots.slice(1) }).find(({ part }) => part === 'weak')).toMatchObject({ spot: 'finding' });
    const four = [16, 17, 18, 19].map((day) => ({ spot: 'finding' as const, at: at(day) }));
    expect(plan({ spots: four }).find(({ part }) => part === 'weak')).toMatchObject({ spot: 'cross' });
  });

  it('welcomes a solver back with something that goes well, and no words', () => {
    const attempts = [...learned('pll:T', 0), go('pll:T', 19), ...learned('pll:Ja', 14)];
    const [first] = plan({ attempts, now: at(36) });
    expect(first).toMatchObject({ part: 'review', why: '' });
    expect(first.items[0]).toBe('pll:T');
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
    const say = (solves: { at: string; time: number }[]) => paceText(pace(solves, 48_000, 45_000, at(41)), 48_000, 45_000);
    // At 3% a week, 48 to 45 takes ln(48 / 45) / 0.03 = 2.2 weeks. The range should hold that most of the time.
    const ranges = Array.from({ length: 10 }, (_, i) => pace(weeks(0.03, 21 + i), 48_000, 45_000, at(41)))
      .flatMap((result) => (result.kind === 'gaining' && result.weeks ? [result.weeks] : []));
    expect(ranges.length).toBeGreaterThanOrEqual(9);
    expect(ranges.filter(([soon, late]) => soon <= 2.2 && late >= 2).length).toBeGreaterThanOrEqual(7);
    expect(say(weeks(0.03))).toMatch(/^(About \d|\d to \d+) weeks to 45\.$/);
    expect(say(weeks(-0.04))).toBe('A little slower lately.');
    expect(say(weeks(0.03).slice(0, 30))).toBe('');
    // Nothing changing is hardly ever taken for progress.
    const steady = Array.from({ length: 12 }, (_, i) => say(weeks(0, 11 + i)));
    expect(steady.filter((text) => text === 'Holding at 48.').length).toBeGreaterThanOrEqual(9);
  });

  it('counts what’s solid, and works out the rest from how fast cases were learned here', () => {
    const items = CATALOGUE.map(({ id }) => id);
    const say = (attempts: Attempt[]) => learningText(learning(items, skillsOf(CATALOGUE, attempts, 45_000), at(20)));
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
    expect(nextTempo(60, 1)).toBeCloseTo(61.5);
    expect(nextTempo(60, 2)).toBeCloseTo(54);
    expect(tempoNow([], 60)).toBe(60);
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

  it('asks where a piece will be, and the cube agrees', () => {
    const state = algTurns("L' U' L U R U' R'", SOLVING_HOLD).reduce(applyTurn, SOLVED);
    const turns = formatTurns(algTurns("R U R' U'", SOLVING_HOLD));
    const corner = { type: 'corner' as const, home: 0 };
    const question = ask(state, turns, [corner], 3, () => 0)!;
    expect(questionText(question)).toBe("After R U R', where’s the red-green corner?");
    expect(placeText(corner, question.answer)).toBe('Front left, on top');
    expect(new Set(question.options).size).toBe(3);
    expect(question.options).toContain(question.answer);
    // The piece really is there: its three colours are at that corner after the turns.
    const after = applyTurns(state, formatTurns(question.turns));
    expect(CORNER_SLOTS[question.answer].map((i) => after[i]).sort()).toEqual(['F', 'R', 'U']);
    expect(ask(state, turns, [{ type: 'edge', home: 9 }], 1, () => 0)).toBeNull();
  });

  it('looks further ahead as answers come right', () => {
    expect(turnsAhead([true, true, true, true])).toBe(5);
    expect(turnsAhead([true, true, false])).toBe(3);
    expect(turnsAhead([false, false, false, false])).toBe(1);
  });
});

describe('what’s said after a go', () => {
  const facts = { again: false, angle: '' };
  const say = (more: Partial<Attempt>, earlier: Attempt[] = []) => remark(go('pll:T', 1, 0, more), earlier, facts);

  it('is usually nothing', () => {
    expect(say({})).toBe('');
    expect(say({ ok: false })).toBe('');
    expect(say({ mode: 'learn', helped: true, seeMs: 9_000 })).toBe('');
  });

  it('is one sentence about what stands out', () => {
    expect(say({ seeMs: 5_100, turnMs: 2_200 })).toBe('5.1 to see it, 2.2 to turn it.');
    expect(say({ seeMs: 5_100, turnMs: 2_200 }, [go('pll:T', 0, 0, { seeMs: 5_000, turnMs: 2_000 })])).toBe('');
    const pause = { step: 6, before: 'R2' };
    expect(say({ pause }, [go('pll:T', 0, 0, { pause })])).toBe('You stop before R2 each time.');
    expect(say({ turnMs: 1_900 }, [0, 1, 2, 3, 4].map((minute) => go('pll:T', 0, minute)))).toBe('Your fastest yet: 3.4.');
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
