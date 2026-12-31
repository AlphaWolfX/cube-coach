import { describe, expect, it } from 'vitest';
import {
  type Attempt, type ItemId, type NextTask, type SessionInput, type SessionPart, type SolveReport, type Spot,
  LOOK_AHEAD, LOOK_PAIRS, crossLevel, crosses, howTo, mixed, newCase, newItem, planSession, reviews,
  skillsOf, tasksFor, toTheBeat, weakCases,
} from '../src/training';
import { CATALOGUE, at, go, learned, solve, usual } from './training-bench';

/** Runs a block with someone who gets the goes in `misses` wrong. */
const play = (next: NextTask, misses: readonly number[] = [], more: (i: number) => Partial<Attempt> = () => ({})) => {
  const done: Attempt[] = [];
  for (let i = 0; i < 30; i++) {
    const task = next(done);
    if (!task) break;
    done.push(go(task.item, 0, i, { mode: task.mode, bpm: task.bpm, ok: !misses.includes(i), helped: task.mode === 'learn', turns: 4, ...more(i) }));
  }
  return done;
};
const text = (done: readonly Attempt[]) => done.map(({ item, mode }) => `${item.slice(4)} ${mode}`).join(', ');

describe('the order of goes', () => {
  it('keeps the turns of a new case in view until it’s gone right three times in a row', () => {
    expect(text(play(newCase('pll:Jb')))).toBe('Jb learn, Jb learn, Jb learn');
    expect(text(play(newCase('pll:Jb'), [1]))).toBe('Jb learn, Jb learn, Jb learn, Jb learn, Jb learn');
    // A wrong turn on the way counts as well.
    expect(play(newCase('pll:Jb'), [], (i) => (i === 1 ? { slips: 1 } : {}))).toHaveLength(5);
    // Whoever puts them away does it alone from then on.
    expect(play(newCase('pll:Jb'), [], (i) => (i ? { mode: 'test', helped: false } : {}))).toHaveLength(3);
  });

  it('stops a new case after eight goes, however it’s going, and when it’s skipped', () => {
    expect(play(newCase('pll:Jb'), Array.from({ length: 30 }, (_, i) => i))).toHaveLength(8);
    expect(play(newCase('pll:Jb', 2))).toHaveLength(2);
    const next = newCase('pll:Jb');
    expect(next([])).toEqual({ item: 'pll:Jb', mode: 'learn' });
    expect(next([], { item: 'pll:Jb', mode: 'learn' })).toBeNull();
    expect(next([])).toBeNull();
  });

  it('brings a missed review back after one other, once', () => {
    expect(text(play(reviews(['pll:T', 'pll:Ja', 'pll:H'])))).toBe('T test, Ja test, H test');
    expect(text(play(reviews(['pll:T', 'pll:Ja', 'pll:H']), [0]))).toBe('T test, T learn, Ja test, T test, H test');
    expect(text(play(reviews(['pll:T']), [0, 2]))).toBe('T test, T learn, T test');
    // With two algorithms it was solved, but not known.
    expect(text(play(reviews(['pll:T']), [], (i) => (i ? {} : { mistake: { kind: 'long', turns: 14 } })))).toBe('T test, T learn, T test');
  });

  it('goes over cases for as long as someone likes, never the same one twice in a row', () => {
    const items: ItemId[] = ['pll:T', 'pll:Ja', 'pll:H'];
    let x = 3;
    const done = play(mixed(items, () => (x = (x * 48_271) % 2_147_483_647) / 2_147_483_647)).map(({ item }) => item);
    expect(done).toHaveLength(30);
    for (let i = 0; i < 30; i += 3) expect(done.slice(i, i + 3).sort()).toEqual([...items].sort());
    expect(done.filter((item, i) => item === done[i - 1])).toEqual([]);
    expect(new Set(Array.from({ length: 10 }, (_, i) => done.slice(i * 3, i * 3 + 3).join())).size).toBeGreaterThan(1);
    // A miss is shown and comes back, as in any review.
    expect(text(play(mixed(['pll:T']), [0])).startsWith('T test, T learn, T test')).toBe(true);
    expect(mixed([])([])).toBeNull();
  });

  it('makes a cross blind after three good ones, longer after three more, and goes back after three bad ones', () => {
    const goes = (item: ItemId, mode: 'test' | 'blind', ...turns: number[]) => turns.map((n, i) => go(item, 0, i, { mode, turns: n }));
    const after = (...done: Attempt[][]) => {
      const { turns, blind } = crossLevel(done.flat());
      return `${turns}${blind ? ' blind' : ''}`;
    };
    expect(after()).toBe('4');
    expect(after(goes('cross:4', 'test', 4, 5))).toBe('4');
    expect(after(goes('cross:4', 'test', 4, 5, 4))).toBe('4 blind');
    expect(after(goes('cross:4', 'test', 4, 6, 4))).toBe('4');
    expect(after(goes('cross:4', 'test', 6, 7, 8))).toBe('3');
    expect(after(goes('cross:4', 'test', 4, 4, 4), goes('cross:4', 'blind', 4, 4))).toBe('4 blind');
    expect(after(goes('cross:4', 'blind', 4, 4, 5))).toBe('5');
    expect(after(goes('cross:4', 'blind', 8, 8, 8))).toBe('4');
    // One they chose themselves is where it goes on from.
    expect(after(goes('cross:4', 'test', 4, 4), goes('cross:6', 'test', 6))).toBe('6');
    expect(after(goes('cross:2', 'test', 5, 5, 5))).toBe('2');
    expect(after(goes('cross:7', 'blind', 7, 7, 7))).toBe('7 blind');
    expect(after(goes('cross:4', 'test', 4, 4, 4).map((one) => ({ ...one, helped: true })))).toBe('3');
  });

  it('asks more often for the cases that cost more time, and never for the same one twice in a row', () => {
    const cases = Array.from({ length: 8 }, (_, i) => ({ id: `f2l:${i}` as ItemId, name: String(i), share: 0.1 }));
    const slow = go('f2l:1', 0, 0, { seeMs: 9_000, turnMs: 6_000 });
    const quick = go('f2l:0', 0, 1, { seeMs: 300, turnMs: 900 });
    const attempts = [quick, slow, quick, slow, quick, slow];
    let x = 7;
    const random = () => (x = (x * 48_271) % 2_147_483_647) / 2_147_483_647;
    const next = weakCases('f2l', { catalogue: cases, skills: () => skillsOf(cases, attempts, 40_000, at(1)), goalMs: 40_000, random });
    const asked = Array.from({ length: 200 }, () => next([])!.item);
    const times = (item: string) => asked.filter((one) => one === item).length;
    expect(asked.some((item, i) => item === asked[i + 1])).toBe(false);
    expect(times('f2l:1')).toBeGreaterThan(times('f2l:0') * 3);
    // New ones come a few at a time.
    expect(times('f2l:2')).toBeGreaterThan(0);
    expect(times('f2l:5')).toBe(0);
  });

  it('gives crosses that follow how they go, from where the last ones ended', () => {
    const goes = (done: Attempt[]) => done.map(({ item, mode }) => `${item.slice(6)}${mode === 'blind' ? 'b' : ''}`).join(' ');
    const planned = () => ({ turns: 4 });
    expect(goes(play(crosses(7, []), [], planned))).toBe('4 4 4 4b 4b 4b 5');
    expect(goes(play(crosses(2, [go('cross:6', 0, 0, { mode: 'blind', turns: 6 })]), [], planned))).toBe('6b 6b');
  });

  it('gets to the end by skipping, too', () => {
    for (const next of [crosses(3, []), toTheBeat(LOOK_PAIRS, 3, 60), reviews(['pll:T', 'pll:Ja', 'pll:H'])]) {
      let task = next([]);
      let skips = 0;
      while (task) {
        task = next([], task);
        skips++;
      }
      expect(skips).toBe(3);
    }
  });

  it('speeds the beat up while there are no stops, and slows it down after some', () => {
    const beats = play(toTheBeat(LOOK_PAIRS, 4, 60), [], (i) => ({ missed: i === 2 ? 3 : 0 })).map(({ bpm }) => Math.round(bpm! * 10) / 10);
    expect(beats).toEqual([60, 61.5, 63, 56.7]);
    // Only a go without any stop is too easy: after one, the pace stays.
    const steady = play(toTheBeat(LOOK_AHEAD, 4, 60), [], (i) => ({ missed: i === 1 ? 0 : 1 })).map(({ bpm }) => Math.round(bpm! * 10) / 10);
    expect(steady).toEqual([60, 60, 61.5, 61.5]);
  });

  it('gives looking ahead a pace in a session, too', () => {
    const part = { part: 'weak', items: [LOOK_AHEAD], goes: 2, seconds: 110, why: '' } as const;
    expect(play(tasksFor(part, facts([]))).map(({ item, mode, bpm }) => [item, mode, Math.round(bpm! * 10) / 10])).toEqual([[LOOK_AHEAD, 'test', 60], [LOOK_AHEAD, 'test', 61.5]]);
  });
});

const plan = (more: Partial<SessionInput> = {}) => planSession({
  minutes: 10, now: at(20), catalogue: CATALOGUE, attempts: [], reports: usual(19), goalMs: 40_000, ...more,
});
const seconds = (parts: readonly SessionPart[]) => parts.reduce((sum, part) => sum + part.seconds, 0);
const find = (parts: readonly SessionPart[], name: SessionPart['part']) => parts.find(({ part }) => part === name);
const spots = (...list: readonly (readonly [Spot, number])[]) => list.map(([spot, day]) => ({ spot, at: at(day) }));
const facts = (attempts: readonly Attempt[], day = 20) => ({ now: at(day, 9), skills: skillsOf(CATALOGUE, attempts, 45_000, at(day, 9)), attempts, bpm: 60 });

describe('today’s session', () => {
  const two = [...learned('pll:T', 1), ...learned('pll:Ja', 14)];

  it('begins with the weak points, adds one new case, goes over what’s due, and ends with solves', () => {
    expect(plan({ attempts: two }).map(({ part, items, goes, why }) => [part, items.join(' '), goes, why])).toEqual([
      ['weak', 'cross:4', 3, 'Your cross takes 7 seconds.'],
      ['weak', LOOK_AHEAD, 2, 'Finding the first pair costs you 4 seconds.'],
      ['weak', LOOK_PAIRS, 3, ''],
      ['new', 'pll:Jb', 8, 'Ja is solid, so here’s Jb.'],
      ['review', 'pll:T', 1, 'Last seen 16 days ago.'],
      ['solves', '', 1, ''],
    ]);
  });

  it('shares the time for weak points out by what each costs', () => {
    const weak = (more: Partial<SessionInput> = {}) => plan({ attempts: two, ...more }).filter(({ part }) => part === 'weak');
    const time = (parts: readonly SessionPart[], spot: Spot) => seconds(parts.filter((part) => part.spot === spot));
    // Looking for the pairs is 5.6 seconds over and the cross 2.2: about five parts in seven and two.
    const parts = weak();
    expect(parts.map(({ spot, overMs }) => [spot, overMs && Math.round(overMs)])).toEqual([['cross', 2_200], ['finding', 5_600], ['finding', undefined]]);
    expect(time(parts, 'finding')).toBeGreaterThan(1.8 * time(parts, 'cross'));
    // Together they take two thirds of the session at most, and each no more than four minutes however long that is.
    expect(seconds(parts)).toBeLessThanOrEqual(400);
    const long = weak({ minutes: 40 });
    expect(time(long, 'finding')).toBeLessThanOrEqual(240);
    expect(time(long, 'cross')).toBeLessThanOrEqual(240);
    // The other way round, the cross gets the most.
    const crossy = weak({ reports: Array.from({ length: 5 }, (_, i) => solve(i, 19, 11, [3, 2.5, 2, 2], [4, 4, 4, 4], 6.5, 8)) });
    expect(time(crossy, 'cross')).toBeGreaterThan(1.8 * time(crossy, 'finding'));
  });

  it('leaves alone what is hardly over, and gives little time to what is only a little', () => {
    const reports = (cross: number) => Array.from({ length: 5 }, (_, i) => solve(i, 19, cross, [2.4, 1.8, 1.6, 1.4], [3.6, 3.6, 3.6, 3.6], 6.4, 7.2));
    // 4% over what the cross may take could be chance.
    expect(find(plan({ reports: reports(5) }), 'weak')).toBeUndefined();
    // 8% over is worth a minute and a half, and no more.
    const slight = plan({ reports: reports(5.2), minutes: 20 }).filter(({ part }) => part === 'weak');
    expect(slight).toMatchObject([{ spot: 'cross' }]);
    expect(seconds(slight)).toBeLessThanOrEqual(90);
    expect(seconds(plan({ reports: reports(7), minutes: 20 }).filter(({ part }) => part === 'weak'))).toBeGreaterThan(200);
  });

  it('never takes longer than asked, however short', () => {
    for (let minutes = 2; minutes <= 30; minutes++) {
      for (const attempts of [[], two, learned('pll:T', 17)]) {
        const parts = plan({ minutes, attempts });
        expect(seconds(parts), `${minutes} minutes`).toBeLessThanOrEqual(minutes * 60);
        expect(parts.at(-1)!.part).toBe('solves');
      }
    }
  });

  it('gets to a new case in three minutes where nothing is weak, and asks for it the day after', () => {
    const first = find(plan({ minutes: 3, reports: [] }), 'new')!;
    expect(first).toMatchObject({ items: ['pll:T'], goes: 4 });
    const goes = play(tasksFor(first, facts([])));
    expect(text(goes)).toBe('T learn, T learn, T learn');
    // Whether it stuck is seen the next day.
    expect(find(plan({ minutes: 3, reports: [], attempts: goes, now: at(1) }), 'review')!.items).toContain('pll:T');
    expect(find(plan({ minutes: 3, reports: [], attempts: goes.slice(0, 2), now: at(1) }), 'new')).toMatchObject({ items: ['pll:T'], why: 'T isn’t solid yet.' });
  });

  it('brings a case that isn’t solid back every day, even when there’s little time', () => {
    const others = Array.from({ length: 12 }, (_, i) => ({ id: `oll:${40 + i}` as ItemId, name: `${40 + i}`, share: 1 / 30 }));
    const catalogue = [...CATALOGUE, ...others];
    // Known for long, and all due sooner or later: plenty to do besides.
    const attempts = [...others.flatMap(({ id }) => [go(id, 0), go(id, 2)]), go('pll:H', 18, 0, { mode: 'learn', helped: true }), go('pll:H', 18, 1, { ok: false })];
    for (const minutes of [3, 5, 8, 10]) {
      for (let day = 19; day < 80; day++) {
        const items = plan({ minutes, catalogue, attempts, now: at(day) }).flatMap((part) => part.items);
        expect(items, `day ${day}, ${minutes} minutes`).toContain('pll:H');
      }
    }
  });

  it('never lets something new push the weak point out: where there isn’t room for both, the new one waits', () => {
    const known = [...two, go('pll:T', 19)];
    const names = (more: Partial<SessionInput>) => plan({ attempts: known, ...more }).map(({ part }) => part);
    for (const minutes of [3, 4, 5, 6]) expect(names({ minutes }).filter((part) => part !== 'weak'), `${minutes} minutes`).toEqual(['solves']);
    for (const minutes of [7, 8, 10, 15, 30]) expect(names({ minutes }).filter((part) => part !== 'review'), `${minutes} minutes`).toEqual([...names({ minutes }).filter((part) => part === 'weak'), 'new', 'solves']);
    // However long the session, the new one is planned for a quarter of the practice at most.
    for (let minutes = 3; minutes <= 30; minutes++) {
      const parts = plan({ attempts: known, minutes });
      const [weak, fresh] = [seconds(parts.filter(({ part }) => part === 'weak')), seconds(parts.filter(({ part }) => part === 'new'))];
      expect(weak, `${minutes} minutes`).toBeGreaterThanOrEqual(minutes > 3 ? 90 : 55);
      expect(fresh, `${minutes} minutes`).toBeLessThanOrEqual(weak / 2);
    }
    // One that was begun and has to wait is at least gone over, so that it isn't lost.
    const started = [...known, go('pll:Jb', 19, 0, { mode: 'learn', helped: true }), go('pll:Jb', 19, 1, { ok: false })];
    expect(plan({ minutes: 4, attempts: started })).toMatchObject([{ part: 'weak' }, { part: 'review', items: expect.arrayContaining(['pll:Jb']) }, { part: 'solves' }]);
    // With nothing weak there's all the room it needs.
    expect(names({ minutes: 4, reports: [] })).toEqual(['new', 'solves']);
  });

  it('starts nothing new while something else is shaky', () => {
    const parts = plan({ attempts: [...learned('pll:T', 14), ...learned('pll:Ja', 19).slice(0, 4)] });
    const settling = find(parts, 'review')!;
    // The sentence would give the case away if it came alone, so a known one comes with it.
    expect(settling).toMatchObject({ why: 'Did yesterday’s new one stick?' });
    expect(settling.items.toSorted()).toEqual(['pll:Ja', 'pll:T']);
    expect(find(parts, 'new')).toBeUndefined();
    // Not three in a row yet: carry on with it.
    const unfinished = [...learned('pll:T', 14), ...learned('pll:Ja', 19).slice(0, 2)];
    expect(find(plan({ attempts: unfinished }), 'new')).toMatchObject({ items: ['pll:Ja'], why: 'Ja isn’t solid yet.' });
    // The mirror image of one that slipped has to wait, but others don't.
    const slipped = [...learned('pll:Ja', 1), go('pll:Ja', 19, 0, { ok: false })];
    expect(find(plan({ attempts: slipped }), 'new')).toMatchObject({ items: ['pll:T'] });
    expect(find(plan({ attempts: [...slipped, ...learned('pll:T', 14)] }), 'new')).toMatchObject({ items: ['pll:H'] });
  });

  it('never says which case is coming in a review', () => {
    const all = CATALOGUE.flatMap(({ id }, i) => learned(id, i));
    const whys = new Set<string>();
    for (let day = 8; day < 60; day++) {
      const review = find(plan({ attempts: [...all, go('pll:H', day - 1, 0, { ok: day % 3 > 0 })], now: at(day) }), 'review');
      if (review) whys.add(review.why);
    }
    expect(whys).toContain('One of these slipped last time.');
    // A number of days is no name.
    for (const why of whys) for (const { name } of CATALOGUE) expect(why.replace(/\d+ days/, '').split(/[^\w]/)).not.toContain(name);
  });

  it('keeps its promise of a new case when a review goes wrong first', () => {
    const attempts = [...two, go('pll:T', 20, 0, { ok: false })];
    const part = find(plan({ attempts: two }), 'new')!;
    expect(tasksFor(part, facts(attempts))([])).toEqual({ item: 'pll:Jb', mode: 'learn' });
    expect(find(plan({ attempts, spent: 1, done: ['review'] }), 'new')).toMatchObject({ items: ['pll:Jb'] });
  });

  it('checks what the solver says they know, instead of teaching it', () => {
    const knows = new Set<ItemId>(['pll:T', 'oll:27']);
    const parts = plan({ knows });
    expect(find(parts, 'review')).toMatchObject({ items: ['oll:27', 'pll:T'], why: 'A quick check of the ones you know.' });
    expect(find(parts, 'new')).toBeUndefined();
    // OLLs still to be checked are no reason to hold back a PLL.
    const next = (checked: Attempt[]) => newItem(CATALOGUE, skillsOf(CATALOGUE, checked, 45_000, at(20)), knows);
    expect(next([])).toBeNull();
    expect(next([go('pll:T', 19)])).toEqual({ item: 'pll:Ja', name: 'Ja', why: 'Ja comes up once in 18 solves.' });
  });

  it('gives a slow case a second go', () => {
    const attempts = [...learned('pll:T', 1).map((attempt) => ({ ...attempt, turnMs: 9_000 })), go('pll:H', 19)];
    const part = find(plan({ attempts }), 'review')!;
    expect(part).toMatchObject({ items: ['pll:T', 'pll:T'], goes: 2, seconds: 40 });
    expect(text(play(tasksFor(part, facts(attempts))))).toBe('T test, T test');
  });

  it('says what solves are for only when that comes true today', () => {
    const why = (more: Partial<SessionInput>) => plan(more).at(-1)!.why;
    expect(why({ reports: usual(19, 2) })).toBe('Three more solves show where your time goes.');
    expect(why({ reports: usual(19, 4) })).toBe('One more solve shows where your time goes.');
    expect(why({ reports: [], minutes: 20 })).toBe('Five solves show where your time goes.');
    expect(why({ reports: [], minutes: 5 })).toBe('');
    expect(find(plan({ reports: [] }), 'weak')).toBeUndefined();
  });

  it('works on the two that cost the most, the cross first, unless nothing else comes close', () => {
    const weak = (more: Partial<SessionInput>) => [...new Set(plan(more).filter(({ part }) => part === 'weak').map(({ spot }) => spot))];
    const crossFirst = (cross: number) => Array.from({ length: 5 }, (_, i) => solve(i, 19, cross, [3, 2.5, 2, 2], [4, 4, 4, 4], 6.5, 8));
    const after = (cross: number, ...earlier: (readonly [Spot, number])[]) => weak({ reports: crossFirst(cross), spots: spots(...earlier) });
    expect(after(8)).toEqual(['cross', 'finding']);
    expect(after(8, ['cross', 19], ['finding', 19])).toEqual(['cross', 'finding']);
    // 15 seconds over, with nothing else over by a quarter of that.
    expect(after(20, ['cross', 19])).toEqual(['cross']);
    // Looking for the pairs costs the most here, and still the cross is where a solve begins.
    expect(weak({})).toEqual(['cross', 'finding']);
  });

  it('lets a third weak point take turns with the second, so that nothing gets stale', () => {
    const pairs = [1, 2].map((n) => ({ id: `f2l:${n}` as ItemId, name: '', share: 0.2, turns: 7 }));
    // The cross is far over; looking for pairs and turning them both cost enough to be worth it. Each pair takes a detour.
    const reports = Array.from({ length: 5 }, (_, i) => solve(i, 19, 12, [2.8, 2.4, 2.2, 2], [5, 5, 5, 5], 6.4, 7.2));
    const attempts = pairs.flatMap(({ id }) => [1, 2, 3, 4].map((day) => go(id, day, 0, { source: 'solve', turns: 12, turnMs: 5_000, seeMs: 1_000 })));
    const weak = (...earlier: (readonly [Spot, number])[]) => plan({ catalogue: [...CATALOGUE, ...pairs], reports, attempts, spots: spots(...earlier) }).filter(({ part }) => part === 'weak');
    const second = (...earlier: (readonly [Spot, number])[]) => [...new Set(weak(...earlier).map(({ spot }) => spot))].slice(0, 2);
    expect(second()).toEqual(['cross', 'pairs']);
    expect(second(['cross', 19], ['pairs', 19])).toEqual(['cross', 'finding']);
    expect(second(['cross', 18], ['pairs', 18], ['cross', 19], ['finding', 19])).toEqual(['cross', 'pairs']);
    // On the days it isn't the second, the pairs that take a detour still get a minute.
    const short = weak(['cross', 19], ['pairs', 19]).at(-1)!;
    expect(short).toMatchObject({ spot: 'pairs', items: ['f2l:1', 'f2l:2'] });
    expect(short.overMs).toBeUndefined();
    expect(short.seconds).toBeLessThanOrEqual(80);
  });

  describe('when finding the pairs costs the most', () => {
    const pairs = [1, 2, 3].map((n) => ({ id: `f2l:${n}` as ItemId, name: '', share: 0.1 }));
    const catalogue = [...CATALOGUE, ...pairs];
    /** They know the pairs, but each is due and slow. */
    const attempts = [...two, ...pairs.flatMap(({ id }) => [go(id, 1, 0, { source: 'solve', turnMs: 9_000 }), go(id, 2, 0, { source: 'solve', turnMs: 9_000 })])];
    const reports = Array.from({ length: 5 }, (_, i) => solve(i, 19, 5, [4, 4, 4, 4], [4, 4, 4, 4], 6.5, 8));
    /** The same with this many seconds of stops inside the cross. */
    const stopping = (seconds: number) => reports.map((report) => ({ ...report, steps: report.steps.map((step) => (step.step === 'cross' ? { ...step, seeing: seconds * 1_000 } : step)) }));

    it('looks ahead and then does all four without stopping, never single pairs, and ends with a solve', () => {
      const parts = plan({ catalogue, attempts, reports });
      expect(parts.filter(({ part }) => part === 'weak')).toMatchObject([{ items: [LOOK_AHEAD], spot: 'finding' }, { items: [LOOK_PAIRS], spot: 'finding' }]);
      expect(parts.flatMap(({ items }) => items).filter((item) => item.startsWith('f2l:'))).toEqual([]);
      expect(parts.at(-1)).toMatchObject({ part: 'solves' });
      expect(parts.at(-1)!.goes).toBeGreaterThanOrEqual(1);
      // Together they may take four minutes, however long the session is.
      const long = plan({ catalogue, attempts, reports, minutes: 30 }).filter(({ spot }) => spot === 'finding');
      expect(seconds(long)).toBeGreaterThan(180);
      expect(seconds(long)).toBeLessThanOrEqual(240);
    });

    it('begins with crosses if theirs costs enough too, and says what it is about them', () => {
      const [first, second] = plan({ catalogue, attempts, reports: stopping(3) });
      expect(first).toMatchObject({ part: 'weak', spot: 'cross', items: ['cross:4'], goes: 3, why: 'You stop for 3 s in each cross.' });
      expect(play(tasksFor(first, facts(attempts))).map(({ item }) => item)).toEqual(['cross:4', 'cross:4', 'cross:4']);
      expect(second.items).toEqual([LOOK_AHEAD]);
      // Half a second of stops is nothing next to nine seconds of looking for pairs.
      expect(plan({ catalogue, attempts, reports: stopping(0.5) }).filter(({ spot }) => spot === 'cross')).toEqual([]);
      expect(plan({ catalogue, attempts, reports: stopping(3), spent: 2, done: ['weak'] })[0].items).toEqual([LOOK_AHEAD]);
      // No plan has crosses as a part of their own any more, and one that was under way when that changed goes on.
      expect(plan({ catalogue, attempts, reports: stopping(3) }).some(({ part }) => part === 'crosses')).toBe(false);
      expect(plan({ catalogue, attempts, reports: stopping(3), spent: 2, done: ['crosses'] })[0].items).toEqual([LOOK_AHEAD]);
      // Too many turns is another thing to say.
      const long = reports.map((report) => ({ ...report, steps: report.steps.map((step) => (step.step === 'cross' ? { ...step, turning: 8_000, turns: 12 } : step)) }));
      expect(plan({ catalogue, attempts, reports: long })[0]).toMatchObject({ spot: 'cross', why: 'Your cross takes 12 turns. 8 are enough.' });
    });

    it('goes on to the other half after one, and begins with that where there’s only time for one', () => {
      const after = (item: ItemId, more: Partial<SessionInput>) =>
        plan({ catalogue, reports, attempts: [...attempts, go(item, 20, -5)], ...more }).filter(({ part }) => part === 'weak').map(({ items }) => items[0]);
      // The session began six minutes ago, and its first half was a minute after that.
      const begun = { spent: 6, done: ['weak'] as const, spots: spots(['finding', 20]) };
      expect(after(LOOK_AHEAD, begun)).toEqual([LOOK_PAIRS]);
      // Last time ended with looking ahead, so this one began with the other.
      expect(after(LOOK_PAIRS, { ...begun, attempts: [...attempts, go(LOOK_AHEAD, 19), go(LOOK_PAIRS, 20, -5)] })).toEqual([LOOK_AHEAD]);
      expect(after(LOOK_AHEAD, { ...begun, done: ['weak', 'weak'] })).toEqual([]);
      // Nothing else to learn, and no time for both.
      const short = { minutes: 4, catalogue: pairs };
      expect(after(LOOK_AHEAD, { ...short, attempts: [go(LOOK_AHEAD, 19)] })).toEqual([LOOK_PAIRS]);
      expect(after(LOOK_AHEAD, { ...short, attempts: [go(LOOK_PAIRS, 19)] })).toEqual([LOOK_AHEAD]);
    });
  });

  it('gives the reason the first time, then only what got better', () => {
    const why = (reports: SolveReport[], ...days: number[]) =>
      plan({ reports, spots: spots(...days.flatMap((day) => [['finding', day], ['cross', day]] as const)) }).find(({ spot }) => spot === 'finding')!.why;
    const better = Array.from({ length: 5 }, (_, i) => solve(10 + i, 18, 7, [3.6, 3.4, 3, 2.2], [4, 4, 4, 4], 6.5, 8));
    expect(why(usual(15), 16)).toBe('');
    // Every solve counts and the later day counts more, so what's usual is how that day went.
    expect(why([...usual(15), ...better], 16)).toBe('First pair: 3.6 seconds, was 4.2.');
    expect(why(usual(1), 2)).toBe('Finding the first pair costs you 4 seconds.');
  });

  describe('when PLL is the slowest step', () => {
    const reports = Array.from({ length: 5 }, (_, i) => solve(i, 19, 5, [2, 2, 2, 2], [4, 4, 4, 4], 6, 14));

    it('learns a new case if too few are known, instead of drilling those', () => {
      const parts = plan({ reports, attempts: [...learned('pll:T', 1), go('pll:T', 19)] });
      expect(find(parts, 'new')).toMatchObject({ items: ['pll:Ja'], why: 'PLL takes you 14 seconds, so here’s Ja.' });
      // The new one comes after the weak point, while they're fresh.
      expect(parts.map(({ part }) => part)).toEqual(['weak', 'weak', 'new', 'solves']);
      expect(find(parts, 'weak')!.spot).toBe('finding');
    });

    it('works on the known ones that cost the most if they’re what’s slow, one after the other', () => {
      const catalogue = CATALOGUE.slice(0, 4).map((info) => ({ ...info, share: 1 / 4 }));
      const slow = { 'pll:T': 10_000, 'pll:Ja': 16_000, 'pll:Jb': 9_000, 'pll:H': 9_000 } as Record<ItemId, number>;
      const attempts = catalogue.flatMap(({ id }) => [...learned(id, 5), go(id, 19)].map((attempt) => ({ ...attempt, turnMs: slow[id] })));
      const part = find(plan({ reports, catalogue, attempts }), 'weak')!;
      expect(part).toMatchObject({ spot: 'pll', items: ['pll:Ja', 'pll:T'], why: 'PLL takes you 14 seconds.' });
      const goes = play(tasksFor(part, facts(attempts)), [], () => ({ seeMs: 1_000, turnMs: 4_000 }));
      expect(text(goes)).toMatch(/^Ja test, Ja test, Ja test, T test, T test, T test, (Ja test, T test|T test, Ja test)$/);
    });
  });

  it('welcomes a solver back with something that goes well, and no words', () => {
    const attempts = [...learned('pll:T', 0), go('pll:T', 19), ...learned('pll:Ja', 14)];
    const first = find(plan({ attempts, now: at(36) }), 'review')!;
    expect(first.why).toBe('');
    expect(first.items[0]).toBe('pll:T');
  });

  it('explains an exercise only the first time', () => {
    const seen = go('cross:4', 15);
    expect(howTo({ item: 'cross:3', mode: 'test' }, [])).toBe('Plan every turn before the first one.');
    expect(howTo({ item: 'cross:3', mode: 'test' }, [seen])).toBe('');
    // Not the same thing, and what happens in a solve doesn't count.
    expect(howTo({ item: 'cross:3', mode: 'blind' }, [seen])).toBe('Plan it all. The cube goes dark at your first turn.');
    expect(howTo({ item: 'f2l:a', mode: 'test' }, [seen, { ...go('f2l:b', 15), source: 'solve' }])).not.toBe('');
    // An algorithm shows itself.
    expect(howTo({ item: 'pll:T', mode: 'learn' }, [])).toBe('');
  });

  it('is asked again before each part, and fills the time that’s really left', () => {
    let attempts: Attempt[] = two;
    const done: SessionPart['part'][] = [];
    let spent = 0;
    for (let i = 0; i < 20; i++) {
      const [part] = plan({ attempts, spent, done });
      if (!part) break;
      done.push(part.part);
      // Everything goes twice as fast as planned, except solves.
      spent += part.part === 'solves' ? 1.5 : part.seconds / 120;
      attempts = [...attempts, ...play(tasksFor(part, facts(attempts))).map((attempt, k) => ({ ...attempt, at: at(20, 10 + 10 * i + k) }))];
    }
    expect(done).toEqual(['weak', 'weak', 'weak', 'new', 'review', 'solves', 'solves', 'solves', 'solves']);
    expect(spent).toBeGreaterThan(9);
    expect(spent).toBeLessThan(11);
    // Once the solves have started, nothing else comes in between.
    expect(plan({ attempts: two, spent: 4, done: ['review', 'solves'] }).map(({ part }) => part)).toEqual(['solves']);
  });
});
