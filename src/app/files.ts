import { batch, signal } from '@preact/signals';
import { toText } from '../storage/format';
import type { Store } from '../storage/store';
import type { AskCoach } from './answers';
import type { Library } from './library';
import type { FileSession } from './reading';
import { plural } from './words';

/** Gives a file to the person and says where it went. */
export type ShareFile = (name: string, text: string) => Promise<string>;

export interface SolveFilesOptions {
  store: Store;
  library: Library;
  ask: AskCoach;
  share: ShareFile;
  /** Called after anything was stored, so it can be backed up. */
  saved: () => void;
}

/** Bringing in solves from a file, and giving out everything as one. */
export class SolveFiles {
  readonly busy = signal<'import' | 'export' | null>(null);
  /** How the last one went. */
  readonly outcome = signal<{ asked: 'import' | 'export'; text: string } | null>(null);
  /** Set while the person has to say which sessions to bring in, because some don't look like ordinary solves. */
  readonly choosing = signal<readonly FileSession[] | null>(null);
  private skipped = 0;

  constructor(private readonly options: SolveFilesOptions) {}

  /** Reads this app's own export or one from csTimer, and brings in what's new. Importing twice adds nothing. */
  import(file: Pick<File, 'text'>): Promise<void> {
    return this.work('import', async () => {
      const { ask, library } = this.options;
      const { problem, sessions, known, skipped } = await ask('readSolveFile', await file.text(), library.solves.peek());
      if (problem) return problem;
      if (!sessions.length) return known ? 'You already have every solve in it.' : 'There are no 3×3 solves in that file.';
      this.skipped = skipped;
      if (sessions.every(({ ordinary }) => ordinary)) return this.store(sessions);
      this.choosing.value = sessions;
      return '';
    });
  }

  /** Brings in these of the sessions that were asked about, or none. */
  choose(sessions: readonly FileSession[]): Promise<void> {
    this.choosing.value = null;
    return this.work('import', async () => (sessions.length ? this.store(sessions) : ''));
  }

  export(): Promise<void> {
    return this.work('export', async () => {
      const { store, library } = this.options;
      const { notStored } = library;
      const everything = (await store.everything()).filter((entry) => !('solve' in entry && notStored.some(({ solve }) => solve.id === entry.solve.id)));
      everything.push(...notStored);
      if (!everything.length) return 'There’s nothing to export yet.';
      return this.options.share(`cube-coach-${new Date().toISOString().slice(0, 10)}.jsonl`, toText(everything));
    });
  }

  private async store(sessions: readonly FileSession[]): Promise<string> {
    const { store, library, saved } = this.options;
    const before = library.solves.peek().length;
    // In one go: either all of it is stored or none is.
    const changed = await store.merge(sessions.flatMap(({ entries }) => entries));
    await library.reload();
    if (changed) saved();
    const added = library.solves.peek().length - before;
    return [
      added ? `${plural(added, 'solve')} added.` : changed ? 'Up to date.' : 'You already have every solve in it.',
      this.skipped && `${plural(this.skipped, 'line')} ${this.skipped === 1 ? 'wasn’t a 3×3 solve' : 'weren’t 3×3 solves'}.`,
    ].filter(Boolean).join(' ');
  }

  /** One thing at a time. */
  private async work(asked: 'import' | 'export', action: () => Promise<string>): Promise<void> {
    if (this.busy.peek()) return;
    batch(() => { this.busy.value = asked; this.outcome.value = null; });
    const text = await action().catch((error: unknown) => {
      console.error(error);
      return 'That didn’t work, and nothing was changed. Try again.';
    });
    batch(() => { this.busy.value = null; this.outcome.value = text ? { asked, text } : null; });
  }
}
