import type { Penalty, Recording, Solve, SolveEntry } from './solve/solve';
import type { Store } from './storage/store';

/** Every solve in memory, kept the same as what's stored. */
export class Library {
  solves: Solve[] = [];
  /** Solves that couldn't be stored yet. They're kept here and tried again. */
  unsaved: SolveEntry[] = [];

  constructor(private readonly store: Store, private readonly changed: () => void, private readonly saved: () => void) {}

  /** Newest first, without deleted ones. */
  get current(): Solve[] { return this.solves.filter((solve) => solve.deletedAt === null); }

  async reload(): Promise<void> {
    const stored = await this.store.all();
    const waiting = this.unsaved.map(({ solve }) => solve);
    this.solves = [...waiting.filter((solve) => !stored.some(({ id }) => id === solve.id)), ...stored];
    this.changed();
  }

  async add(solve: Solve, recording: Recording): Promise<void> {
    this.solves = [solve, ...this.solves];
    this.unsaved.push({ solve, recording });
    this.changed();
    await this.saveUnsaved();
  }

  async saveUnsaved(): Promise<void> {
    for (const entry of [...this.unsaved]) {
      try {
        await this.store.add(entry.solve, entry.recording!);
        this.unsaved = this.unsaved.filter((other) => other !== entry);
        this.saved();
      } catch (error) {
        console.error(error);
      }
    }
    this.changed();
  }

  setPenalty(id: string, penalty: Penalty): Promise<void> { return this.change(id, { penalty }); }
  remove(id: string): Promise<void> { return this.change(id, { deletedAt: Date.now() }); }
  bringBack(id: string): Promise<void> { return this.change(id, { deletedAt: null }); }

  private async change(id: string, change: Partial<Pick<Solve, 'penalty' | 'deletedAt'>>): Promise<void> {
    if (this.unsaved.length) await this.saveUnsaved();
    const solve = await this.store.change(id, change);
    this.solves = this.solves.map((old) => (old.id === id ? solve : old));
    this.saved();
    this.changed();
  }
}
