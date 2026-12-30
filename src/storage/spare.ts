import type { SolveEntry } from '../solve/solve';
import { fromText, toText } from './format';

/** Where a browser keeps short texts. It's apart from the database, so it still works when that's full or broken. */
type Shelf = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

/** Reaching for it can already fail, where a browser blocks it. */
const usual = (): Shelf | undefined => { try { return globalThis.localStorage; } catch { return undefined; } };

/**
 * A second place for solves that have ended but aren't stored yet. Writing here is done at once, so a solve
 * is safe even if the app is closed on its last turn, or if the database takes nothing more.
 */
export class Spare {
  private readonly prefix: string;

  constructor(name: string, private readonly shelf = usual()) { this.prefix = `${name}:unsaved:`; }

  put(entry: SolveEntry): void {
    // Only a safety net: the database comes next, and says so if that fails too.
    try { this.shelf?.setItem(this.prefix + entry.solve.id, toText([entry])); } catch (error) { console.error(error); }
  }

  drop(id: string): void {
    try { this.shelf?.removeItem(this.prefix + id); } catch (error) { console.error(error); }
  }

  /** Oldest first. */
  all(): SolveEntry[] {
    const { shelf } = this;
    try {
      const keys = Array.from({ length: shelf?.length ?? 0 }, (_, i) => shelf!.key(i)!).filter((key) => key.startsWith(this.prefix));
      return keys.flatMap((key) => fromText(shelf!.getItem(key) ?? '').entries).filter((entry) => 'solve' in entry)
        .sort((a, b) => (a.solve.at < b.solve.at ? -1 : 1));
    } catch (error) {
      console.error(error);
      return [];
    }
  }
}
