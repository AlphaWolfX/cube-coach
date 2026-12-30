import type { Entry, NoteEntry, Recording, Solve, SolveEntry } from '../solve/solve';

/** Backups and exports are plain text: one solve or note per line, readable without this app. */
export const toText = (entries: readonly Entry[]): string =>
  entries.map((entry) => `${JSON.stringify({ v: 1, ...entry })}\n`).join('');

export interface Parsed { entries: Entry[]; /** Lines that couldn't be read. */ damaged: number }

const isDated = <T extends { id: string; at: string; updatedAt: number; deletedAt: number | null }>(item: T | null | undefined): item is T =>
  typeof item?.id === 'string' && !!item.id && typeof item.at === 'string' && !Number.isNaN(Date.parse(item.at))
  && Number.isFinite(item.updatedAt) && (item.deletedAt === null || Number.isFinite(item.deletedAt));

/** A page that lists solves relies on all of this, so a file changed by hand can't break it. */
const isSolve = (solve: Solve | null | undefined): solve is Solve =>
  isDated(solve) && Number.isFinite(solve.time) && solve.time >= 0 && ['', '+2', 'DNF'].includes(solve.penalty);

const isRecordingOf = ({ id }: Solve, recording: Recording | null | undefined): recording is Recording =>
  recording?.id === id && typeof recording.start === 'string' && typeof recording.turns === 'string' && Array.isArray(recording.times) && Array.isArray(recording.tilt);

export function fromText(text: string): Parsed {
  const entries: Entry[] = [];
  let damaged = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const { solve, recording, note } = JSON.parse(line) as Partial<SolveEntry & NoteEntry>;
      if (isDated(note) && typeof note.kind === 'string') entries.push({ note });
      else if (isSolve(solve)) entries.push({ solve, recording: isRecordingOf(solve, recording) ? recording : null });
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
