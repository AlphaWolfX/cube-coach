import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOLVED, applyTurns } from '../src/cube/state';
import { perform, randomScramble, seeded, solution } from '../src/review/synthetic';
import type { Store } from '../src/storage/store';
import { type WeekChoice, weekOf } from '../src/training';
import { setUp } from './practice-bench';

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  vi.spyOn(Math, 'random').mockImplementation(seeded(4));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A Wednesday at noon, and the Monday after it. */
const WEDNESDAY = new Date(2026, 5, 3, 12);
const NEXT_MONDAY = new Date(2026, 5, 8, 12);

/** Solves of someone who takes long to find each pair, an hour apart up to now. */
async function searching(store: Store, count: number, name: string): Promise<void> {
  const random = seeded(7);
  for (let i = 0; i < count; i++) {
    const start = applyTurns(SOLVED, randomScramble(random));
    const { solve, recording } = perform(start, solution(start, random), random, { thinking: { pair: [4_000, 6_000] } });
    await store.add({ ...solve, id: `${name}-${i}`, at: new Date(Date.now() - (count - i) * 3_600_000).toISOString() }, { ...recording, id: `${name}-${i}` });
  }
}
const weekNotes = async (store: Store) => (await store.notes<WeekChoice>('week-focus')).map(({ id, data }) => ({ id, data }));

describe('the week’s focus in the app', () => {
  it('is nothing with too few solves, and is kept as one small note once there are enough', async () => {
    vi.setSystemTime(WEDNESDAY);
    const { store, library, progress, training } = await setUp(0, 'week-focus-test');
    const ready = async () => {
      await library.reload();
      await vi.waitFor(() => { if (!progress.ready.value || !training.isPlanned) throw new Error('Not yet'); }, { timeout: 25_000 });
    };
    await searching(store, 3, 'few');
    await ready();
    expect(training.week.value).toBeNull();
    expect(training.weekText).toBeNull();
    expect(await weekNotes(store)).toEqual([]);

    await searching(store, 8, 'more');
    await ready();
    const week = weekOf(WEDNESDAY);
    expect(training.week.value).toMatchObject({ week, spot: 'finding', part: 'looking', isMet: false });
    expect(training.weekText!.line).toMatch(/^Pairs: [\d.]+ s of looking over your 40 s pace$/);
    // The session begins with it.
    expect(training.plan.value[0]).toMatchObject({ part: 'weak', spot: 'finding' });
    // All that's kept: which week, and what. And the solves are as they were.
    await vi.waitFor(async () => expect(await weekNotes(store)).toEqual([{ id: `week-focus-${week}`, data: { week, spot: 'finding' } }]));
    const solves = JSON.stringify(await store.all());
    expect((await store.all()).length).toBe(11);

    // Opened again later in the week, it's what the note says, not what the solves would choose now.
    await store.saveNote('week-focus', { week, spot: 'cross' }, `week-focus-${week}`);
    vi.setSystemTime(new Date(2026, 5, 6, 12));
    const again = await setUp(0, 'week-focus-test');
    await vi.waitFor(() => { if (!again.progress.ready.value || !again.training.isPlanned) throw new Error('Not yet'); }, { timeout: 25_000 });
    expect(again.training.week.value).toMatchObject({ week, spot: 'cross' });
    expect(again.training.weekText!.line).toMatch(/^Cross: /);
    expect(await weekNotes(again.store)).toEqual([{ id: `week-focus-${week}`, data: { week, spot: 'cross' } }]);
    expect(JSON.stringify(await again.store.all())).toBe(solves);

    // On Monday there's a choice for the new week, and the old one is still there.
    vi.setSystemTime(NEXT_MONDAY);
    // Not while solves are still being looked at: half of them might say something else.
    again.progress.settled.value = false;
    again.training.wake();
    expect(again.training.week.value).toBeNull();
    expect((await weekNotes(again.store)).length).toBe(1);
    again.progress.settled.value = true;
    await vi.waitFor(() => expect(again.training.week.value).toMatchObject({ week: week + 1, spot: 'finding' }));
    expect(again.training.plan.value[0]).toMatchObject({ part: 'weak', spot: 'finding' });
    await vi.waitFor(async () => expect((await weekNotes(again.store)).map(({ id }) => id)).toEqual([`week-focus-${week}`, `week-focus-${week + 1}`]));
    expect(JSON.stringify(await again.store.all())).toBe(solves);
  });
});
