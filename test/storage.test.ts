import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Recording, Solve } from '../src/solve/solve';
import { Backup, type BackupTarget } from '../src/storage/backup';
import { fromText, toText } from '../src/storage/format';
import { GitHubBackup } from '../src/storage/github';
import { Store } from '../src/storage/store';

let made = 0;
const newStore = (targets = ['cloud']) => new Store(`test-${made++}`, targets);
function entry(id: string, change: Partial<Solve> = {}): { solve: Solve; recording: Recording } {
  return {
    solve: { id, at: `2026-12-30T10:00:0${made % 10}.000Z`, time: 12_340, penalty: '', scramble: 'R U', turns: 2, thinking: 5, complete: true, updatedAt: 1_000, deletedAt: null, ...change },
    recording: { id, start: 'x', turns: "U' R'", times: [0, 90], tilt: [0, 0, 0, 0, 1000], cube: 'GAN' },
  };
}
class Memory implements BackupTarget {
  readonly id = 'cloud';
  files: string[] = [];
  failing = false;
  async save(text: string) { if (this.failing) throw new Error('offline'); this.files.push(text); }
  async load() { return this.files; }
}
const add = (store: Store, e: ReturnType<typeof entry>) => store.add(e.solve, e.recording);

describe('saved solves', () => {
  it('are still there after closing, newest first', async () => {
    const store = newStore();
    const name = `test-${made - 1}`;
    await add(store, entry('a', { at: '2026-12-29T10:00:00.000Z' }));
    await add(store, entry('b', { at: '2026-12-30T10:00:00.000Z' }));
    const reopened = new Store(name);
    expect((await reopened.all()).map(({ id }) => id)).toEqual(['b', 'a']);
    expect(await reopened.recording('a')).toEqual(entry('a').recording);
  });

  it('survive the database closing underneath the app', async () => {
    const store = newStore();
    await add(store, entry('a'));
    const db = await (store as unknown as { db: Promise<IDBDatabase> }).db;
    db.close();
    await add(store, entry('b'));
    expect(await store.all()).toHaveLength(2);
  });

  it('keep deleted ones, and drop only their recordings after 30 days', async () => {
    const store = newStore();
    await add(store, entry('a'));
    const { deletedAt } = await store.change('a', { deletedAt: Date.now() });
    await store.clearOldDeleted(deletedAt! + 29 * 86_400_000);
    expect(await store.recording('a')).not.toBeNull();
    await store.clearOldDeleted(deletedAt! + 31 * 86_400_000);
    expect(await store.recording('a')).toBeNull();
    expect(await store.all()).toHaveLength(1);
  });
});

describe('backups', () => {
  it('copy each solve once, and again after it changes', async () => {
    const store = newStore();
    const target = new Memory();
    const backup = new Backup(store, target);
    await add(store, entry('a'));
    await backup.run();
    await backup.run();
    expect(target.files).toHaveLength(1);
    await store.change('a', { penalty: '+2' });
    await backup.run();
    expect(target.files).toHaveLength(2);
    expect(await store.waiting('cloud')).toHaveLength(0);
  });

  it('keep everything queued when offline', async () => {
    const store = newStore();
    const target = new Memory();
    const backup = new Backup(store, target);
    await add(store, entry('a'));
    target.failing = true;
    await expect(backup.run()).rejects.toThrow('offline');
    expect(await store.waiting('cloud')).toHaveLength(1);
    target.failing = false;
    await backup.run();
    expect(target.files).toHaveLength(1);
  });

  it('don’t miss a change made while a copy is being sent', async () => {
    const store = newStore();
    const target = new Memory();
    await add(store, entry('a'));
    const save = target.save.bind(target);
    let first = true;
    target.save = async (text) => {
      if (first) { first = false; await store.change('a', { penalty: 'DNF' }); }
      await save(text);
    };
    await new Backup(store, target).run();
    expect(await store.waiting('cloud')).toHaveLength(1);
  });

  it('bring everything back on a new phone, with the latest changes', async () => {
    const [old, target] = [newStore(), new Memory()];
    await add(old, entry('a'));
    await add(old, entry('b'));
    await new Backup(old, target).run();
    await old.change('a', { penalty: '+2' });
    await old.change('b', { deletedAt: Date.now() });
    await new Backup(old, target).run();

    const fresh = newStore();
    // Order must not matter.
    target.files.reverse();
    const restored = await new Backup(fresh, target).restore();
    expect(restored.files).toBe(2);
    expect(await fresh.all()).toEqual(await old.all());
    expect(await fresh.recording('a')).toEqual(entry('a').recording);
    expect(await fresh.waiting('cloud')).toHaveLength(0);
    expect((await new Backup(fresh, target).restore()).changed).toBe(0);
  });

  it('cover notes too, such as goals and training progress', async () => {
    const [old, target] = [newStore(), new Memory()];
    await old.saveNote('goal', { under: 20 }, 'main');
    await old.saveNote('goal', { under: 18 }, 'main');
    const gone = await old.saveNote('goal', { under: 5 });
    await old.deleteNote(gone.id);
    await new Backup(old, target).run();
    const fresh = newStore();
    await new Backup(fresh, target).restore();
    expect((await fresh.notes<{ under: number }>('goal')).map(({ data }) => data.under)).toEqual([18]);
    expect(await fresh.everything()).toHaveLength(2);
    expect(await fresh.notes('other')).toEqual([]);
  });

  it('never replace something newer', async () => {
    const store = newStore();
    await add(store, entry('a', { penalty: 'DNF', updatedAt: 2_000 }));
    expect(await store.merge([entry('a', { updatedAt: 1_000 })])).toBe(0);
    expect((await store.all())[0].penalty).toBe('DNF');
  });

  it('read past damaged lines', () => {
    const note = { id: 'n', kind: 'goal', at: '2026-12-30T10:00:00.000Z', data: { under: 20 }, updatedAt: 1, deletedAt: null };
    const text = `${toText([entry('a')])}{"solve":{"id":"b"\n\n{"solve":{}}\n${toText([{ note }, entry('c')])}`;
    const { entries, damaged } = fromText(text);
    expect(entries.map((e) => ('note' in e ? e.note.id : e.solve.id))).toEqual(['a', 'n', 'c']);
    expect(damaged).toBe(2);
    expect(entries[1]).toEqual({ note });
  });
});

describe('GitHub backups', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  function github(repo: { private: boolean } | null) {
    const files = new Map<string, string>();
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.replace('https://api.github.com', '');
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if ((init.headers as Record<string, string>).Authorization !== 'Bearer good') return json({}, 401);
      if (path === '/user') return json({ login: 'someone' });
      if (path === '/repos/someone/cube-coach-data') return repo ? json({ ...repo, default_branch: 'main' }) : json({}, 404);
      if (init.method === 'PUT') {
        const name = path.split('/contents/')[1];
        files.set(name, new TextDecoder().decode(Uint8Array.from(atob(JSON.parse(init.body as string).content), (c) => c.charCodeAt(0))));
        return json({}, 201);
      }
      if (path.includes('/git/trees/')) {
        return files.size ? json({ truncated: false, tree: [...files.keys(), 'README.md'].map((name) => ({ path: name, type: 'blob', sha: encodeURIComponent(name) })) }) : json({}, 409);
      }
      return new Response(files.get(decodeURIComponent(path.split('/git/blobs/')[1])));
    });
    vi.stubGlobal('fetch', fetch);
    return { files, fetch, repo };
  }

  it('save and load every file, with any characters', async () => {
    const { files } = github({ private: true });
    const target = await GitHubBackup.connect('good');
    expect(await target.load()).toEqual([]);
    await target.save('first – ü\n');
    await target.save('second\n');
    expect(files.size).toBe(2);
    expect((await target.load()).sort()).toEqual(['first – ü\n', 'second\n']);
  });

  it('refuse a public repository, even one that became public later', async () => {
    const repo = { private: true };
    const { files } = github(repo);
    const target = await GitHubBackup.connect('good');
    repo.private = false;
    await expect(target.save('x')).rejects.toThrow('is public');
    expect(files.size).toBe(0);
  });

  it('explain a wrong key and a missing repository', async () => {
    github(null);
    await expect(GitHubBackup.connect('bad')).rejects.toThrow('didn’t accept');
    await expect(GitHubBackup.connect('good')).rejects.toThrow('can’t open someone/cube-coach-data');
  });
});
