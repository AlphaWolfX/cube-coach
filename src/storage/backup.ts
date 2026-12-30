import { fromText, toText } from './format';
import type { Store } from './store';

/** Somewhere backups go. Files are only ever added, never changed, so every past backup is kept. */
export interface BackupTarget {
  readonly id: string;
  /** Resolves only once the text is safely stored. */
  save(text: string): Promise<void>;
  /** Every file saved so far. */
  load(progress?: (done: number, total: number) => void): Promise<string[]>;
}

/** Shown to the person as is. */
export class BackupError extends Error {}

const SOLVES_PER_FILE = 100;

export interface Restored { files: number; changed: number; damaged: number }

export class Backup {
  private running: Promise<void> | null = null;
  private again = false;

  constructor(private readonly store: Store, readonly target: BackupTarget) {}

  /** Copies everything that isn't backed up yet. */
  run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.copyWaiting();
      } while (this.again);
    })().finally(() => { this.running = null; });
    return this.running;
  }

  private async copyWaiting(): Promise<void> {
    const ids = (await this.store.waiting(this.target.id)).map(({ id }) => id);
    for (let i = 0; i < ids.length; i += SOLVES_PER_FILE) {
      const entries = await this.store.entries(ids.slice(i, i + SOLVES_PER_FILE));
      if (!entries.length) continue;
      await this.target.save(toText(entries));
      await this.store.backedUp(this.target.id, entries.map(({ solve }) => solve));
    }
  }

  /** Brings back every solve in the backup, keeping whatever is newer here. */
  async restore(progress?: (done: number, total: number) => void): Promise<Restored> {
    const texts = await this.target.load(progress);
    const restored = { files: texts.length, changed: 0, damaged: 0 };
    for (const text of texts) {
      const { entries, damaged } = fromText(text);
      restored.changed += await this.store.merge(entries, this.target.id);
      restored.damaged += damaged;
    }
    await this.store.clearOldDeleted();
    return restored;
  }
}
