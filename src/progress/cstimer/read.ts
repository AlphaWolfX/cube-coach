import type { Penalty } from '../../solve/solve';

/** Shown to the person as is. */
export class ImportError extends Error {}

/** One solve as csTimer has it. */
export interface Row {
  /** Milliseconds, without the usual 2 seconds of a +2. */
  time: number;
  penalty: Penalty;
  scramble: string;
  comment: string;
  /** Seconds since 1970, or 0 if unknown or impossible. */
  started: number;
  /** From a smart cube: R@0 U'@180, with milliseconds. */
  turns: string;
}

export interface Session {
  name: string;
  /** Whether it's meant for ordinary 3x3 solves, going by its scrambles and its name. */
  ordinary: boolean;
  /** Null for a solve that couldn't be read. */
  rows: (Row | null)[];
}

const NOT_AN_EXPORT = 'That isn’t a csTimer export.';

type Json = Record<string, unknown>;

/** Older versions saved some parts as text inside the text. */
const parsed = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);
const objectOf = (value: unknown): Json => (typeof value === 'object' && value !== null ? value as Json : {});
const textOf = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Dates outside this century are mistakes, and as good as none. */
const sensible = (seconds: number): number =>
  (seconds >= Date.UTC(2000) / 1_000 && seconds < Date.UTC(2100) / 1_000 ? Math.floor(seconds) : 0);

/** Some apps that copy this format give milliseconds. */
const secondsOf = (value: unknown): number => sensible(Number(value) > 1e11 ? Number(value) / 1_000 : Number(value));

/** `[[penalty, time, ...], scramble, comment, started, [turns, puzzle]]`. The penalty is 0, 2000 or -1. */
function readSolve(value: unknown): Row | null {
  if (!Array.isArray(value) || !Array.isArray(value[0])) return null;
  const [penalty, total] = value[0].map(Number);
  if (!Number.isFinite(penalty) || !Number.isFinite(total) || total < 0) return null;
  const smart: unknown[] = Array.isArray(value[4]) ? value[4] : [];
  return {
    time: Math.round(total) + Math.max(0, penalty - 2_000),
    penalty: penalty < 0 ? 'DNF' : penalty > 0 ? '+2' : '',
    scramble: textOf(value[1]),
    comment: textOf(value[2]),
    started: secondsOf(value[3]),
    turns: (smart[1] ?? '333') === '333' ? textOf(smart[0]) : '',
  };
}

/** Random scrambles, or ones typed in or from a competition or another player. */
const ORDINARY_TYPE = /^(333|333o|input|remote\w*)$/;
/** People also name sessions after what they're for. */
const OTHER_NAME = /\b(oh|one.?hand\w*|feet|\w*(bld|blind)\w*|fmc?|[24-7]x[24-7]\w*|sq\w*|pyra\w*|skewb|mega\w*|clock|cross|f2l|oll|pll|coll|cll|ell|zbll|ll)\b/i;

/** The text file with every session: `{session1: [...], session2: [...], properties: {...}}`. */
export function readText(text: string): Session[] {
  let sessions: [number: string, solves: unknown][];
  let info: Json;
  try {
    const data = objectOf(JSON.parse(text));
    info = objectOf(parsed(objectOf(parsed(data.properties)).sessionData));
    sessions = Object.entries(data).flatMap(([key, value]) => {
      const number = /^session(\d+)$/.exec(key)?.[1];
      return number ? [[number, parsed(value)]] : [];
    });
  } catch {
    throw new ImportError('That file is damaged. Export it from csTimer again.');
  }
  if (!sessions.length) throw new ImportError(NOT_AN_EXPORT);
  return sessions.map(([number, solves]) => {
    const { name = number, opt, scr, rank = number } = objectOf(info[number]);
    const type = String(objectOf(opt).scrType ?? scr ?? '333');
    return {
      name: String(name),
      ordinary: ORDINARY_TYPE.test(type) && !OTHER_NAME.test(String(name)),
      rows: Array.isArray(solves) ? solves.map(readSolve) : [],
      rank: Number(rank),
    };
  }).sort((a, b) => a.rank - b.rank);
}

/** 45.67, 1:02.34, 47.67+ (which includes the 2 seconds) or DNF(45.67). */
function readTime(text = ''): Pick<Row, 'time' | 'penalty'> | null {
  const match = /^(DNF\()?(?:(?:(\d+):)?(\d+):)?(\d+)\.(\d{2,3})\)?(\+)?$/.exec(text.trim());
  if (!match) return null;
  const [, dnf, hours = 0, minutes = 0, seconds, part, plus] = match;
  const time = (Number(hours) * 3_600 + Number(minutes) * 60 + Number(seconds)) * 1_000 + Number(part.padEnd(3, '0'));
  return { time: plus ? time - 2_000 : time, penalty: dnf ? 'DNF' : plus ? '+2' : '' };
}

function readLocalDate(text = ''): number {
  const match = /^(\d+)-(\d+)-(\d+) (\d+):(\d+):(\d+)$/.exec(text.trim());
  if (!match) return 0;
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  return sensible(new Date(year, month - 1, day, hour, minute, second).getTime() / 1_000);
}

/**
 * Splits lines on semicolons. csTimer only puts quotes around text with a semicolon or line
 * break in it. Other quotes are part of a comment, such as a lone " for "same as above".
 */
function readCells(text: string): string[][] {
  const quotedCell = /"([^"]*(?:""[^"]*)*)"(?=;|\r?\n|$)/y;
  const plainCell = /[^;\r\n]*/y;
  // Lines end in \r\n, and those within a comment in \n, unless another program changed that.
  const nextSolve = text.includes('\r\n') ? /\r\n\d+;[^;\n]*;/ : /\n\d+;[^;\n]*;/;
  const lines: string[][] = [[]];
  for (let at = 0; at <= text.length; at++) {
    quotedCell.lastIndex = plainCell.lastIndex = at;
    const [all, quoted = ''] = quotedCell.exec(text) ?? [];
    // Two lone quotes, solves apart, aren't one long comment.
    const isQuoted = all !== undefined && /[;\n]/.test(quoted) && !nextSolve.test(quoted);
    const cell = isQuoted ? all : plainCell.exec(text)![0];
    lines[lines.length - 1].push(isQuoted ? quoted.replaceAll('""', '"') : cell);
    at += cell.length;
    if (text[at] === ';') continue;
    if (text[at] === '\r') at++;
    lines.push([]);
  }
  return lines;
}

/** A CSV holds one session, and doesn't say which. */
export function readCsv(text: string): Session[] {
  const [header, ...lines] = readCells(text);
  const [time, comment, scramble, date] = ['Time', 'Comment', 'Scramble', 'Date'].map((name) => header.indexOf(name));
  if (time < 0 || scramble < 0) throw new ImportError(NOT_AN_EXPORT);
  const rows = lines.filter((line) => line.length > 1).map((line) => {
    const read = readTime(line[time]);
    return read && { ...read, scramble: textOf(line[scramble]), comment: textOf(line[comment]), started: readLocalDate(line[date]), turns: '' };
  });
  return [{ name: '', ordinary: true, rows }];
}
