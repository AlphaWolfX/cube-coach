import type { Entry, NoteEntry, SolveEntry } from '../solve/solve';

/** Backups and exports are plain text: one solve or note per line, readable without this app. */
export const toText = (entries: readonly Entry[]): string =>
  entries.map((entry) => `${JSON.stringify({ v: 1, ...entry })}\n`).join('');

export interface Parsed { entries: Entry[]; /** Lines that couldn't be read. */ damaged: number }

const isDated = <T extends { id: string; at: string; updatedAt: number }>(item: T | undefined): item is T =>
  typeof item?.id === 'string' && typeof item.at === 'string' && typeof item.updatedAt === 'number';

export function fromText(text: string): Parsed {
  const entries: Entry[] = [];
  let damaged = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const { solve, recording = null, note } = JSON.parse(line) as Partial<SolveEntry & NoteEntry>;
      if (isDated(note) && typeof note.kind === 'string') entries.push({ note });
      else if (isDated(solve) && typeof solve.time === 'number') entries.push({ solve, recording });
      else damaged++;
    } catch {
      damaged++;
    }
  }
  return { entries, damaged };
}

/** Sorts by time and never repeats, even across devices. */
export const backupName = (now = new Date()): string =>
  `${now.toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}.jsonl`;
