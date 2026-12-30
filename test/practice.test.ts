import { effect } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Settings } from '../src/app/settings';
import { Training } from '../src/app/training';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurns, formatTurns } from '../src/cube/state';
import { Cues } from '../src/cues';
import { seeded } from '../src/review/synthetic';
import { pathBetween } from '../src/scramble/generate';
import { Store } from '../src/storage/store';
import { LOOK_PAIRS, type NextTask, type Task, reviews } from '../src/training';
import { ask } from './ask';
import { HELD, Hands, setUp, addSolves } from './practice-bench';

vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  vi.spyOn(Math, 'random').mockImplementation(seeded(2));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const list = (...tasks: Task[]): NextTask => () => tasks.shift() ?? null;

describe('practice on the cube', () => {
  it('sets a case up, shows its turns, and keeps the go', async () => {
    const { training, store, saved } = await setUp();
    const coached = training.practise({ next: list({ item: 'pll:T', mode: 'learn' }, { item: 'cross:4', mode: 'learn' }) });
    const { practice } = coached;
    const hands = new Hands(coached);
    await hands.setUp();
    expect([practice.phase.value, practice.task.value?.item]).toEqual(['ready', 'pll:T']);
    expect(practice.next.value).toEqual(practice.hint.value[0]);
    // A wrong turn is taken back first.
    await hands.turn('B');
    expect(practice.hint.value[0]).toMatchObject({ text: "B'", wrong: true });
    await hands.followHints();
    expect(practice.last.value).toMatchObject({ item: 'pll:T', ok: true, helped: true });
    await hands.setUp();
    expect(practice.task.value?.item).toBe('cross:4');
    expect(practice.hint.value.length).toBeGreaterThanOrEqual(4);
    await hands.followHints();
    expect(practice.goes.value).toBe(2);
    await vi.waitFor(() => { expect(saved).toHaveBeenCalledTimes(2); });
    const [set] = await store.notes<{ part: string; attempts: { item: string }[] }>('practice');
    expect(set.data).toMatchObject({ part: 'free', attempts: [{ item: 'pll:T' }, { item: 'cross:4' }] });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(practice.phase.value).toBe('finished');
  });

  it('helps after a while, from wherever the cube is by then', async () => {
    const { training } = await setUp();
    const coached = training.practise({ next: list({ item: 'cross:3', mode: 'help' }) });
    const { practice } = coached;
    const hands = new Hands(coached);
    await hands.setUp();
    expect(practice.hint.value).toEqual([]);
    await hands.turn('R');
    await hands.turn('F');
    expect(practice.hint.value).toEqual([]);
    await vi.advanceTimersByTimeAsync(5_100);
    expect(practice.hint.value.length).toBeGreaterThan(0);
    // One turn may be all it takes, so after it they have to wait again.
    while (!practice.last.value) {
      await hands.followHints();
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(practice.last.value).toMatchObject({ item: 'cross:3', ok: true, helped: true });
  });

  it('shows the turns when asked, and does the last one again from the same start', async () => {
    const { training } = await setUp();
    const coached = training.practise({ next: reviews(['f2l:top-front/right-r', 'oll:27']) });
    const { practice } = coached;
    const hands = new Hands(coached);
    await hands.setUp();
    const start = hands.state;
    await practice.show();
    await hands.followHints();
    expect(practice.last.value).toMatchObject({ item: 'f2l:top-front/right-r', helped: true });
    practice.again();
    await hands.setUp();
    expect([practice.phase.value, hands.state]).toEqual(['ready', start]);
  });

  it('teaches the algorithm someone chose, also next time', async () => {
    const { training, store, saved, progress } = await setUp();
    const own = "R2 U R2 U' R2 U' D R2 U' R2 U R2 D'";
    await training.prefer('pll:T', own);
    expect(saved).toHaveBeenCalledTimes(1);
    const again = await Training.open({ ask, path: async (from, to) => pathBetween(from, to), link: HELD, settings: new Settings(store), progress, notes: store, cues: new Cues() });
    expect(again.preferred.value).toEqual({ 'pll:T': own });
    for (const each of [training, again]) {
      const coached = each.learn('pll:T');
      const { practice } = coached;
      const hands = new Hands(coached);
      await hands.setUp();
      expect(practice.way.value).toMatchObject({ alg: 0, done: 0 });
      expect(practice.hint.value.map(({ text }) => text).join(' ')).toBe(formatTurns(algTurns(own, SOLVING_HOLD)));
      practice.cubeGone();
    }
  });

  it('waits for the latest solves before it says what to work on, and then goes by them at once', { timeout: 30_000 }, async () => {
    const { training, store, library, progress } = await setUp();
    expect([progress.ready.value, training.isPlanned]).toEqual([true, true]);
    expect(training.plan.value[0].part).not.toBe('weak');
    await addSolves(store, 30);
    await library.reload();
    expect([progress.ready.value, training.isPlanned]).toEqual([false, false]);
    const seen: number[] = [];
    const stop = progress.ready.subscribe((is) => { if (is) seen.push(progress.reviewed.value.length); });
    await vi.waitFor(() => { if (!progress.ready.value) throw new Error('Not yet'); }, { timeout: 25_000 });
    stop();
    expect(seen[0]).toBeGreaterThanOrEqual(25);
    // The plan waits for a quiet moment, but whoever starts now gets the right one.
    expect(training.isPlanned).toBe(false);
    expect(training.session().part.value).toMatchObject({ part: 'weak' });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(training.isPlanned).toBe(true);
    expect(training.plan.value[0].part).toBe('weak');
  });

  it('lets a page set things up its own way', async () => {
    const { training } = await setUp();
    const coached = training.practise({
      next: list({ item: 'cross:5', mode: 'blind' }), coach: { setups: async () => ["R U F'"] },
    });
    const { practice } = coached;
    const hands = new Hands(coached);
    await hands.setUp();
    expect(hands.state).toBe(applyTurns(SOLVED, "R U F'"));
    await hands.turn('F');
    expect(practice.hidden.value).toBe(true);
  });

  it('plays the beat only while turning is due', async () => {
    const { training, cues } = await setUp();
    const metronome = vi.spyOn(cues, 'metronome');
    const coached = training.practise({ next: list({ item: LOOK_PAIRS, mode: 'test', bpm: 60 }) });
    const { practice } = coached;
    const hands = new Hands(coached);
    await hands.setUp();
    expect(metronome.mock.calls).toEqual([[60]]);
    practice.skip();
    expect(metronome).toHaveBeenLastCalledWith(null);
  });
});

describe('today’s session', () => {
  it('knows from the solves which cases are known, and what to do about the rest', async () => {
    const { training } = await setUp(12);
    const [first] = training.plan.value;
    expect(first).toBeDefined();
    expect(training.attempts.length).toBeGreaterThan(40);
    expect(training.attempts.every(({ source }) => source === 'solve')).toBe(true);
    expect(training.skills.value.get('pll:T')!.goes).toBeGreaterThan(0);
    // It ends with real solves.
    expect(training.plan.value.at(-1)!.part).toBe('solves');
  });

  it('shows at once how a go changed things, and plans again once practice is over, or on another day', async () => {
    const { training } = await setUp();
    let plans = 0;
    const stop = effect(() => { training.plan.value; plans++; });
    const coached = training.practise({ next: list({ item: 'pll:T', mode: 'learn' }, { item: 'pll:T', mode: 'learn' }) });
    const { practice } = coached;
    const hands = new Hands(coached);
    await hands.setUp();
    await hands.followHints();
    expect(training.skills.value.get('pll:T')!.goes).toBe(1);
    await hands.setUp();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(plans).toBe(1);
    practice.cubeGone();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(plans).toBe(2);
    training.wake();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(plans).toBe(2);
    vi.setSystemTime(Date.now() + 86_400_000);
    training.wake();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(plans).toBe(3);
    stop();
  });

  it('goes from part to part, and remembers the goes next time', async () => {
    const { training, name } = await setUp(12);
    const session = training.session();
    await vi.advanceTimersByTimeAsync(1);
    // Looking at it isn't training yet.
    expect(training.isUnderWay).toBe(false);
    const parts: string[] = [];
    while (session.part.value && session.part.value.part !== 'solves') {
      parts.push(session.part.value.part);
      if (session.coached.value) {
        const { practice } = session.coached.value;
        const hands = new Hands(session.coached.value);
        await hands.setUp();
        await practice.show();
        if (practice.hint.value.length) await hands.followHints();
        else await hands.turn('R');
      } else expect(session.quiz.value!.question).not.toBeNull();
      await session.next();
    }
    expect(parts.length).toBeGreaterThan(0);
    // Real solves are done on another page.
    expect(training.session()).toBe(session);
    expect(training.isUnderWay).toBe(true);
    expect([session.coached.value, session.quiz.value]).toEqual([null, null]);
    const drilled = training.attempts.filter(({ source }) => source === 'drill');
    expect(drilled.length).toBeGreaterThan(0);
    // There's time for more of them until the ten minutes are over.
    await session.next();
    expect(session.part.value?.part).toBe('solves');
    await vi.advanceTimersByTimeAsync(600_000);
    await session.next();
    expect(session.part.value).toBeNull();
    expect(training.isUnderWay).toBe(false);
    expect(training.session()).not.toBe(session);
    vi.useRealTimers();
    await new Promise((done) => setTimeout(done, 50));
    const again = new Store(name, ['github']);
    const stored = (await again.notes<{ attempts: { at: string }[] }>('practice')).flatMap(({ data }) => data.attempts);
    expect(stored.sort((a, b) => (a.at < b.at ? -1 : 1))).toEqual(drilled);
  });
});
