import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signal } from '@preact/signals';
import { isCalm, placeToReturnTo } from '../src/app/updating';
import { type Around, type Listing, type Shelf, type Site, CHECK_EVERY, SOON, Updates, nameOf, readListing, sha256, sha256Plain } from '../src/updates';

/** What the app offers, and what the web part needs. */
const SHELL = 1;
const bytesOf = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const hashOf = (bytes: ArrayBuffer) => createHash('sha256').update(new Uint8Array(bytes)).digest('hex');

/** A web part: what's in each of its files. */
type Files = Record<string, string>;
const listingOf = (made: number, files: Files, shell = SHELL): Listing => ({
  made, shell, files: Object.entries(files).map(([path, text]) => ({ path, size: bytesOf(text).byteLength, sha256: hashOf(bytesOf(text)) })),
});

/** A published site. `spoil` changes a file on its way. */
function pretendSite(made: number, files: Files, { shell = SHELL, spoil = (_path: string, bytes: ArrayBuffer) => bytes } = {}) {
  const asked: string[] = [];
  const site: Site = {
    listing: async () => JSON.parse(JSON.stringify(listingOf(made, files, shell))) as unknown,
    file: async (path) => {
      asked.push(path);
      if (!(path in files)) throw new Error('404');
      return spoil(path, bytesOf(files[path]));
    },
  };
  return { site, asked };
}

function pretendShelf() {
  const folders = new Map<string, Map<string, ArrayBuffer>>();
  const shelf: Shelf = {
    names: async () => [...folders.keys()],
    write: async (name, path, bytes) => { folders.set(name, (folders.get(name) ?? new Map()).set(path, bytes)); },
    rename: async (from, to) => {
      if (!folders.has(from) || folders.has(to)) throw new Error('rename');
      folders.set(to, folders.get(from)!);
      folders.delete(from);
    },
    remove: async (name) => { folders.delete(name); },
  };
  const textOf = (name: string, path: string) => new TextDecoder().decode(folders.get(name)?.get(path));
  return { shelf, folders, textOf };
}

/**
 * The app around it, by the same rules as WebPart in ios/App/App/MainViewController.swift: a downloaded web part is
 * what a start begins with if it's whole, newer than the app's own and needs no more than the app offers. One that
 * hasn't drawn yet gets one start to do so.
 */
function pretendApp(folders: ReadonlyMap<string, ReadonlyMap<string, ArrayBuffer>>, own: number, shell = SHELL) {
  const kept = { use: '', trying: '', drawn: '', failed: '' };
  let started = '';
  let restarts = 0;
  const waiting = () => {
    const folder = folders.get(kept.use);
    if (!folder?.has('index.html') || !folder.has('update.json')) return '';
    const its = JSON.parse(new TextDecoder().decode(folder.get('update.json'))) as Listing;
    return its.shell <= shell && its.made > own ? kept.use : '';
  };
  /** What a start begins with. Empty is the web part the app came with. */
  const begin = () => {
    const name = waiting();
    started = '';
    if (!name) { kept.use = ''; return ''; }
    if (kept.drawn !== name) {
      if (kept.trying === name) { Object.assign(kept, { failed: name, use: '', trying: '' }); return ''; }
      kept.trying = name;
    }
    return (started = name);
  };
  const around: Around = {
    state: async () => ({ shell, started, waiting: waiting() === started ? '' : waiting(), failed: kept.failed }),
    use: async ({ name }) => {
      kept.use = name;
      if (waiting() !== name) { kept.use = ''; throw new Error('That one can’t be used'); }
    },
    restart: async () => {
      if (!begin()) throw new Error('Nothing newer to start');
      restarts++;
    },
    drawn: async ({ name }) => { if (started && name === started) Object.assign(kept, { drawn: started, trying: '' }); },
  };
  return { around, begin, kept, get started() { return started; }, get restarts() { return restarts; } };
}

const OLD = { 'index.html': '<p>old</p>', 'assets/app-1.js': 'old()', 'assets/font.woff2': 'letters' };
const NEW = { 'index.html': '<p>new</p>', 'assets/app-2.js': 'new()', 'assets/font.woff2': 'letters' };

function installed({ made = 1_000, published = 2_000, files = NEW as Files, site = {} as Parameters<typeof pretendSite>[2], shell = SHELL, calm = true } = {}) {
  const there = pretendSite(published, files, site);
  const own = pretendSite(made, OLD);
  const kept = pretendShelf();
  const app = pretendApp(kept.folders, made, shell);
  const clock = { now: 0 };
  const happened: string[] = [];
  const mood = { calm };
  const updates = new Updates({
    made, site: there.site, own: own.site, shelf: kept.shelf, around: app.around, now: () => clock.now,
    isCalm: () => mood.calm, letGo: async () => { happened.push('let go'); }, takeBack: async () => { happened.push('taken back'); },
  });
  return { updates, there, own, kept, app, clock, happened, mood };
}

describe('the web part of the installed app', () => {
  it('takes a newer one whole, checked, and begins with it at the next start', async () => {
    const { updates, there, own, kept, app } = installed();
    await updates.check();
    expect(updates.state.value).toEqual({ is: 'ready', made: 2_000 });
    const name = nameOf(2_000);
    expect([...kept.folders.keys()]).toEqual([name]);
    expect(Object.fromEntries(Object.keys(NEW).map((path) => [path, kept.textOf(name, path)]))).toEqual(NEW);
    expect(readListing(JSON.parse(kept.textOf(name, 'update.json')))).toEqual(listingOf(2_000, NEW));
    // What hasn't changed is copied from what's there, and everything else is fetched once.
    expect([there.asked, own.asked]).toEqual([['index.html', 'assets/app-2.js'], ['assets/font.woff2']]);
    expect([app.started, app.begin(), app.kept.trying]).toEqual(['', name, name]);
    await updates.drawn();
    expect([app.kept.drawn, app.kept.trying, app.begin()]).toEqual([name, '', name]);
  });

  it('leaves the same one and an older one alone', async () => {
    for (const published of [1_000, 999]) {
      const { updates, there, kept } = installed({ published });
      await updates.check();
      expect([updates.state.value, there.asked, [...kept.folders.keys()]]).toEqual([{ is: 'current' }, [], []]);
    }
  });

  it('keeps what runs when a file arrives changed or cut off, and takes it the next time', async () => {
    const spoils: ((path: string, bytes: ArrayBuffer) => ArrayBuffer)[] = [
      (path, bytes) => (path.endsWith('.js') ? bytesOf('evil()') : bytes),
      (path, bytes) => (path.endsWith('.js') ? bytes.slice(0, 2) : bytes),
      (path, bytes) => { if (path.endsWith('.js')) throw new Error('offline'); return bytes; },
    ];
    for (const spoil of spoils) {
      let isSpoilt = true;
      const { updates, kept, app, clock } = installed({ site: { spoil: (path, bytes) => (isSpoilt ? spoil(path, bytes) : bytes) } });
      await updates.check();
      expect(updates.state.value.is).toBe('failed');
      expect([app.begin(), [...kept.folders.keys()].filter((name) => !name.endsWith('.part'))]).toEqual(['', []]);
      isSpoilt = false;
      clock.now += CHECK_EVERY;
      await updates.check();
      expect([updates.state.value.is, [...kept.folders.keys()], app.begin()]).toEqual(['ready', [nameOf(2_000)], nameOf(2_000)]);
    }
  });

  it('doesn’t take one that needs more than the app offers', async () => {
    const { updates, there, kept, app } = installed({ site: { shell: SHELL + 1 } });
    await updates.check();
    expect(updates.state.value).toEqual({ is: 'failed', why: 'The newest version needs the app installed anew' });
    expect([there.asked, [...kept.folders.keys()], app.begin()]).toEqual([[], [], '']);
  });

  it('says so without a connection, and nothing changes', async () => {
    const { updates, there, app } = installed();
    there.site.listing = async () => { throw new TypeError('Load failed'); };
    await updates.check();
    expect([updates.state.value, app.begin()]).toEqual([{ is: 'failed', why: 'No connection to look for a newer version' }, '']);
  });

  it('refuses a list that leads out of its folder or isn’t one', () => {
    const good = listingOf(5, NEW);
    expect(readListing(JSON.parse(JSON.stringify(good)))).toEqual(good);
    const file = good.files[0];
    for (const bad of [
      null, 'text', { ...good, made: '5' }, { ...good, made: 0 }, { ...good, shell: 1.5 }, { ...good, files: [] }, { ...good, files: 'all' },
      { ...good, files: good.files.slice(1) },
      ...['../index.html', '/etc/passwd', 'assets/../../x', 'assets//x', '.hidden', 'a\\b', 'https://example.com/x', 'update.json', 'index.html', 'a b', '']
        .map((path) => ({ ...good, files: [...good.files, { ...file, path }] })),
      { ...good, files: [...good.files, { ...file, path: 'x', size: -1 }] },
      { ...good, files: [...good.files, { ...file, path: 'x', sha256: 'abc' }] },
      { ...good, files: [...good.files, { ...file, path: 'x', size: 2 ** 40 }] },
    ]) expect(() => readListing(bad), JSON.stringify(bad)?.slice(0, 120)).toThrow('The list of files can’t be read');
  });

  it('goes back to the app’s own after a start that never drew, and doesn’t take that one again', async () => {
    const { updates, there, kept, app, clock } = installed();
    await updates.check();
    const broken = nameOf(2_000);
    // It starts, and nothing is ever drawn.
    expect(app.begin()).toBe(broken);
    expect([app.begin(), app.kept.failed, app.kept.use]).toEqual(['', broken, '']);
    there.asked.length = 0;
    clock.now += CHECK_EVERY;
    await updates.check();
    expect([updates.state.value, there.asked, app.begin()]).toEqual([{ is: 'failed', why: 'The newest version didn’t start, so this one stays' }, [], '']);
    // The next one is another matter.
    const later = pretendSite(3_000, { ...NEW, 'index.html': '<p>mended</p>' });
    Object.assign(there.site, later.site);
    clock.now += CHECK_EVERY;
    await updates.check();
    expect([updates.state.value, app.begin(), [...kept.folders.keys()]]).toEqual([{ is: 'ready', made: 3_000 }, nameOf(3_000), [nameOf(3_000)]]);
  });

  it('keeps the one before and deletes what’s older or unfinished', async () => {
    const { updates, kept, app } = installed({ published: 3_000 });
    for (const name of [nameOf(1_500), nameOf(2_000), `${nameOf(2_500)}.part`]) await kept.shelf.write(name, 'index.html', bytesOf('x'));
    await kept.shelf.write(nameOf(2_000), 'update.json', bytesOf(JSON.stringify(listingOf(2_000, { 'index.html': 'x' }))));
    await app.around.use({ name: nameOf(2_000) });
    app.begin();
    await updates.drawn();
    await updates.check();
    expect([...kept.folders.keys()].sort()).toEqual([nameOf(2_000), nameOf(3_000)]);
    // The app's own may be newer than both after it's installed anew: then that's what starts.
    const anew = pretendApp(kept.folders, 4_000);
    await expect(anew.around.use({ name: nameOf(3_000) })).rejects.toThrow();
    expect(anew.begin()).toBe('');
  });

  it('starts the page anew only soon after the app came to the front, with nothing going on, and once', async () => {
    const busy = installed({ calm: false });
    await busy.updates.cameBack();
    expect([busy.updates.state.value.is, busy.app.restarts, busy.happened]).toEqual(['ready', 0, []]);
    // Later it's still waiting, and now nothing is going on.
    busy.mood.calm = true;
    busy.clock.now += SOON + 1;
    await busy.updates.settle();
    expect(busy.app.restarts).toBe(0);
    await busy.updates.cameBack();
    expect([busy.app.restarts, busy.happened, busy.app.started]).toEqual([1, ['let go'], nameOf(2_000)]);
    await busy.updates.cameBack();
    expect(busy.app.restarts).toBe(1);

    const calm = installed();
    await calm.updates.cameBack();
    expect([calm.app.restarts, calm.happened]).toEqual([1, ['let go']]);

    // If the app can't after all, everything is as it was, and it isn't tried again.
    const stuck = installed();
    stuck.app.around.restart = async () => { throw new Error('no'); };
    await stuck.updates.cameBack();
    await stuck.updates.cameBack();
    expect([stuck.happened, stuck.updates.state.value.is]).toEqual([['let go', 'taken back'], 'ready']);

    // A download that took long doesn't surprise them in the middle of what they've begun since.
    const slow = installed();
    const { file } = slow.there.site;
    slow.there.site.file = async (path) => { slow.clock.now += SOON; return file(path); };
    await slow.updates.cameBack();
    expect([slow.updates.state.value.is, slow.app.restarts, slow.app.begin()]).toEqual(['ready', 0, nameOf(2_000)]);
  });

  it('doesn’t look more often than every few minutes', async () => {
    const { updates, there, clock } = installed({ published: 1_000 });
    let looked = 0;
    const { listing } = there.site;
    there.site.listing = async () => { looked++; return listing(); };
    await updates.cameBack();
    await updates.cameBack();
    clock.now += CHECK_EVERY - 1;
    await updates.cameBack();
    expect(looked).toBe(1);
    clock.now += 1;
    await updates.cameBack();
    expect(looked).toBe(2);
  });
});

describe('starting the page anew', () => {
  const quiet = () => ({
    solving: { phase: signal('scrambling'), finished: signal(null), isCoached: signal(false), scramble: signal({ turns: ['R', 'U'], done: 0 }), turns: signal([{ id: 1, text: 'R', wrong: false }]) },
    cues: { isTalking: false },
  });
  type Quiet = ReturnType<typeof quiet>;
  const calm = (change: (now: Quiet) => void = () => {}, hash = '#/solve', sheet: unknown = null) => {
    const now = quiet();
    change(now);
    return isCalm(now as never, { hash }, () => sheet);
  };

  it('only happens on a tab or in Settings, with nothing begun', () => {
    expect([calm(), calm(undefined, ''), calm(undefined, '#/settings'), calm((now) => { now.solving.phase.value = 'no-cube'; })]).toEqual([true, true, true, true]);
    expect([
      calm(undefined, '#/review/3'), calm(undefined, '#/train/case/oll-21'), calm(undefined, '#/solve', {}),
      ...['ready', 'solving', 'own'].map((phase) => calm((now) => { now.solving.phase.value = phase; })),
      calm((now) => { now.solving.scramble.value = { turns: ['R', 'U'], done: 1 }; }),
      calm((now) => { now.solving.turns.value = [{ id: 0, text: 'R’', wrong: true }]; }),
      calm((now) => { now.solving.finished.value = {} as never; }),
      calm((now) => { now.solving.isCoached.value = true; }),
      calm((now) => { now.cues.isTalking = true; }),
    ]).toEqual(Array(11).fill(false));
  });

  it('goes back to the tab it left, once, and nowhere else', () => {
    const kept = new Map([['restart-at', '#/progress']]);
    const storage = { getItem: (key: string) => kept.get(key) ?? null, removeItem: (key: string) => { kept.delete(key); } };
    expect([placeToReturnTo(storage), placeToReturnTo(storage)]).toEqual(['#/progress', null]);
    kept.set('restart-at', '#/review/3');
    expect(placeToReturnTo(storage)).toBeNull();
  });
});

describe('SHA-256', () => {
  it('is the same worked out here as by the browser and by Node', async () => {
    for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1_000, 70_000]) {
      const bytes = new Uint8Array(length).map((_, i) => (i * 31 + length) % 251).buffer as ArrayBuffer;
      expect([sha256Plain(bytes), await sha256(bytes)], String(length)).toEqual([hashOf(bytes), hashOf(bytes)]);
    }
  });
});
