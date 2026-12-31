import type { Entry, Note, Recording, Solve } from '../solve/solve';

const DAY_MS = 86_400_000;
/** Deleted solves can be brought back for this long. */
export const KEEP_DELETED_MS = 30 * DAY_MS;

interface Waiting { target: string; id: string; updatedAt: number }

const STORES = ['solves', 'recordings', 'waiting', 'settings', 'notes'];

const asPromise = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** How long the database may take to open, to read and to write before it's taken for stuck. A big import is one write. */
const GRACE_MS = 300;
export const PATIENCE = { open: 4_000, read: 4_000, write: 60_000 };

/**
 * Solves on this device. Everything saved or changed is also queued for each
 * backup, in the same step, so nothing can be saved without being backed up later.
 */
export class Store {
  private db: Promise<IDBDatabase> | null = null;

  constructor(readonly name: string, private readonly targets: readonly string[] = [], private readonly patience = PATIENCE) {}

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(this.name, 2);
      // Another page that still holds it, or a database that says nothing: better an error than waiting for good.
      let isLate = false;
      const late = setTimeout(() => {
        isLate = true;
        reject(new Error('The storage didn’t open.'));
      }, this.patience.open);
      request.onupgradeneeded = ({ oldVersion }) => {
        const db = request.result;
        if (oldVersion < 1) {
          db.createObjectStore('solves', { keyPath: 'id' });
          db.createObjectStore('recordings', { keyPath: 'id' });
          db.createObjectStore('waiting', { keyPath: ['target', 'id'] });
          db.createObjectStore('settings');
        }
        if (oldVersion < 2) db.createObjectStore('notes', { keyPath: 'id' }).createIndex('kind', 'kind');
      };
      request.onerror = () => {
        clearTimeout(late);
        reject(request.error);
      };
      request.onsuccess = () => {
        clearTimeout(late);
        const db = request.result;
        // Nobody is waiting for this one any more.
        if (isLate) return db.close();
        db.onversionchange = () => db.close();
        db.onclose = () => { this.db = null; };
        resolve(db);
      };
    });
    this.db.catch(() => { this.db = null; });
    return this.db;
  }

  /** How many steps that change something are under way. */
  private changing = 0;

  /** Something is being written right now. */
  get isWriting(): boolean { return this.changing > 0; }

  /**
   * Runs one all-or-nothing step. iPhone sometimes drops the database in the background, so try twice.
   * One that gets no answer is given up, so whoever asked hears of it and nothing waits for good.
   */
  private async step<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    const attempt = async () => {
      const db = await this.open();
      const tx = db.transaction(STORES, mode, { durability: 'strict' });
      const finished = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('Saving was interrupted.'));
      });
      finished.catch(() => {});
      let timer: ReturnType<typeof setTimeout>;
      const silent = new Promise<never>((_, reject) => {
        // A phone that slept through the wait lets this fire before the answers that were held up with it: those get a moment more.
        timer = setTimeout(() => {
          timer = setTimeout(() => reject(new Error('The storage isn’t answering.')), GRACE_MS);
        }, mode === 'readonly' ? this.patience.read : this.patience.write);
      });
      silent.catch(() => {});
      try {
        const value = await Promise.race([work(tx), silent]);
        await Promise.race([finished, silent]);
        return value;
      } catch (error) {
        try { tx.abort(); } catch { /* already over */ }
        throw error;
      } finally {
        clearTimeout(timer!);
      }
    };
    if (mode !== 'readonly') this.changing++;
    try {
      return await attempt();
    } catch {
      const old = this.db;
      this.db = null;
      await old?.then((db) => db.close()).catch(() => {});
      return await attempt();
    } finally {
      if (mode !== 'readonly') this.changing--;
    }
  }

  private put(tx: IDBTransaction, entry: Entry, targets: readonly string[]): void {
    const { id, updatedAt } = 'note' in entry ? entry.note : entry.solve;
    if ('note' in entry) tx.objectStore('notes').put(entry.note);
    else {
      tx.objectStore('solves').put(entry.solve);
      if (entry.recording) tx.objectStore('recordings').put(entry.recording);
    }
    for (const target of targets) tx.objectStore('waiting').put({ target, id, updatedAt } satisfies Waiting);
  }

  add(solve: Solve, recording: Recording): Promise<void> {
    return this.step('readwrite', async (tx) => this.put(tx, { solve, recording }, this.targets));
  }

  change(id: string, change: Partial<Pick<Solve, 'penalty' | 'deletedAt'>>): Promise<Solve> {
    return this.step('readwrite', async (tx) => {
      const old = await asPromise<Solve | undefined>(tx.objectStore('solves').get(id));
      if (!old) throw new Error('That solve no longer exists.');
      const solve = { ...old, ...change, updatedAt: Math.max(Date.now(), old.updatedAt + 1) };
      this.put(tx, { solve, recording: null }, this.targets);
      return solve;
    });
  }

  /** Every solve, newest first, including deleted ones. */
  async all(): Promise<Solve[]> {
    const solves = await this.step('readonly', (tx) => asPromise<Solve[]>(tx.objectStore('solves').getAll()));
    return solves.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }

  recording(id: string): Promise<Recording | null> {
    return this.step('readonly', async (tx) =>
      (await asPromise<Recording | undefined>(tx.objectStore('recordings').get(id))) ?? null);
  }

  /** Notes of one kind, oldest first, without deleted ones. */
  async notes<T>(kind: string): Promise<Note<T>[]> {
    const notes = await this.step('readonly', (tx) =>
      asPromise<Note<T>[]>(tx.objectStore('notes').index('kind').getAll(kind)));
    return notes.filter((note) => note.deletedAt === null).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }

  /** Saves a new note, or replaces the one with the same id. */
  saveNote<T>(kind: string, data: T, id: string = crypto.randomUUID()): Promise<Note<T>> {
    return this.step('readwrite', async (tx) => {
      const old = await asPromise<Note<T> | undefined>(tx.objectStore('notes').get(id));
      const now = Math.max(Date.now(), (old?.updatedAt ?? 0) + 1);
      const note: Note<T> = { id, kind, at: old?.at ?? new Date(now).toISOString(), data, updatedAt: now, deletedAt: null };
      this.put(tx, { note }, this.targets);
      return note;
    });
  }

  deleteNote(id: string): Promise<void> {
    return this.step('readwrite', async (tx) => {
      const old = await asPromise<Note | undefined>(tx.objectStore('notes').get(id));
      if (!old) return;
      const now = Math.max(Date.now(), old.updatedAt + 1);
      this.put(tx, { note: { ...old, updatedAt: now, deletedAt: now } }, this.targets);
    });
  }

  /** Everything there is, for an export. */
  async everything(): Promise<Entry[]> {
    const ids = await this.allIds();
    return this.entries(ids.map(({ id }) => id));
  }

  private allIds(): Promise<{ id: string; updatedAt: number }[]> {
    return this.step('readonly', async (tx) => {
      const [solves, notes] = await Promise.all(['solves', 'notes'].map((name) =>
        asPromise<{ id: string; updatedAt: number }[]>(tx.objectStore(name).getAll())));
      return [...solves, ...notes];
    });
  }

  entries(ids: readonly string[]): Promise<Entry[]> {
    return this.step('readonly', async (tx) => {
      const found = await Promise.all(ids.map(async (id): Promise<Entry | null> => {
        const [solve, note, recording] = await Promise.all([
          asPromise<Solve | undefined>(tx.objectStore('solves').get(id)),
          asPromise<Note | undefined>(tx.objectStore('notes').get(id)),
          asPromise<Recording | undefined>(tx.objectStore('recordings').get(id)),
        ]);
        return solve ? { solve, recording: recording ?? null } : note ? { note } : null;
      }));
      return found.filter((entry) => entry !== null);
    });
  }

  /**
   * Adds solves and notes from a backup or file. The later copy of each wins, so
   * this never undoes newer changes. Returns how many were new or updated.
   */
  merge(entries: readonly Entry[], from?: string): Promise<number> {
    return this.step('readwrite', async (tx) => {
      let changed = 0;
      for (const entry of entries) {
        const isNote = 'note' in entry;
        const theirs = isNote ? entry.note : entry.solve;
        const mine = await asPromise<Solve | Note | undefined>(tx.objectStore(isNote ? 'notes' : 'solves').get(theirs.id));
        if (!mine || theirs.updatedAt > mine.updatedAt) {
          this.put(tx, entry, this.targets.filter((target) => target !== from));
          if (from) tx.objectStore('waiting').delete([from, theirs.id]);
          changed++;
        } else if (!isNote && entry.recording && !(await asPromise(tx.objectStore('recordings').count(theirs.id)))) {
          tx.objectStore('recordings').put(entry.recording);
        }
      }
      return changed;
    });
  }

  waiting(target: string): Promise<Waiting[]> {
    return this.step('readonly', (tx) => asPromise<Waiting[]>(
      tx.objectStore('waiting').getAll(IDBKeyRange.bound([target], [target, []]))));
  }

  /** Marks entries as backed up, unless they changed again in the meantime. */
  backedUp(target: string, entries: readonly Entry[]): Promise<void> {
    return this.step('readwrite', async (tx) => {
      const waiting = tx.objectStore('waiting');
      for (const { id, updatedAt } of entries.map((entry) => ('note' in entry ? entry.note : entry.solve))) {
        const item = await asPromise<Waiting | undefined>(waiting.get([target, id]));
        if (item?.updatedAt === updatedAt) waiting.delete([target, id]);
      }
    });
  }

  /** Queues everything again, for a backup that starts out empty. */
  async queueAll(target: string): Promise<void> {
    const everything = await this.allIds();
    await this.step('readwrite', async (tx) => {
      for (const { id, updatedAt } of everything) tx.objectStore('waiting').put({ target, id, updatedAt } satisfies Waiting);
    });
  }

  /** Drops the recordings of solves deleted over 30 days ago. The rest stays, so a restore can't revive them. */
  async clearOldDeleted(now = Date.now()): Promise<void> {
    const old = (await this.all()).filter(({ deletedAt }) => deletedAt !== null && now - deletedAt > KEEP_DELETED_MS);
    if (!old.length) return;
    await this.step('readwrite', async (tx) => { for (const { id } of old) tx.objectStore('recordings').delete(id); });
  }

  setting<T>(key: string): Promise<T | undefined> {
    return this.step('readonly', (tx) => asPromise<T | undefined>(tx.objectStore('settings').get(key)));
  }

  set(key: string, value: unknown): Promise<void> {
    return this.step('readwrite', async (tx) => {
      if (value === undefined) tx.objectStore('settings').delete(key);
      else tx.objectStore('settings').put(value, key);
    });
  }
}
