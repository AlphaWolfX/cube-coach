import 'fake-indexeddb/auto';
import { computed, signal } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SolveFiles } from '../src/app/files';
import { Goal } from '../src/app/goal';
import { Library } from '../src/app/library';
import { pretendSolve, repeatable } from '../src/app/pretend';
import type { SolveEntry } from '../src/solve/solve';
import { Settings } from '../src/app/settings';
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
    expect(await to.bring(`${from.shared[0]}\nnonsense`)).toBe('3 solves added. 1 line wasn’t a 3×3 solve.');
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
  it('is under 40 until they choose one, then 30, and comes back with a backup', async () => {
    const store = newStore();
    const average = signal(48_200);
    const goal = new Goal(computed(() => average.value), store);
    await goal.load();
    const at = (ms: number) => { average.value = ms; return goal.time.value; };
    expect([80_000, 48_200, 40_000, 39_990, 33_000, 30_000, 29_500, 24_000].map(at)).toEqual([40_000, 40_000, 40_000, 30_000, 30_000, 30_000, 25_000, 20_000]);
    // What the sheet goes up to: the next five seconds, but never less than what it already says.
    at(48_200);
    expect(goal.nearest).toBe(45_000);
    at(40_500);
    expect(goal.nearest).toBe(40_000);

    at(48_200);
    goal.choose(35_000);
    expect(goal.time.value).toBe(35_000);
    await vi.waitFor(async () => expect(await store.notes('aim')).toHaveLength(1));
    const later = new Goal(computed(() => average.value), store);
    await later.load();
    expect(later.time.value).toBe(35_000);
    // Once they're there, the next one is up.
    average.value = 34_500;
    expect(later.time.value).toBe(30_000);
  });
});

describe('everything the app keeps', () => {
  it('is in an export, and the same again on an empty phone', async () => {
    const from = await phone(2);
    const settings = new Settings(from.store);
    await settings.loaded();
    settings.minutes.value = 5;
    settings.inspection.value = true;
    settings.cues.value = { ...settings.cues.value, voice: true };
    settings.of('replaySpeed', 1).value = 0.4;
    await from.store.set('githubKey', 'secret');
    // What practice keeps: the algorithm chosen for a case, what they say they know, a goal, and every go.
    await from.store.saveNote('algorithms', { 'pll:T': "R U R' U'" }, 'algorithms');
    await from.store.saveNote('known-cases', ['oll:sune'], 'known-cases');
    await from.store.saveNote('practice', { part: 'free', attempts: [] });
    await from.library.setPenalty('solve-0', '+2');
    await from.library.remove('solve-1');
    await from.files.export();
    expect(from.shared[0]).not.toContain('secret');

    const to = await phone();
    const here = new Settings(to.store);
    // Asked for before the file was read, and after.
    await here.loaded();
    expect(await to.bring(from.shared[0])).toBe('2 solves added.');
    await here.reload();
    const speed = here.of('replaySpeed', 1);
    await here.loaded();
    expect([here.minutes.value, here.inspection.value, here.cues.value.voice, speed.value]).toEqual([5, true, true, 0.4]);
    const sorted = async (store: Store) => (await store.everything()).map((entry) => JSON.stringify(entry)).sort();
    expect(await sorted(to.store)).toEqual(await sorted(from.store));
    // An older file never undoes a newer choice.
    here.minutes.value = 20;
    await to.bring(from.shared[0]);
    await here.reload();
    expect(here.minutes.value).toBe(20);
  });

  it('is in an export even while a solve can’t be stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store, library, files, shared } = await phone(1);
    vi.spyOn(store, 'add').mockRejectedValue(new Error('full'));
    const { solve, recording } = pretend(7);
    await library.add(solve, recording!);
    await files.export();
    expect(shared[0]).toContain('"solve-7"');
    const to = await phone();
    expect(await to.bring(shared[0])).toBe('2 solves added.');
    expect(await to.library.recording('solve-7')).toEqual(recording);
    vi.restoreAllMocks();
  });

  it('is safe from a file that’s cut short or was changed by hand', async () => {
    const from = await phone(3);
    await from.files.export();
    const to = await phone();
    const [first, second, third] = from.shared[0].trim().split('\n');
    const change = (change: object) => { const entry = JSON.parse(second); return JSON.stringify({ ...entry, solve: { ...entry.solve, id: crypto.randomUUID(), ...change } }); };
    const damaged = [
      third.slice(0, 200), 'null', '{"v":1,"solve":null}', '{"v":1,"note":{"id":"a","kind":"x"}}',
      change({ at: 'yesterday' }), change({ time: -5 }), change({ time: null }), change({ id: '' }), change({ penalty: 'maybe' }), change({ deletedAt: 'no' }),
    ];
    await to.bring([first, ...damaged].join('\n'));
    expect(to.library.current.value.map(({ id }) => id)).toEqual(['solve-0']);
    expect(await to.store.everything()).toHaveLength(1);
    // The recording is another solve's, or isn't one: the solve is still worth having.
    const odd = [{ id: 'other' }, 'text', { id: 'solve-1' }].map((recording, i) => JSON.stringify({ ...JSON.parse(second), solve: { ...JSON.parse(second).solve, id: `odd-${i}` }, recording }));
    await to.bring(odd.join('\n'));
    expect(to.library.current.value).toHaveLength(4);
    for (const i of [0, 1, 2]) expect(await to.library.recording(`odd-${i}`)).toBeNull();
  });
});
