import 'fake-indexeddb/auto';
import { computed, signal } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SolveFiles } from '../src/app/files';
import { Goal } from '../src/app/goal';
import { Library } from '../src/app/library';
import { pretendSolve, repeatable } from '../src/app/pretend';
import type { SolveEntry } from '../src/solve/solve';
import { Store } from '../src/storage/store';
import { ask } from './ask';

let made = 0;
const newStore = () => new Store(`files-test-${made++}`, ['github']);

function pretend(i: number): SolveEntry {
  const id = `solve-${i}`;
  const { start, turns } = pretendSolve(50, repeatable(i));
  return {
    solve: { id, at: new Date(Date.UTC(2026, 10, 1, i)).toISOString(), time: 50_000, penalty: '', scramble: '', turns: 60, thinking: 0, complete: true, updatedAt: 1, deletedAt: null },
    recording: { id, start, turns: turns.map(({ turn }) => turn).join(' '), times: turns.map(({ at }) => at), tilt: [], cube: 'GAN' },
  };
}

async function phone(solves = 0) {
  const store = newStore();
  await store.merge(Array.from({ length: solves }, (_, i) => pretend(i)));
  const library = new Library(store, () => {});
  await library.reload();
  const shared: string[] = [];
  const saved = vi.fn<() => void>();
  const files = new SolveFiles({ store, library, ask, saved, share: async (_, text) => { shared.push(text); return 'Saved.'; } });
  const bring = async (text: string) => { await files.import({ text: async () => text }); return files.outcome.value?.text; };
  return { store, library, files, shared, saved, bring };
}

const FACES = 'URFDLB';
/** A csTimer export with a number of solves in each session. */
function csTimer(sessions: { name: string; solves: number; type?: string; every?: number }[]): string {
  let n = 0;
  const lists = sessions.map(({ solves, every = 90 }) => Array.from({ length: solves }, () => {
    const random = repeatable(++n);
    let last = '';
    const turns = Array.from({ length: 20 }, () => {
      last = [...FACES].filter((face) => face !== last)[Math.floor(random() * 5)];
      return last + ['', "'", '2'][Math.floor(random() * 3)];
    });
    return [[0, 48_000 + Math.floor(random() * 9_000)], turns.join(' '), '', 1_730_000_000 + n * every];
  }));
  const data = Object.fromEntries(sessions.map(({ name, type }, i) => [i + 1, { name, opt: type ? { scrType: type } : {}, rank: i + 1 }]));
  return JSON.stringify({ ...Object.fromEntries(lists.map((list, i) => [`session${i + 1}`, list])), properties: { sessionN: sessions.length, sessionData: JSON.stringify(data) } });
}

describe('importing', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('brings in csTimer’s solves, and the same file again adds nothing', async () => {
    const { library, bring, saved } = await phone(2);
    const file = csTimer([{ name: '1', solves: 40 }]);
    expect(await bring(file)).toBe('40 solves added.');
    expect(await bring(file)).toBe('You already have every solve in it.');
    expect(library.current.value).toHaveLength(42);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('doesn’t bring back what was deleted since', async () => {
    const { library, bring } = await phone();
    const file = csTimer([{ name: '1', solves: 3 }]);
    await bring(file);
    await library.remove(library.current.value[0].id);
    expect(await bring(file)).toBe('You already have every solve in it.');
    expect(library.current.value).toHaveLength(2);
  });

  it('asks when a session looks like something else, and brings in only what was chosen', async () => {
    const { library, files, bring } = await phone();
    const file = csTimer([{ name: 'Home', solves: 12 }, { name: 'one handed', solves: 5 }]);
    expect(await bring(file)).toBeUndefined();
    const asked = files.choosing.value!;
    expect(asked.map(({ name, solves, ordinary }) => [name, solves, ordinary])).toEqual([['Home', 12, true], ['one handed', 5, false]]);
    expect(library.current.value).toHaveLength(0);
    await files.choose(asked.filter(({ ordinary }) => ordinary));
    expect(files.choosing.value).toBeNull();
    expect(files.outcome.value).toEqual({ asked: 'import', text: '12 solves added.' });
    expect(library.current.value).toHaveLength(12);
    // Closing the question brings in nothing.
    await bring(file);
    await files.choose([]);
    expect([library.current.value.length, files.outcome.value, files.busy.value]).toEqual([12, null, null]);
  });

  it('reads this app’s own export with every recording, and says what couldn’t be read', async () => {
    const from = await phone(3);
    await from.files.export();
    expect(from.files.outcome.value).toEqual({ asked: 'export', text: 'Saved.' });
    const to = await phone();
    expect(await to.bring(`${from.shared[0]}\nnonsense`)).toBe('3 solves added. 1 line left out, not being a 3×3 solve.');
    expect(await to.library.recording('solve-2')).toEqual(await from.library.recording('solve-2'));
    expect(await to.bring(from.shared[0])).toBe('You already have every solve in it.');
  });

  it('says what’s wrong with another file, and stores nothing', async () => {
    const { library, bring, files } = await phone();
    expect(await bring('hello')).toMatch(/csTimer/);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await files.import({ text: async () => { throw new Error('NotReadableError'); } });
    expect(files.outcome.value!.text).toBe('That didn’t work, and nothing was changed. Try again.');
    expect(library.current.value).toHaveLength(0);
    await files.export();
    expect(files.outcome.value!.text).toBe('There’s nothing to export yet.');
  });
});

describe('the goal', () => {
  it('is the next five seconds until they choose one, and comes back with a backup', async () => {
    const store = newStore();
    const average = signal(48_200);
    const goal = new Goal(computed(() => average.value), store);
    await goal.load();
    expect([goal.time.value, goal.next.value, goal.nearest]).toEqual([45_000, 45_000, 45_000]);
    goal.choose(30_000);
    // Practice still aims for something near.
    expect([goal.time.value, goal.next.value]).toEqual([30_000, 45_000]);
    await vi.waitFor(async () => expect(await store.notes('aim')).toHaveLength(1));
    const later = new Goal(computed(() => average.value), store);
    await later.load();
    expect(later.time.value).toBe(30_000);
    // Once they're there, the next one is up.
    average.value = 29_500;
    expect(later.time.value).toBe(25_000);
  });
});
