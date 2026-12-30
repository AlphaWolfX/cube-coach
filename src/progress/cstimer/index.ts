import { type NoteEntry, type Solve, type SolveEntry, countTurns } from '../../solve/solve';
import { UNDATED } from '../days';
import { isWholeCube, readRecording } from './check';
import { type Row, readCsv, readText } from './read';

export { ImportError } from './read';

export interface ImportSession {
  /** As named in csTimer. Empty for a CSV, which doesn't say. */
  name: string;
  /** Whether these look like ordinary 3x3 solves. If not, ask before importing them. */
  ordinary: boolean;
  /** Solves that aren't here yet, oldest first. Save them with `store.merge`. */
  entries: SolveEntry[];
  /** What was written next to them in csTimer, as notes of kind "comment". Save them the same way. */
  comments: NoteEntry[];
}

export interface Import {
  /** Only sessions with something new. */
  sessions: ImportSession[];
  /** Solves that are here already. */
  known: number;
  /** Other puzzles, practice of single steps, and anything that couldn't be read. */
  skipped: number;
}

/** A short code that's always the same for the same text (FNV-1a). */
function hash(text: string): string {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  return (value >>> 0).toString(36);
}

/** What a solve is recognised by, in both kinds of file. A CSV only has hundredths. */
const markOf = ({ time, scramble }: Pick<Solve, 'time' | 'scramble'>) => `${Math.floor(time / 10)}-${hash(scramble)}`;

const [QUARTER_HOUR, MOST_HOURS_APART] = [900, 26];
/** A CSV has local times. Read in another time zone, they're off by a number of quarter hours. */
const sameMoment = (a: number, b: number): boolean => (a - b) % QUARTER_HOUR === 0 && Math.abs(a - b) <= MOST_HOURS_APART * 3_600;

/** Seconds since 1970 for every solve. Ones without a date go just before the next that has one. */
function startTimes(rows: readonly (Row | null)[], fallback: number): number[] {
  const started = rows.map((row) => row?.started ?? 0);
  const last = started.findLastIndex(Boolean);
  let next = last < 0 ? fallback : started[last] + started.length - last;
  return started.reverse().map((seconds) => (next = seconds || next - 1)).reverse();
}

/**
 * Reads a csTimer export: the text file with every session, or a CSV of one. Solves get
 * the same ids every time, so importing twice adds nothing. `here` is every solve on this
 * device, including deleted ones, so that those stay deleted.
 */
export function readCsTimer(text: string, here: readonly Solve[] = []): Import {
  const clean = text.replace(/^\uFEFF/, '').trim();
  const sessions = clean.startsWith('{') ? readText(clean) : readCsv(clean);
  const ids = new Set(here.map(({ id }) => id));
  const moments = new Map<string, number[]>();
  for (const solve of here) {
    if (!solve.scramble) continue;
    const list = moments.get(markOf(solve)) ?? [];
    moments.set(markOf(solve), [...list, Math.floor(Date.parse(solve.at) / 1_000)]);
  }
  // Solves from before csTimer kept dates belong before everything else.
  const oldest = sessions.flatMap(({ rows }) => rows.flatMap((row) => row?.started || [])).reduce((a, b) => Math.min(a, b), Date.UTC(2015) / 1_000);

  // Solves with neither a date nor a scramble can only be told apart by counting equal times.
  const undated = new Map<string, number>();
  const result: Import = { sessions: [], known: 0, skipped: 0 };
  for (const { name, ordinary, rows } of sessions) {
    const session: ImportSession = { name, ordinary, entries: [], comments: [] };
    const started = startTimes(rows, oldest);
    rows.forEach((row, i) => {
      const turns = row?.scramble.split(/\s+/).filter(Boolean) ?? [];
      const isTurn = (turn: string) => /^[URFDLB][2']?$/.test(turn);
      // Without a scramble there's nothing to check, so go by the session.
      const wanted = row && (row.time > 0 || row.penalty === 'DNF')
        && (turns.length ? turns.every(isTurn) && isWholeCube(turns) : ordinary);
      if (!wanted) {
        result.skipped++;
        return;
      }

      const scramble = turns.join(' ');
      const mark = markOf({ time: row.time, scramble });
      let id = `${row.started ? `cstimer-${row.started}-` : UNDATED}${mark}`;
      if (!row.started) {
        const nth = (undated.get(mark) ?? 0) + 1;
        undated.set(mark, nth);
        if (nth > 1) id += `-${nth}`;
      }
      if (ids.has(id) || (scramble && moments.get(mark)?.some((moment) => sameMoment(moment, row.started)))) {
        result.known++;
        return;
      }
      ids.add(id);

      const recording = row.turns ? readRecording(id, { ...row, scramble }) : null;
      const at = new Date(started[i] * 1_000).toISOString();
      // As old as the solve itself, so that anything changed or deleted here stays that way.
      const updatedAt = row.started * 1_000;
      const solve: Solve = {
        id, at, time: row.time, penalty: row.penalty, scramble, turns: countTurns(recording?.turns ?? ''),
        thinking: 0, complete: recording !== null, updatedAt, deletedAt: null,
      };
      session.entries.push({ solve, recording });
      if (row.comment) {
        session.comments.push({ note: { id: `comment-${id}`, kind: 'comment', at, data: { solve: id, text: row.comment }, updatedAt, deletedAt: null } });
      }
    });
    if (session.entries.length) result.sessions.push(session);
  }
  return result;
}
