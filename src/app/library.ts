import { computed, signal } from '@preact/signals';
import type { Penalty, Recording, Solve, SolveEntry } from '../solve/solve';
import { KEEP_DELETED_MS, type Store } from '../storage/store';

/** Every solve in memory, kept the same as what's stored. */
export class Library {
  /** False until the stored solves have been read. */
  readonly loaded = signal(false);
  readonly solves = signal<readonly Solve[]>([]);
  /** Solves that couldn't be stored yet. They're kept here and tried again. */
  readonly unsaved = signal<readonly SolveEntry[]>([]);
  /** Newest first, without deleted ones. */
  readonly current = computed(() => this.solves.value.filter((solve) => solve.deletedAt === null));
  /** Those that can still be brought back. */
  readonly deleted = computed(() => this.solves.value.filter(({ deletedAt }) =>
    deletedAt !== null && Date.now() - deletedAt < KEEP_DELETED_MS));

  /** `saved` is called after anything was stored, so it can be backed up. */
  constructor(private readonly store: Store, private readonly saved: () => void) {}

  find(id: string): Solve | undefined { return this.solves.value.find((solve) => solve.id === id); }

  recording(id: string): Promise<Recording | null> {
    const waiting = this.unsaved.peek().find(({ solve }) => solve.id === id);
    return waiting ? Promise.resolve(waiting.recording) : this.store.recording(id);
  }

  async reload(): Promise<void> {
    const stored = await this.store.all();
    const waiting = this.unsaved.peek().map(({ solve }) => solve);
    this.solves.value = [...waiting.filter((solve) => !stored.some(({ id }) => id === solve.id)), ...stored];
    this.loaded.value = true;
  }

  async add(solve: Solve, recording: Recording): Promise<void> {
    this.solves.value = [solve, ...this.solves.peek()];
    this.unsaved.value = [...this.unsaved.peek(), { solve, recording }];
    await this.saveUnsaved();
  }

  async saveUnsaved(): Promise<void> {
    for (const entry of this.unsaved.peek()) {
      try {
        await this.store.add(entry.solve, entry.recording!);
        this.unsaved.value = this.unsaved.peek().filter((other) => other !== entry);
        this.saved();
      } catch (error) {
        console.error(error);
      }
    }
  }

  setPenalty(id: string, penalty: Penalty): Promise<void> { return this.change(id, { penalty }); }
  remove(id: string): Promise<void> { return this.change(id, { deletedAt: Date.now() }); }
  bringBack(id: string): Promise<void> { return this.change(id, { deletedAt: null }); }

  private async change(id: string, change: Partial<Pick<Solve, 'penalty' | 'deletedAt'>>): Promise<void> {
    if (this.unsaved.peek().length) await this.saveUnsaved();
    const solve = await this.store.change(id, change);
    this.solves.value = this.solves.peek().map((old) => (old.id === id ? solve : old));
    this.saved();
  }
}
