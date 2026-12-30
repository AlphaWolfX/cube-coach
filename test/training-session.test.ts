import { describe, expect, it } from 'vitest';
import { SOLVED, applyTurns, formatTurns, invertTurns } from '../src/cube/state';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import {
  type Attempt, type ItemId, type NextTask, type Question, type SessionInput, type SessionPart, type SolveReport, type Spot,
  LOOK_FIRST, LOOK_PAIRS, LOOK_QUIZ, Quiz, ask, blindCrosses, blindLevel, crossLevel, mixed, movedTo, newCase, newItem, planSession, reviews,
  skillsOf, tasksFor, toTheBeat, weakCases, whereIs,
} from '../src/training';
import { randomScramble, seeded } from '../src/review/synthetic';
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
  it('introduces a new case: shown, then helped, then alone with a known one in between', () => {
    expect(text(play(newCase('pll:Jb', ['pll:T', 'pll:Ja'])))).toBe('Jb learn, Jb learn, Jb help, Jb test, T test, Jb test');
    expect(text(play(newCase('pll:Jb', [])))).toBe('Jb learn, Jb learn, Jb help, Jb test, Jb test');
    // A miss brings help back, and three in a row are needed again.
    expect(text(play(newCase('pll:Jb', ['pll:T']), [3]))).toBe('Jb learn, Jb learn, Jb help, Jb test, Jb help, Jb test, T test, Jb test');
    expect(text(play(newCase('pll:Jb', ['pll:T'], true)))).toBe('Jb help, Jb test, T test, Jb test');
  });

  it('lets someone try alone who’s slow to recall it, instead of helping forever', () => {
    const slowToStart = play(newCase('pll:Jb', ['pll:T']), [], (i) => (i === 2 ? { helped: true } : {}));
    expect(text(slowToStart)).toBe('Jb learn, Jb learn, Jb help, Jb test, T test, Jb test, T test, Jb test');
  });

  it('stops a new case after eight goes, however it’s going', () => {
    expect(play(newCase('pll:Jb', ['pll:T']), Array.from({ length: 30 }, (_, i) => i))).toHaveLength(8);
  });

  it('ends a new case when it’s skipped, but not when a known one is', () => {
    const next = newCase('pll:Jb', ['pll:T'], true);
    const done = [go('pll:Jb', 0, 0, { mode: 'help' }), go('pll:Jb', 0, 1)];
    expect([next([]), next(done.slice(0, 1))]).toEqual([{ item: 'pll:Jb', mode: 'help' }, { item: 'pll:Jb', mode: 'test' }]);
    expect(next(done)).toEqual({ item: 'pll:T', mode: 'test' });
    expect(next(done, { item: 'pll:T', mode: 'test' })).toEqual({ item: 'pll:Jb', mode: 'test' });
    expect(next(done, { item: 'pll:Jb', mode: 'test' })).toBeNull();
    expect(next(done)).toBeNull();
  });

  it('brings a missed review back after one other, once', () => {
    expect(text(play(reviews(['pll:T', 'pll:Ja', 'pll:H'])))).toBe('T test, Ja test, H test');
    expect(text(play(reviews(['pll:T', 'pll:Ja', 'pll:H']), [0]))).toBe('T test, T help, Ja test, T test, H test');
    expect(text(play(reviews(['pll:T']), [0, 2]))).toBe('T test, T help, T test');
    // With two algorithms it was solved, but not known.
    expect(text(play(reviews(['pll:T']), [], (i) => (i ? {} : { mistake: { kind: 'long', turns: 14 } })))).toBe('T test, T help, T test');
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
    expect(text(play(mixed(['pll:T']), [0])).startsWith('T test, T help, T test')).toBe(true);
    expect(mixed([])([])).toBeNull();
  });

  it('believes what someone says they know, until a go shows otherwise', () => {
    const part: SessionPart = { part: 'new', items: ['pll:Jb'], goes: 8, seconds: 0, why: '', how: '' };
    const facts = (attempts: Attempt[], ...knows: ItemId[]) => ({ now: at(0), skills: skillsOf(CATALOGUE, attempts, 45_000, at(0)), knows: new Set(knows), attempts, bpm: 40 });
    expect(text(play(tasksFor(part, facts([]))))).toBe('Jb learn, Jb learn, Jb help, Jb test, Jb test');
    // Their word is enough to mix a case in, and to begin without being shown every turn.
    expect(text(play(tasksFor(part, facts([], 'pll:T'))))).toBe('Jb learn, Jb learn, Jb help, Jb test, T test, Jb test');
    expect(text(play(tasksFor(part, facts([], 'pll:Jb'))))).toBe('Jb help, Jb test, Jb test');
    expect(text(play(tasksFor(part, facts([go('pll:T', -1, 0, { ok: false })], 'pll:T'))))).toBe('Jb learn, Jb learn, Jb help, Jb test, Jb test');
  });

  it('makes blind crosses harder after four clean ones of five, and easier after four bad ones', () => {
    const planned = (i: number) => ({ turns: Math.min(4, i) });
    const levels = (done: Attempt[]) => done.map(({ item, mode }) => item.slice(6) + (mode === 'help' ? 'h' : '')).join(' ');
    expect(levels(play(blindCrosses(9, []), [], planned))).toBe('3 3 3 3 4 4 4 4 5');
    expect(levels(play(blindCrosses(6, []), [], (i) => ({ pauses: i === 1 ? 1 : 0 })))).toBe('3 3 3 3 3 4');
    // Wandering there without stopping isn't planning.
    expect(levels(play(blindCrosses(6, []), [], () => ({ turns: 9 })))).toBe('3 3 3 3 3 2');
    expect(blindLevel(play(blindCrosses(4, [])))).toBe(4);
    // It goes on from the one they chose.
    expect(blindLevel([...play(blindCrosses(4, [])), go('cross:6', 0, 5, { mode: 'blind', turns: 6 })])).toBe(6);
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

  it('shows a blind cross that went wrong once more, even at the end', () => {
    const next = blindCrosses(2, []);
    expect(next([])).toEqual({ item: 'cross:3', mode: 'blind' });
    const failed = go('cross:3', 0, 1, { mode: 'blind', ok: false });
    const seen = go('cross:3', 0, 2, { mode: 'help', ok: false });
    expect(next([failed])).toEqual({ item: 'cross:3', mode: 'help', again: true });
    expect(next([failed, seen])).toBeNull();
    expect(blindCrosses(1, [])([failed])).toEqual({ item: 'cross:3', mode: 'help', again: true });
  });

  it('gets to the end by skipping, too', () => {
    for (const next of [blindCrosses(3, []), toTheBeat(LOOK_PAIRS, 3, 60), reviews(['pll:T', 'pll:Ja', 'pll:H'])]) {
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
  });
});

const plan = (more: Partial<SessionInput> = {}) => planSession({
  minutes: 10, now: at(20), catalogue: CATALOGUE, attempts: [], reports: usual(19), goalMs: 45_000, ...more,
});
const seconds = (parts: readonly SessionPart[]) => parts.reduce((sum, part) => sum + part.seconds, 0);
const find = (parts: readonly SessionPart[], name: SessionPart['part']) => parts.find(({ part }) => part === name);
const spots = (...list: readonly (readonly [Spot, number])[]) => list.map(([spot, day]) => ({ spot, at: at(day) }));
const facts = (attempts: readonly Attempt[], day = 20) => ({ now: at(day, 9), skills: skillsOf(CATALOGUE, attempts, 45_000, at(day, 9)), attempts, bpm: 60 });

describe('today’s session', () => {
  const two = [...learned('pll:T', 1), ...learned('pll:Ja', 14)];

  it('goes over what’s due, adds one new case, works on the weak spot, and ends with solves', () => {
    expect(plan({ attempts: two }).map(({ part, items, goes, why }) => [part, items.join(' '), goes, why])).toEqual([
      ['review', 'pll:T', 1, 'Last seen 16 days ago.'],
      ['new', 'pll:Jb', 8, 'Ja is solid, so here’s Jb.'],
      ['weak', LOOK_FIRST, 7, 'Finding the first pair costs you 4 seconds.'],
      ['solves', '', 2, ''],
    ]);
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

  it('gets to a new case in three minutes, over two days', () => {
    const first = find(plan({ minutes: 3 }), 'new')!;
    expect(first).toMatchObject({ items: ['pll:T'], goes: 4 });
    const goes = play(tasksFor(first, facts([])));
    expect(text(goes)).toBe('T learn, T learn, T help, T test');
    expect(find(plan({ minutes: 3, attempts: goes, now: at(1) }), 'new')).toMatchObject({ items: ['pll:T'], why: 'T isn’t solid yet.' });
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

  it('has room for something new or a weak spot by taking turns, when there isn’t room for both', () => {
    const parts = (earlier: SessionInput['spots']) => plan({ minutes: 4, spots: earlier, attempts: [...two, go('pll:T', 19)] }).map(({ part }) => part);
    expect(parts([])).toEqual(['new', 'solves']);
    const started = [...two, go('pll:T', 19), go('pll:Jb', 19, 0, { mode: 'learn', helped: true }), go('pll:Jb', 19, 1, { ok: false })];
    // Yesterday was about the new one, so today it's only gone over.
    expect(plan({ minutes: 4, spots: spots(['cross', 18]), attempts: started })).toMatchObject([
      { part: 'review', items: expect.arrayContaining(['pll:Jb']) }, { part: 'weak' }, { part: 'solves' },
    ]);
    expect(plan({ minutes: 4, spots: spots(['cross', 19]), attempts: started })).toMatchObject([{ part: 'new', items: ['pll:Jb'] }, { part: 'solves' }]);
  });

  it('starts nothing new while something else is shaky', () => {
    const settling = plan({ attempts: [...learned('pll:T', 14), ...learned('pll:Ja', 19).slice(0, 4)] });
    // The sentence would give the case away if it came alone, so a known one comes with it.
    expect(settling[0]).toMatchObject({ part: 'review', why: 'Did yesterday’s new one stick?' });
    expect(settling[0].items.toSorted()).toEqual(['pll:Ja', 'pll:T']);
    expect(find(settling, 'new')).toBeUndefined();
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
    for (const why of whys) for (const { name } of CATALOGUE) expect(why.split(/[^\w]/)).not.toContain(name);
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
    expect(parts[0]).toMatchObject({ part: 'review', items: ['oll:27', 'pll:T'], why: 'A quick check of the ones you know.' });
    expect(find(parts, 'new')).toBeUndefined();
    // OLLs still to be checked are no reason to hold back a PLL.
    const next = (checked: Attempt[]) => newItem(CATALOGUE, skillsOf(CATALOGUE, checked, 45_000, at(20)), knows);
    expect(next([])).toBeNull();
    expect(next([go('pll:T', 19)])).toEqual({ item: 'pll:Ja', name: 'Ja', why: 'Ja comes up once in 18 solves.' });
  });

  it('gives a slow case a second go', () => {
    const attempts = [...learned('pll:T', 1).map((attempt) => ({ ...attempt, turnMs: 9_000 })), go('pll:H', 19)];
    const [part] = plan({ attempts });
    expect(part).toMatchObject({ part: 'review', items: ['pll:T', 'pll:T'], goes: 2, seconds: 40 });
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

  it('works on two weak spots in turn, unless nothing else comes close', () => {
    const weak = (more: Partial<SessionInput>) => find(plan(more), 'weak')?.spot;
    expect([weak({}), weak({ spots: spots(['finding', 19]) }), weak({ spots: spots(['finding', 18], ['cross', 19]) })]).toEqual(['finding', 'cross', 'finding']);
    const reports = Array.from({ length: 5 }, (_, i) => solve(i, 19, 5, [6, 4, 4, 4], [4, 4, 4, 4], 6.5, 8));
    expect(weak({ reports, spots: spots(['finding', 19]) })).toBe('finding');
  });

  it('trains the pair it says is slow, in more than one way', () => {
    const weak = (reports: SolveReport[], times = 0) =>
      find(plan({ reports, spots: spots(...Array.from({ length: times }, (_, i) => [['finding', 10 + i], ['cross', 10 + i]] as const).flat()) }), 'weak')!;
    expect(weak(usual(19))).toMatchObject({ items: [LOOK_FIRST], why: 'Finding the first pair costs you 4 seconds.', how: 'One turn a beat, without stopping after the cross.' });
    const third = Array.from({ length: 5 }, (_, i) => solve(i, 19, 5, [3, 3, 5, 3], [4, 4, 4, 4], 6.5, 8));
    expect(weak(third)).toMatchObject({ items: [LOOK_PAIRS], why: 'Finding the third pair costs you 5 seconds.' });
    expect(weak(usual(19), 1).items).toEqual([LOOK_QUIZ]);
    expect(weak(usual(19), 2).items).toEqual([LOOK_FIRST]);
  });

  it('gives the reason the first time, then only what got better', () => {
    const why = (reports: SolveReport[], ...days: number[]) => find(plan({ reports, spots: spots(...days.flatMap((day) => [['finding', day], ['cross', day]] as const)) }), 'weak')!.why;
    const better = Array.from({ length: 5 }, (_, i) => solve(10 + i, 18, 7, [3.6, 3.4, 3, 2.2], [4, 4, 4, 4], 6.5, 8));
    expect(why(usual(15), 16)).toBe('');
    // The usual time is over all of them: half at 4.2 seconds and half at 3.6.
    expect(why([...usual(15), ...better], 16)).toBe('First pair: 3.9 seconds, was 4.2.');
    expect(why(usual(1), 2)).toBe('Finding the first pair costs you 4 seconds.');
  });

  describe('when PLL is the slowest step', () => {
    const reports = Array.from({ length: 5 }, (_, i) => solve(i, 19, 5, [2, 2, 2, 2], [4, 4, 4, 4], 6, 14));

    it('learns a new case if too few are known, instead of drilling those', () => {
      const parts = plan({ reports, attempts: [...learned('pll:T', 1), go('pll:T', 19)] });
      expect(find(parts, 'new')).toMatchObject({ items: ['pll:Ja'], why: 'PLL takes you 14 seconds, so here’s Ja.' });
      expect(find(parts, 'weak')).toBeUndefined();
    });

    it('drills the known ones if they’re what’s slow: the worst most, in no order, and not for long', () => {
      const catalogue = CATALOGUE.slice(0, 4).map((info) => ({ ...info, share: 1 / 4 }));
      const slow = { 'pll:T': 16_000, 'pll:Ja': 10_000, 'pll:Jb': 9_000, 'pll:H': 9_000 } as Record<ItemId, number>;
      const attempts = catalogue.flatMap(({ id }) => [...learned(id, 5), go(id, 19)].map((attempt) => ({ ...attempt, turnMs: slow[id] })));
      const orders = Array.from({ length: 12 }, (_, i) => 20 + i).map((day) => {
        const part = find(plan({ reports, catalogue, attempts, now: at(day) }), 'weak')!;
        expect(part).toMatchObject({ spot: 'pll', goes: 8, why: 'PLL takes you 14 seconds.' });
        expect(part.items).toHaveLength(8);
        for (let i = 2; i < 8; i++) expect(new Set(part.items.slice(i - 2, i + 1)).size).toBeGreaterThan(1);
        return part.items;
      });
      const count = (item: ItemId) => orders.flat().filter((other) => other === item).length;
      // Half of the time that's lost goes to T.
      expect(count('pll:T') / (12 * 8)).toBeGreaterThan(0.35);
      expect(new Set(orders.map(String)).size).toBeGreaterThan(1);
    });
  });

  it('welcomes a solver back with something that goes well, and no words', () => {
    const attempts = [...learned('pll:T', 0), go('pll:T', 19), ...learned('pll:Ja', 14)];
    const [first] = plan({ attempts, now: at(36) });
    expect(first).toMatchObject({ part: 'review', why: '' });
    expect(first.items[0]).toBe('pll:T');
  });

  it('explains an exercise only the first time', () => {
    const how = (more: Partial<SessionInput>) => find(plan({ spots: spots(['finding', 18]), ...more }), 'weak')!.how;
    expect(how({})).toBe('Plan all of it first: the cube hides once you turn.');
    expect(how({ attempts: [go('cross:4', 15, 0, { mode: 'blind' })] })).toBe('');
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
    expect(done).toEqual(['review', 'new', 'weak', 'solves', 'solves', 'solves', 'solves', 'solves']);
    expect(spent).toBeGreaterThan(9);
    expect(spent).toBeLessThan(11);
    // Once the solves have started, nothing else comes in between.
    expect(plan({ attempts: two, spent: 4, done: ['review', 'solves'] }).map(({ part }) => part)).toEqual(['solves']);
  });
});

describe('the quiz', () => {
  it('can show a piece in every other place', () => {
    const state = applyTurns(SOLVED, "R D2 F' L U B");
    for (const piece of [{ type: 'corner', home: 1 }, { type: 'edge', home: 9 }] as const) {
      const places = Array.from({ length: piece.type === 'corner' ? 8 : 12 }, (_, slot) => whereIs(movedTo(state, piece, slot), piece));
      expect(places).toEqual(places.map((_, slot) => slot));
      expect(movedTo(state, piece, whereIs(state, piece))).toBe(state);
    }
  });

  it('only asks about places that can be seen', () => {
    const random = seeded(3);
    // Under the back left, with yellow up and green in front: white-red-blue, and white-red, white-blue and red-blue.
    const hidden = { corner: [3], edge: [0, 3, 11] };
    for (let i = 0; i < 200; i++) {
      const question = ask(applyTurns(SOLVED, randomScramble(random)), randomScramble(random), [{ type: 'corner', home: 1 }, { type: 'edge', home: 9 }], 4, random);
      if (question) expect(question.options.filter((slot) => hidden[question.piece.type].includes(slot))).toEqual([]);
    }
  });

  /** Every pair is a sexy move from done, and pairs never run out. */
  const TURNS = formatTurns(algTurns("R U R' U'", SOLVING_HOLD));
  const START = applyTurns(SOLVED, invertTurns(TURNS));
  const open = (goes: number, before: Attempt[] = []) => {
    const saved: Attempt[] = [];
    let time = 0;
    const quiz = new Quiz({
      goes, before, save: (attempt) => saved.push(attempt), now: () => time, today: () => new Date(at(3)), random: () => 0,
      source: { start: () => START, next: (state) => (state === SOLVED ? null : { turns: TURNS, pieces: [{ type: 'corner', home: 1 }, { type: 'edge', home: 9 }] }) },
    });
    return { quiz, saved, wait: (ms: number) => { time += ms; } };
  };
  const wrong = ({ options, answer }: Question) => options.find((slot) => slot !== answer)!;

  it('asks, says whether that’s right, and saves it', () => {
    const { quiz, saved, wait } = open(2);
    expect(quiz.state).toBe(START);
    expect(quiz.question!.turns).toHaveLength(3);
    wait(2_500);
    expect(quiz.answer(quiz.question!.answer)).toBe(true);
    expect(quiz.chosen).toBe(quiz.question!.answer);
    // Tapping again changes nothing.
    expect(quiz.answer(wrong(quiz.question!))).toBe(false);
    expect(saved).toMatchObject([{ item: LOOK_QUIZ, ok: true, firstMs: 2_500, turns: 3 }]);

    quiz.next();
    expect(quiz.chosen).toBeNull();
    expect(quiz.answer(wrong(quiz.question!))).toBe(false);
    quiz.next();
    expect(quiz.question).toBeNull();
    expect(saved.map(({ ok }) => ok)).toEqual([true, false]);
  });

  it('carries on at the distance reached last time', () => {
    const before = Array.from({ length: 2 }, (_, i) => go(LOOK_QUIZ, 1, i));
    expect(open(5, before).quiz.question!.turns).toHaveLength(4);
  });
});

