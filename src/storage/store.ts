import type { Entry, Recording, Solve } from '../solve/solve';

const DAY_MS = 86_400_000;
/** Deleted solves can be brought back for this long. */
export const KEEP_DELETED_MS = 30 * DAY_MS;

interface Waiting { target: string; id: string; updatedAt: number }

const asPromise = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/**
 * Solves on this device. Everything saved or changed is also queued for each
 * backup, in the same step, so nothing can be saved without being backed up later.
 */
export class Store {
  private db: Promise<IDBDatabase> | null = null;

  constructor(private readonly name: string, private readonly targets: readonly string[] = []) {}

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(this.name, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('solves', { keyPath: 'id' });
        db.createObjectStore('recordings', { keyPath: 'id' });
        db.createObjectStore('waiting', { keyPath: ['target', 'id'] });
        db.createObjectStore('settings');
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        db.onclose = () => { this.db = null; };
        resolve(db);
      };
    });
    this.db.catch(() => { this.db = null; });
    return this.db;
  }

  /** Runs one all-or-nothing step. iPhone sometimes drops the database in the background, so try twice. */
  private async step<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    const attempt = async () => {
      const db = await this.open();
      const tx = db.transaction(['solves', 'recordings', 'waiting', 'settings'], mode, { durability: 'strict' });
      const finished = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('Saving was interrupted.'));
      });
      finished.catch(() => {});
      let value: T;
      try {
        value = await work(tx);
      } catch (error) {
        try { tx.abort(); } catch { /* already over */ }
        throw error;
      }
      await finished;
      return value;
    };
    try {
      return await attempt();
    } catch {
      const old = this.db;
      this.db = null;
      await old?.then((db) => db.close()).catch(() => {});
      return attempt();
    }
  }

  private put(tx: IDBTransaction, { solve, recording }: Entry, targets: readonly string[]): void {
    tx.objectStore('solves').put(solve);
    if (recording) tx.objectStore('recordings').put(recording);
    for (const target of targets) {
      tx.objectStore('waiting').put({ target, id: solve.id, updatedAt: solve.updatedAt } satisfies Waiting);
    }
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

  entries(ids: readonly string[]): Promise<Entry[]> {
    return this.step('readonly', async (tx) => {
      const found = await Promise.all(ids.map(async (id) => ({
        solve: await asPromise<Solve | undefined>(tx.objectStore('solves').get(id)),
        recording: (await asPromise<Recording | undefined>(tx.objectStore('recordings').get(id))) ?? null,
      })));
      return found.filter((entry): entry is Entry => entry.solve !== undefined);
    });
  }

  /**
   * Adds solves from a backup or file. The later copy of each solve wins, so this
   * never undoes newer changes. Returns how many were new or updated.
   */
  merge(entries: readonly Entry[], from?: string): Promise<number> {
    return this.step('readwrite', async (tx) => {
      let changed = 0;
      for (const entry of entries) {
        const { id } = entry.solve;
        const mine = await asPromise<Solve | undefined>(tx.objectStore('solves').get(id));
        if (!mine || entry.solve.updatedAt > mine.updatedAt) {
          this.put(tx, entry, this.targets.filter((target) => target !== from));
          if (from) tx.objectStore('waiting').delete([from, id]);
          changed++;
        } else if (entry.recording && !(await asPromise(tx.objectStore('recordings').count(id)))) {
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

  /** Marks solves as backed up, unless they changed again in the meantime. */
  backedUp(target: string, solves: readonly Solve[]): Promise<void> {
    return this.step('readwrite', async (tx) => {
      const waiting = tx.objectStore('waiting');
      for (const { id, updatedAt } of solves) {
        const item = await asPromise<Waiting | undefined>(waiting.get([target, id]));
        if (item?.updatedAt === updatedAt) waiting.delete([target, id]);
      }
    });
  }

  /** Queues everything again, for a backup that starts out empty. */
  async queueAll(target: string): Promise<void> {
    const solves = await this.all();
    await this.step('readwrite', async (tx) => {
      for (const { id, updatedAt } of solves) tx.objectStore('waiting').put({ target, id, updatedAt } satisfies Waiting);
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
