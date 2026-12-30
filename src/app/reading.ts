import { ImportError, type ImportSession, readCsTimer } from '../progress';
import type { Entry, Solve } from '../solve/solve';
import { fromText } from '../storage/format';

/** Solves that belong together in a file: a csTimer session, or everything in one of this app's own files. */
export interface FileSession extends Pick<ImportSession, 'name' | 'ordinary'> {
  solves: number;
  entries: Entry[];
}

/** What's in a file someone wants to bring in, or why it can't be read. */
export interface FileContents {
  problem?: string;
  sessions: FileSession[];
  /** Solves in it that are here already, as far as it's known before storing them. */
  known: number;
  /** Other puzzles, practice of single steps, and whatever couldn't be read. */
  skipped: number;
}

/** Reads this app's own export or one from csTimer. `here` is every solve on this device, deleted ones too. */
export function readSolveFile(text: string, here: readonly Solve[]): FileContents {
  if (/^\{"v":\d/m.test(text)) {
    const { entries, damaged } = fromText(text);
    const solves = entries.filter((entry) => 'solve' in entry).length;
    return { sessions: entries.length ? [{ name: '', ordinary: true, solves, entries }] : [], known: 0, skipped: damaged };
  }
  try {
    const { sessions, known, skipped } = readCsTimer(text, here);
    return {
      sessions: sessions.map(({ name, ordinary, entries, comments }) => ({ name, ordinary, solves: entries.length, entries: [...entries, ...comments] })),
      known, skipped,
    };
  } catch (error) {
    if (!(error instanceof ImportError)) throw error;
    return { problem: error.message, sessions: [], known: 0, skipped: 0 };
  }
}
