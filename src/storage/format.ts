import type { Entry } from '../solve/solve';

/** Backups and exports are plain text: one solve per line, readable without this app. */
export const toText = (entries: readonly Entry[]): string =>
  entries.map((entry) => `${JSON.stringify({ v: 1, ...entry })}\n`).join('');

export interface Parsed { entries: Entry[]; /** Lines that couldn't be read. */ damaged: number }

export function fromText(text: string): Parsed {
  const entries: Entry[] = [];
  let damaged = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const { solve, recording = null } = JSON.parse(line) as Partial<Entry>;
      if (typeof solve?.id !== 'string' || typeof solve.at !== 'string' || typeof solve.time !== 'number'
        || typeof solve.updatedAt !== 'number') throw new Error('not a solve');
      entries.push({ solve, recording });
    } catch {
      damaged++;
    }
  }
  return { entries, damaged };
}

/** Sorts by time and never repeats, even across devices. */
export const backupName = (now = new Date()): string =>
  `${now.toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}.jsonl`;
