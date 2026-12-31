import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { CATALOGUE } from '../src/app/catalogue';
import { Health } from '../src/app/health';
import { Library } from '../src/app/library';
import { Progress } from '../src/app/progress';
import { Reviews } from '../src/app/reviews';
import { Settings } from '../src/app/settings';
import { Training } from '../src/app/training';
import { isCalm, placeToReturnTo } from '../src/app/updating';
import { Unanswered, askWorker } from '../src/background';
import { Cues } from '../src/cues';
import { Summaries } from '../src/progress';
import { REVIEW_VERSION } from '../src/review';
import { pathBetween } from '../src/scramble/generate';
import type { Solve } from '../src/solve/solve';
import { Store } from '../src/storage/store';
import { ask } from './ask';
import { HELD, addSolves } from './practice-bench';

const until = (check: () => boolean) => vi.waitFor(() => { if (!check()) throw new Error('Not yet'); }, { timeout: 20_000, interval: 5 });
let stores = 0;

/** Made-up solves in a store of their own, read. */
async function solved(count: number) {
  const store = new Store(`steady-test-${++stores}`, ['github']);
  await addSolves(store, count);
  const library = new Library(store, () => {});
  await library.reload();
  return { store, library, solves: library.solves.value };
}

/** Makes everything that was worked out look like an earlier version's, as after an update with new rules. */
async function agedBy(store: Store, solves: readonly Solve[], versions = 1) {
  for (const key of new Set(solves.map(({ at }) => `steps-${at.slice(0, 7)}`))) {
    const chunk = await store.setting<{ version: number }>(key);
    if (chunk) await store.set(key, { ...chunk, version: chunk.version - versions });
  }
  for (const { id } of solves) {
    const kept = await store.setting<{ version: number }>(`review-${id}`);
    if (kept) await store.set(`review-${id}`, { ...kept, version: kept.version - versions });
  }
}

/** A question that waits until it's let through. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((done) => { open = done; });
  return { open, opened };
}

/** Stands in for a worker: what was sent to it is kept, and it answers when told to. */
class PretendWorker {
  static made: PretendWorker[] = [];
  sent: { id: number; name: string; args: unknown[] }[] = [];
  isStopped = false;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  constructor() { PretendWorker.made.push(this); }
  postMessage(request: { id: number; name: string; args: unknown[] }) { this.sent.push(request); }
  terminate() { this.isStopped = true; }
  answer(id: number, value: unknown) { this.onmessage?.({ data: { id, value } }); }
}
const pretend = () => new PretendWorker() as unknown as Worker;

describe('the background work', () => {
  it('is started again and asked again when it doesn’t answer', async () => {
    vi.useFakeTimers();
    try {
      PretendWorker.made = [];
      const trouble = vi.fn();
      const asking = askWorker<{ double: (n: number) => number }>(pretend, { patience: [100, 200, 400], trouble });
      const [first] = PretendWorker.made;
      const answer = asking('double', 4);
      expect(first.sent).toHaveLength(1);
      vi.advanceTimersByTime(99);
      expect(PretendWorker.made).toHaveLength(1);
      vi.advanceTimersByTime(1);
      // The silent one is gone, and its question went to another.
      const [, second] = PretendWorker.made;
      expect(first.isStopped).toBe(true);
      expect(second.sent).toEqual(first.sent);
      expect(trouble).toHaveBeenCalledWith({ what: 'again', why: 'It didn’t answer' });
      // An answer that comes late from the first one counts for nothing.
      first.onmessage?.({ data: { id: 1, value: 0 } });
      second.answer(1, 8);
      expect(await answer).toBe(8);
      // Nothing waits, so nothing is watched.
      vi.advanceTimersByTime(10_000);
      expect(PretendWorker.made).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says so when none answers, and starts over with the next question', async () => {
    vi.useFakeTimers();
    try {
      PretendWorker.made = [];
      const trouble = vi.fn();
      const asking = askWorker<{ double: (n: number) => number }>(pretend, { patience: [100, 200, 400], trouble });
      const [one, two] = [asking('double', 1), asking('double', 2)];
      const failed = Promise.all([one, two].map((answer) => answer.then(() => null, (error: unknown) => error)));
      vi.advanceTimersByTime(700);
      expect(PretendWorker.made).toHaveLength(3);
      expect(PretendWorker.made[2].sent).toHaveLength(2);
      for (const error of await failed) expect(error).toBeInstanceOf(Unanswered);
      expect(trouble.mock.calls.map(([{ what }]) => what)).toEqual(['again', 'again', 'gave up']);
      // Trying again is asking again.
      const again = asking('double', 3);
      expect(PretendWorker.made).toHaveLength(4);
      PretendWorker.made[3].answer(3, 6);
      expect(await again).toBe(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps one that’s only slow, as long as it answers something', async () => {
    vi.useFakeTimers();
    try {
      PretendWorker.made = [];
      const asking = askWorker<{ double: (n: number) => number }>(pretend, { patience: [100, 200] });
      const answers = [1, 2, 3].map((n) => asking('double', n));
      const [worker] = PretendWorker.made;
      for (const id of [1, 2, 3]) {
        vi.advanceTimersByTime(90);
        worker.answer(id, id * 2);
      }
      expect(await Promise.all(answers)).toEqual([2, 4, 6]);
      expect(PretendWorker.made).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts one again that never began, and keeps one in which only something else broke', async () => {
    PretendWorker.made = [];
    const trouble = vi.fn();
    const asking = askWorker<{ double: (n: number) => number }>(pretend, { patience: [60_000, 60_000, 60_000], trouble });
    const answer = asking('double', 2);
    // Its script couldn't be read: there's no message with that.
    PretendWorker.made[0].onerror?.({ message: '' });
    expect(PretendWorker.made).toHaveLength(2);
    PretendWorker.made[1].answer(1, 4);
    expect(await answer).toBe(4);
    PretendWorker.made[1].onerror?.({ message: 'A table couldn’t be made' });
    expect(PretendWorker.made).toHaveLength(2);
    expect(trouble).toHaveBeenLastCalledWith({ what: 'error', why: 'A table couldn’t be made' });
  });
});

describe('what was worked out from the solves', () => {
  const summaries = (store: Store, version: number, summarise = ask, broke: (solve: Solve, error: unknown) => void = () => {}) =>
    new Summaries(store, (id) => store.recording(id), (solve, recording) => summarise('summarise', solve, recording), version, broke);

  it('stays as an earlier version left it until this one has worked it out, solve by solve', async () => {
    const { store, solves } = await solved(8);
    const first = summaries(store, 1);
    await first.catchUp(solves);
    expect(first.reviewed(solves)).toHaveLength(8);

    const newer = summaries(store, 2);
    await newer.load(solves);
    // All of it is there to show, and all of it is still to do.
    expect(newer.reviewed(solves).map(({ steps }) => steps.version)).toEqual(Array(8).fill(1));
    expect(newer.knowsLatest(solves, 25)).toBe(true);
    expect(newer.missing(solves)).toHaveLength(8);
    const seen: number[] = [];
    await newer.catchUp(solves, () => true, () => { seen.push(newer.reviewed(solves).filter(({ steps }) => steps.version === 2).length); });
    // Never fewer than there are, and one more of the new kind each time.
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(newer.missing(solves)).toEqual([]);
  });

  it('keeps the earlier version’s where the work stopped halfway', async () => {
    const { store, solves } = await solved(6);
    await summaries(store, 1).catchUp(solves);
    let done = 0;
    const silent = ((name, ...args) => (++done > 2 ? Promise.reject(new Unanswered('Nobody there')) : ask(name, ...args))) as typeof ask;
    const broke = vi.fn();
    const stopped = summaries(store, 2, silent, broke);
    await stopped.load(solves);
    await expect(stopped.catchUp(solves)).rejects.toBeInstanceOf(Unanswered);
    // Nobody answered: that's not these solves' fault, so none of them is given up.
    expect(broke).not.toHaveBeenCalled();
    expect(stopped.failures.count).toBe(0);
    expect(stopped.reviewed(solves).map(({ steps }) => steps.version).sort()).toEqual([1, 1, 1, 1, 2, 2]);

    // The next start reads both kinds, and only does what's left.
    const later = summaries(store, 2);
    await later.load(solves);
    expect(later.reviewed(solves).map(({ steps }) => steps.version).sort()).toEqual([1, 1, 1, 1, 2, 2]);
    expect(later.missing(solves)).toHaveLength(4);
    // And a version after that still has every one of them to show.
    const next = summaries(store, 3);
    await next.load(solves);
    expect(next.reviewed(solves)).toHaveLength(6);
  });

  it('goes on past a solve that breaks, and says which went wrong', async () => {
    const { store, solves } = await solved(6);
    await summaries(store, 1).catchUp(solves);
    const bad = solves[2].id;
    const breaking = ((name, ...args) => ((args[0] as Solve).id === bad ? Promise.reject(new Error('Its turns made no sense')) : ask(name, ...args))) as typeof ask;
    const broke = vi.fn();
    const newer = summaries(store, 2, breaking, broke);
    await newer.load(solves);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    await newer.catchUp(solves);
    quiet.mockRestore();
    expect(broke).toHaveBeenCalledTimes(1);
    expect(broke.mock.calls[0][0].id).toBe(bad);
    expect(newer.failures).toEqual({ count: 1, last: 'Its turns made no sense' });
    // The others are all new, and the broken one is still as it was.
    expect(newer.reviewed(solves).map(({ solve, steps }) => [solve.id === bad, steps.version])).toEqual(solves.toReversed().map(({ id }) => [id === bad, id === bad ? 1 : 2]));
    // It isn't tried over and over, only when asked to.
    expect(newer.missing(solves)).toEqual([]);
    newer.retry();
    expect(newer.missing(solves).map(({ id }) => id)).toEqual([bad]);
  });

  it('is on show before any of it is worked out anew, and says when that couldn’t be done', async () => {
    const { store, library, solves } = await solved(8);
    const before = new Progress(library, store, ask);
    await until(() => before.loaded.value);
    const was = before.reviewed.value.map(({ solve }) => solve.id);
    expect(was).toHaveLength(8);
    await agedBy(store, solves);

    const waiting = gate();
    let isAnswering = true;
    const health = { reviewFailed: vi.fn(), note: vi.fn() };
    const slow = (async (name, ...args) => {
      if (name === 'summarise') await waiting.opened;
      if (!isAnswering) throw new Unanswered('Nobody there');
      return ask(name, ...args);
    }) as typeof ask;
    const progress = new Progress(library, store, slow, health);
    await until(() => progress.opened.value);
    // Nothing has been answered yet, and nothing is missing.
    expect(progress.reviewed.value.map(({ solve }) => solve.id)).toEqual(was);
    expect([progress.ready.value, progress.settled.value, progress.problem.value]).toEqual([true, false, '']);
    isAnswering = false;
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    waiting.open();
    await until(() => progress.settled.value);
    quiet.mockRestore();
    expect(progress.problem.value).toBe('Nobody there');
    expect(health.note).toHaveBeenCalledTimes(1);
    expect(progress.reviewed.value.map(({ solve }) => solve.id)).toEqual(was);
    // Trying again does it.
    isAnswering = true;
    progress.retry();
    await until(() => progress.settled.value && progress.loaded.value);
    expect(progress.problem.value).toBe('');
    expect(progress.reviewed.value.map(({ steps }) => steps.version)).toEqual(Array(8).fill(REVIEW_VERSION));
  });
});

describe('a review', () => {
  it('isn’t lost because one of the solves before it can’t be reviewed', async () => {
    const { store, library } = await solved(5);
    const [newest, , bad] = library.current.value;
    const breaking = ((name, ...args) => (name === 'reviewSolve' && (args[0] as Solve).id === bad.id ? Promise.reject(new Error('Its turns made no sense')) : ask(name, ...args))) as typeof ask;
    const health = { reviewFailed: vi.fn(), note: vi.fn() };
    const reviews = new Reviews({ ask: breaking, library, store, health, tiltStart: () => 0 });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const review = await reviews.of(newest);
    expect(review!.steps.length).toBeGreaterThan(0);
    expect(reviews.problemWith(newest.id)).toBeNull();
    expect(reviews.problemWith(bad.id)).toBe('broken');
    // The broken one says so itself, and isn't taken for one without turns.
    expect(await reviews.of(bad)).toBeNull();
    expect(reviews.problemWith(bad.id)).toBe('broken');
    quiet.mockRestore();
    expect(health.reviewFailed).toHaveBeenCalled();
    expect(reviews.isWorking).toBe(false);
  });

  it('that nobody answered can be asked for again', async () => {
    const { store, library } = await solved(3);
    const [newest] = library.current.value;
    let isAnswering = false;
    const silent = ((name, ...args) => (isAnswering ? ask(name, ...args) : Promise.reject(new Unanswered('Nobody there')))) as typeof ask;
    const health = { reviewFailed: vi.fn(), note: vi.fn() };
    const reviews = new Reviews({ ask: silent, library, store, health, tiltStart: () => 0 });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await reviews.of(newest)).toBeNull();
    quiet.mockRestore();
    expect(reviews.problemWith(newest.id)).toBe('unanswered');
    // That's no failed review: the solve may be fine.
    expect(health.reviewFailed).not.toHaveBeenCalled();
    isAnswering = true;
    expect((await reviews.of(newest))!.steps.length).toBeGreaterThan(0);
    expect(reviews.problemWith(newest.id)).toBeNull();
  });

  it('comes after one answer when the rules changed, and is done properly behind that', async () => {
    const { store, library, solves } = await solved(6);
    const [newest] = library.current.value;
    await new Reviews({ ask, library, store, tiltStart: () => 0 }).of(newest);
    await until(() => true);
    await agedBy(store, solves);

    let asked = 0;
    const counting = ((name, ...args) => { asked += Number(name === 'reviewSolve'); return ask(name, ...args); }) as typeof ask;
    const reviews = new Reviews({ ask: counting, library, store, tiltStart: () => 0 });
    const review = await reviews.of(newest);
    // Compared with the solves before it as the last version told them, so it needn't wait for five more.
    expect(asked).toBe(1);
    expect(review!.steps.length).toBeGreaterThan(0);
    expect(reviews.isWorking).toBe(true);
    await until(() => !reviews.isWorking);
    // Now all of them are told by this version, and the next time needs one answer again.
    expect(asked).toBe(7);
    const later = new Reviews({ ask: counting, library, store, tiltStart: () => 0 });
    await later.of(newest);
    expect(asked).toBe(8);
    expect(later.isWorking).toBe(false);
  });
});

describe('the storage', () => {
  it('says while something is being written', async () => {
    const store = new Store(`steady-test-${++stores}`);
    expect(store.isWriting).toBe(false);
    const writing = store.set('some', 1);
    expect(store.isWriting).toBe(true);
    await writing;
    expect(store.isWriting).toBe(false);
    await store.setting('some');
    expect(store.isWriting).toBe(false);
  });

  it('gives up a read that gets no answer, so nothing waits for good', async () => {
    const store = new Store(`steady-test-${++stores}`, [], { open: 500, read: 60, write: 500 });
    await store.set('some', 1);
    const get = IDBObjectStore.prototype.get;
    // Requests that never hear back, as when the phone lost its database behind the page.
    IDBObjectStore.prototype.get = function silent(this: IDBObjectStore) {
      return new Proxy(get.call(this, 'nothing'), { set: () => true }) as IDBRequest;
    };
    try {
      await expect(store.setting('some')).rejects.toThrow('The storage isn’t answering.');
    } finally {
      IDBObjectStore.prototype.get = get;
    }
    expect(await store.setting('some')).toBe(1);
  });
});

describe('starting the page anew for a newer version', () => {
  const quiet = { solving: { phase: { peek: () => 'scrambling' }, finished: { peek: () => null }, isCoached: { peek: () => false }, scramble: { peek: () => ({ turns: [], done: 0 }) }, turns: { peek: () => [] } }, cues: { isTalking: false } };

  it('waits while solves are reviewed or anything is written', () => {
    const calm = (isBusy?: () => boolean) => isCalm({ ...quiet, isBusy } as never, { hash: '#/progress' }, () => null);
    expect([calm(), calm(() => false), calm(() => true)]).toEqual([true, true, false]);
  });

  it('is remembered, with what went wrong, as text without anything of a solve', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); }, removeItem: (key: string) => { kept.delete(key); } };
    const at = Date.UTC(2026, 0, 2, 3, 4);
    const first = new Health({ version: Date.UTC(2026, 0, 1), inPlace: false, storage, now: () => at });
    expect(first.text()).toContain('Last updated: not since it was installed');
    first.restarted('It didn’t answer');
    first.reviewFailed(new Error('Its turns\n made no sense'));

    // The page that left for a newer version leaves a mark for the one that comes.
    kept.set('restart-at', '#/progress');
    expect(placeToReturnTo(storage)).toBe('#/progress');
    const inPlace = kept.has('restart-at-done');
    const second = new Health({ version: Date.UTC(2026, 0, 2), inPlace, storage, now: () => at + 60_000 });
    expect(second.text({ waiting: Date.UTC(2026, 0, 3) }).split('\n')).toEqual([
      'Version running: 2026-01-02 00:00 UTC',
      'Version waiting: 2026-01-03 00:00 UTC',
      'Last updated: 2026-01-02 03:05 UTC, in place, from 2026-01-01 00:00 UTC',
      'Background restarts: 0 now, 1 in all',
      'Reviews failed: 0 now, 1 in all',
      'Last error: Its turns made no sense (2026-01-02 03:04 UTC)',
    ]);
    // The same version again is no update, and one that came with the app's start says so.
    const third = new Health({ version: Date.UTC(2026, 0, 4), inPlace: false, storage, now: () => at });
    expect(third.text()).toContain(', at start, from 2026-01-02 00:00 UTC');
    expect(new Health({ version: Date.UTC(2026, 0, 4), inPlace: true, storage, now: () => at + 5 }).text()).toContain(', at start, from 2026-01-02 00:00 UTC');
    // Without anywhere to keep it, it still works.
    expect(new Health({ version: 1, inPlace: false, storage: null }).text()).toContain('Last error: none');
  });
});

describe('practice', () => {
  it('has everything there is to learn written down, the same as it’s worked out', async () => {
    // Working it out takes a moment that practice shouldn't wait for at every start. Run this file with -u after it changed.
    const lines = (await ask('catalogue')).map((item) => `  ${JSON.stringify(item)},`);
    await expect([
      '// Written by test/steady.test.ts, which also checks it: run that with -u after anything about the catalogue changed.',
      "import type { CatalogueItem } from '../training';",
      '',
      '/** `catalogue()` of coaches.ts, worked out ahead. */',
      'export const CATALOGUE: readonly CatalogueItem[] = [',
      ...lines,
      '];',
      '',
    ].join('\n')).toMatchFileSnapshot('../src/app/catalogue.ts');
    expect(CATALOGUE).toEqual(await ask('catalogue'));
  });

  it('opens without asking what there is to learn when that’s known already', async () => {
    const { store, library } = await solved(6);
    const progress = new Progress(library, store, ask);
    const catalogue = await ask('catalogue');
    const asked: string[] = [];
    const silent = ((name, ...args) => {
      asked.push(name);
      return name === 'catalogue' ? new Promise(() => {}) : ask(name, ...args);
    }) as typeof ask;
    const training = await Training.open({
      ask: silent, catalogue, path: async (from, to) => pathBetween(from, to), link: HELD, settings: new Settings(store), progress, notes: store, cues: new Cues(), saved: () => {},
    });
    expect(asked).not.toContain('catalogue');
    expect(training.catalogue).toBe(catalogue);
  });
});
