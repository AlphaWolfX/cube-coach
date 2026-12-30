import 'fake-indexeddb/auto';
import { effect } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Library } from '../src/app/library';
import type { Practice } from '../src/app/practice';
import { Progress } from '../src/app/progress';
import { Settings } from '../src/app/settings';
import { Training } from '../src/app/training';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, formatTurn, formatTurns, parseTurns } from '../src/cube/state';
import { Cues } from '../src/cues';
import { perform, randomScramble, seeded, solution } from '../src/review/synthetic';
import { pathBetween } from '../src/scramble/generate';
import { Store } from '../src/storage/store';
import { LOOK_PAIRS, type NextTask, type Task, reviews } from '../src/training';
import { ask } from './ask';

vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); });

let stores = 0;
async function setUp(solves = 0, name = `practice-test-${++stores}`) {
  const store = new Store(name, ['github']);
  const random = seeded(7);
  for (let i = 0; i < solves; i++) {
    const start = applyTurns(SOLVED, randomScramble(random));
    const { solve, recording } = perform(start, solution(start, random, { twoLookPll: true }), random);
    await store.add({ ...solve, id: `solve-${i}`, at: new Date(Date.now() - (solves - i) * 3_600_000).toISOString() }, { ...recording, id: `solve-${i}` });
  }
  const library = new Library(store, () => {});
  const settings = new Settings(store);
  const progress = new Progress(library, store, ask);
  await library.reload();
  await vi.waitFor(() => { if (!progress.loaded.value) throw new Error('Not yet'); });
  const saved = vi.fn();
  const cues = new Cues();
  const training = await Training.open({ ask, path: async (from, to) => pathBetween(from, to), settings, progress, notes: store, cues, saved });
  await vi.advanceTimersByTimeAsync(10);
  return { store, name, library, progress, training, saved, cues };
}

/** A cube in someone's hands. */
class Hands {
  state = SOLVED;
  constructor(private readonly practice: Practice) { practice.cubeState(this.state); }
  async turn(turns: string, gap = 200): Promise<void> {
    for (const turn of parseTurns(turns)) {
      await vi.advanceTimersByTimeAsync(gap);
      this.state = applyTurn(this.state, turn);
      const now = performance.now();
      this.practice.cubeTurn({ turn: formatTurn(turn), state: this.state, localTime: now, cubeTime: now } as never);
      await vi.advanceTimersByTimeAsync(1);
    }
  }
  /** Follows the turns on screen to the next start. */
  async setUp(): Promise<void> {
    while (['preparing', 'done'].includes(this.practice.phase.value)) await vi.advanceTimersByTimeAsync(100);
    while (this.practice.phase.value === 'setup') await this.turn(this.practice.setup.value[0].text);
  }
  async followHints(): Promise<void> { while (this.practice.hint.value.length) await this.turn(this.practice.hint.value[0].text); }
}

const list = (...tasks: Task[]): NextTask => () => tasks.shift() ?? null;

describe('practice on the cube', () => {
  it('sets a case up, shows its turns, and keeps the go', async () => {
    const { training, store, saved } = await setUp();
    const practice = training.practise({ next: list({ item: 'pll:T', mode: 'learn' }, { item: 'cross:4', mode: 'learn' }) });
    const hands = new Hands(practice);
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
    const practice = training.practise({ next: list({ item: 'cross:3', mode: 'help' }) });
    const hands = new Hands(practice);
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
    const practice = training.practise({ next: reviews(['f2l:top-front/right-r', 'oll:27']) });
    const hands = new Hands(practice);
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
    const again = await Training.open({ ask, path: async (from, to) => pathBetween(from, to), settings: new Settings(store), progress, notes: store, cues: new Cues() });
    expect(again.preferred.value).toEqual({ 'pll:T': own });
    for (const each of [training, again]) {
      const practice = each.learn('pll:T');
      const hands = new Hands(practice);
      await hands.setUp();
      expect(practice.way.value).toMatchObject({ alg: 0, done: 0 });
      expect(practice.hint.value.map(({ text }) => text).join(' ')).toBe(formatTurns(algTurns(own, SOLVING_HOLD)));
      practice.cubeGone();
    }
  });

  it('lets a page set things up its own way', async () => {
    const { training } = await setUp();
    const practice = training.practise({
      next: list({ item: 'cross:5', mode: 'blind' }), coach: { setups: async () => ["R U F'"], prepare: async () => {} },
    });
    const hands = new Hands(practice);
    await hands.setUp();
    expect(hands.state).toBe(applyTurns(SOLVED, "R U F'"));
    await hands.turn('F');
    expect(practice.hidden.value).toBe(true);
  });

  it('plays the beat only while turning is due', async () => {
    const { training, cues } = await setUp();
    const metronome = vi.spyOn(cues, 'metronome');
    const practice = training.practise({ next: list({ item: LOOK_PAIRS, mode: 'test', bpm: 60 }) });
    const hands = new Hands(practice);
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
    const practice = training.practise({ next: list({ item: 'pll:T', mode: 'learn' }, { item: 'pll:T', mode: 'learn' }) });
    const hands = new Hands(practice);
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
      if (session.practice.value) {
        const hands = new Hands(session.practice.value);
        await hands.setUp();
        await session.practice.value.show();
        if (session.practice.value.hint.value.length) await hands.followHints();
        else await hands.turn('R');
      } else expect(session.quiz.value!.question).not.toBeNull();
      await session.next();
    }
    expect(parts.length).toBeGreaterThan(0);
    // Real solves are done on another page.
    expect(training.session()).toBe(session);
    expect(training.isUnderWay).toBe(true);
    expect([session.practice.value, session.quiz.value]).toEqual([null, null]);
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
