import type { Entry } from '../solve/solve';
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

/** Files are about this big at most, so that thousands of imported solves don't become hundreds of files. */
const FILE_LENGTH = 1_000_000;
const READ_AT_ONCE = 100;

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
    let [text, inside]: [string, Entry[]] = ['', []];
    const save = async () => {
      if (!inside.length) return;
      await this.target.save(text);
      await this.store.backedUp(this.target.id, inside);
      [text, inside] = ['', []];
    };
    for (let i = 0; i < ids.length; i += READ_AT_ONCE) {
      for (const entry of await this.store.entries(ids.slice(i, i + READ_AT_ONCE))) {
        const line = toText([entry]);
        if (text.length + line.length > FILE_LENGTH) await save();
        text += line;
        inside.push(entry);
      }
    }
    await save();
  }

  /**
   * For copies on this device: brings everything back if that never worked before, because the database is new
   * or was cleared. It's tried until it works, also when there are solves again by then. True if it was needed.
   */
  async restoreOnce(): Promise<boolean> {
    const key = `restored-${this.target.id}`;
    if (await this.store.setting(key)) return false;
    await this.restore();
    await this.store.set(key, true);
    return true;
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
