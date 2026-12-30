import { computed, signal } from '@preact/signals';
import type { Penalty, Recording, Solve, SolveEntry } from '../solve/solve';
import { Spare } from '../storage/spare';
import { KEEP_DELETED_MS, type Store } from '../storage/store';

/** Where the solve that's running is written down. */
const UNFINISHED = 'unfinishedSolve';

interface Waiting { solve: Solve; recording: Recording; failed: boolean }

/** Every solve in memory, kept the same as what's stored. */
export class Library {
  /** False until the stored solves have been read. */
  readonly loaded = signal(false);
  /** How often everything was read again, for example after a backup was restored. */
  readonly reloads = signal(0);
  /** Why they couldn't be. Solves made in the meantime are here and are stored if possible. */
  readonly problem = signal('');
  readonly solves = signal<readonly Solve[]>([]);
  /** How many solves couldn't be stored. They're kept here and tried again. */
  readonly unsaved = signal(0);
  /** Newest first, without deleted ones. */
  readonly current = computed(() => this.solves.value.filter((solve) => solve.deletedAt === null));
  /** Those that can still be brought back. */
  readonly deleted = computed(() => this.solves.value.filter(({ deletedAt }) =>
    deletedAt !== null && Date.now() - deletedAt < KEEP_DELETED_MS));

  /** Not stored yet, or not successfully. */
  private waiting: Waiting[] = [];
  /** The running solve that's written down, if it's from this time the app was open. */
  private unfinished: string | null = null;

  /** `saved` is called after anything was stored, so it can be backed up. */
  constructor(private readonly store: Store, private readonly saved: () => void, private readonly spare = new Spare(store.name)) {}

  /** Solves that aren't stored yet, for an export: that may be the only way left to get them out. */
  get notStored(): SolveEntry[] { return this.waiting.map(({ solve, recording }) => ({ solve, recording })); }

  find(id: string): Solve | undefined { return this.solves.value.find((solve) => solve.id === id); }

  recording(id: string): Promise<Recording | null> {
    const waiting = this.waiting.find(({ solve }) => solve.id === id);
    return waiting ? Promise.resolve(waiting.recording) : this.store.recording(id);
  }

  async reload(): Promise<void> {
    let stored: Solve[];
    try {
      stored = await this.store.all();
    } catch (error) {
      this.problem.value = `Saved solves couldn’t be opened: ${(error as Error).message}`;
      throw error;
    }
    const waiting = this.waiting.map(({ solve }) => solve);
    this.solves.value = [...waiting.filter((solve) => !stored.some(({ id }) => id === solve.id)), ...stored];
    this.loaded.value = true;
    this.reloads.value++;
    this.problem.value = '';
  }

  async add(solve: Solve, recording: Recording): Promise<void> {
    // First of all, because the app may be closed on the last turn.
    this.spare.put({ solve, recording });
    this.solves.value = [solve, ...this.solves.peek()];
    this.waiting.push({ solve, recording, failed: false });
    await this.saveUnsaved();
  }

  /** Tries to store whatever isn't yet. */
  async saveUnsaved(): Promise<void> {
    for (const entry of [...this.waiting]) {
      const { solve } = entry;
      try {
        await this.store.add(solve, entry.recording);
        // Changed while it was being stored: that has to be stored too.
        if (entry.solve !== solve) await this.store.merge([entry]);
      } catch (error) {
        console.error(error);
        entry.failed = true;
        continue;
      }
      this.waiting = this.waiting.filter((other) => other !== entry);
      this.spare.drop(solve.id);
      if (solve.id === this.unfinished) this.keepUnfinished(null);
      this.saved();
    }
    this.unsaved.value = this.waiting.filter(({ failed }) => failed).length;
  }

  setPenalty(id: string, penalty: Penalty): Promise<void> { return this.change(id, { penalty }); }
  remove(id: string): Promise<void> { return this.change(id, { deletedAt: Date.now() }); }
  bringBack(id: string): Promise<void> { return this.change(id, { deletedAt: null }); }

  /** Writes down the solve that's running, or forgets it with null. */
  keepUnfinished(entry: SolveEntry | null): void {
    this.unfinished = entry && entry.solve.id;
    this.store.set(UNFINISHED, entry ?? undefined).catch(console.error);
  }

  /**
   * Brings back a solve that was running when the app was closed, as a DNF. If it did end, that one stays as it is,
   * and any that ended without being stored are stored now.
   */
  async recoverUnfinished(): Promise<void> {
    await this.recoverSpare();
    const entry = await this.store.setting<SolveEntry>(UNFINISHED);
    if (!entry || entry.solve.id === this.unfinished || this.waiting.some(({ solve }) => solve.id === entry.solve.id)) return;
    if (await this.store.merge([entry])) await this.reload();
    this.keepUnfinished(null);
    this.saved();
  }

  private async recoverSpare(): Promise<void> {
    let changed = 0;
    for (const { solve, recording } of this.spare.all()) {
      if (this.waiting.some((entry) => entry.solve.id === solve.id) || !recording) continue;
      const here = this.find(solve.id);
      try {
        if (!here || here.updatedAt < solve.updatedAt) changed += await this.store.merge([{ solve, recording }]);
        this.spare.drop(solve.id);
      } catch (error) {
        // Still no room. It's shown all the same, and tried again.
        console.error(error);
        this.waiting.push({ solve, recording, failed: true });
        this.solves.value = [solve, ...this.solves.peek().filter(({ id }) => id !== solve.id)].sort((a, b) => (a.at < b.at ? 1 : -1));
      }
    }
    this.unsaved.value = this.waiting.filter(({ failed }) => failed).length;
    if (!changed) return;
    await this.reload();
    this.saved();
  }

  /** Rejects if it couldn't be done, and then nothing has changed. */
  private async change(id: string, change: Partial<Pick<Solve, 'penalty' | 'deletedAt'>>): Promise<void> {
    if (this.waiting.length) await this.saveUnsaved();
    const waiting = this.waiting.find((entry) => entry.solve.id === id);
    const solve = waiting ? { ...waiting.solve, ...change, updatedAt: Math.max(Date.now(), waiting.solve.updatedAt + 1) }
      : await this.store.change(id, change);
    // It's stored with the change, once that works again.
    if (waiting) {
      waiting.solve = solve;
      this.spare.put({ solve, recording: waiting.recording });
    }
    this.solves.value = this.solves.peek().map((old) => (old.id === id ? solve : old));
    if (!waiting) this.saved();
  }
}
