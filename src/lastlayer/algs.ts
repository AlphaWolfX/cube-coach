import { SOLVING_HOLD, algTurns } from '../cube/hold';
import type { Turn } from '../cube/state';
import { tidy } from './turns';

/** Short pieces worth learning as one motion. */
const TRIGGERS: Record<string, string> = {
  "R U R' U'": 'sexy move',
  "U R U' R'": 'sexy move backwards',
  "L' U' L U": 'left sexy move',
  "r U R' U'": 'wide sexy move',
  "R' F R F'": 'sledgehammer',
  "F R' F' R": 'sledgehammer backwards',
  "r' F R F'": 'wide sledgehammer',
  "R U R' U R U2 R'": 'Sune',
  "R U2 R' U' R U' R'": 'Antisune',
  "R' U' R U' R' U2 R": 'back Sune',
  "r U R' U R U2 r'": 'wide Sune',
  "r U2 R' U' R U' r'": 'wide Antisune',
  "r' U' R U' R' U2 r": 'wide back Sune',
};

export interface Chunk { text: string; name: string | null }

export interface Written {
  /** As it's turned, in held names: neighbouring turns of one side are already joined. */
  text: string;
  /** The same algorithm in the pieces worth learning. */
  chunks: readonly Chunk[];
  /** Turns the cube reports. A slice counts as two. */
  turns: number;
  /** Movements of the hands: a slice counts as one, and turning the whole cube as none. */
  moves: number;
}

export interface Alg extends Written {
  /** The same turns as an algorithm before it in the list, held another way. Not worth offering as a different one. */
  sameTurns: boolean;
}

const NAME = /^([URFDLBurfdlbMESxyz])(2|')?$/;

/** Joins neighbouring turns with the same name, such as R' R' into R2. */
function join(tokens: readonly string[]): string {
  const joined: [string, number][] = [];
  for (const token of tokens) {
    const [, name, amount] = NAME.exec(token)!;
    const quarters = amount === '2' ? 2 : amount ? 3 : 1;
    const last = joined.at(-1);
    if (last?.[0] === name) last[1] = (last[1] + quarters) % 4;
    else joined.push([name, quarters]);
    if (joined.at(-1)![1] === 0) joined.pop();
  }
  return joined.map(([name, quarters]) => name + ['', '', '2', "'"][quarters]).join(' ');
}

const words = (text: string) => text.split(' ').filter(Boolean);
const LONGEST_FIRST = Object.keys(TRIGGERS).map(words).sort((a, b) => b.length - a.length);

/** Marks the triggers in an algorithm written without [ ]. */
function markTriggers(written: string): string {
  const tokens = words(written);
  const parts: string[] = [];
  for (let i = 0; i < tokens.length;) {
    const found = LONGEST_FIRST.find((trigger) => trigger.every((turn, k) => tokens[i + k] === turn));
    parts.push(found ? `[${found.join(' ')}]` : tokens[i]);
    i += found?.length ?? 1;
  }
  return parts.join(' ');
}

/** Reads an algorithm. [ ] goes around chunks that aren't a trigger, or where a trigger would split it badly. */
export function readChunks(written: string): Written {
  const marked = written.includes('[') ? written : markTriggers(written);
  const chunks = marked.split(/[[\]]/).map((part) => part.trim()).filter(Boolean)
    .map((text): Chunk => ({ text, name: TRIGGERS[text] ?? null }));
  const text = join(chunks.flatMap((chunk) => words(chunk.text)));
  const moves = words(text).filter((word) => !/^[xyz]/.test(word)).length;
  return { text, chunks, turns: tidy(algTurns(text, SOLVING_HOLD)).length, moves };
}

/** An algorithm's turns in cube names, from a hold with yellow on top. */
export const turnsOf = (alg: Written, hold = SOLVING_HOLD): Turn[] => algTurns(alg.text, hold);

/** What to do in the fewest words: "Sexy move, sledgehammer", or "F, sexy move twice, F'". */
export function recipe({ chunks }: Pick<Written, 'chunks'>): string {
  const parts: { text: string; times: number }[] = [];
  for (const chunk of chunks) {
    const text = chunk.name ?? chunk.text;
    if (parts.at(-1)?.text === text) parts.at(-1)!.times++;
    else parts.push({ text, times: 1 });
  }
  const line = parts.map(({ text, times }) => text + ['', '', ' twice', ' three times'][times]).join(', ');
  return line[0] === line[0].toLowerCase() && chunks[0].name ? line[0].toUpperCase() + line.slice(1) : line;
}
