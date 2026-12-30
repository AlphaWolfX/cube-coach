import { SOLVING_HOLD, readAlg } from '../cube/hold';
import { type Chunk, readChunks } from './algs';

const tokens = (text: string) => text.split(' ').filter((word) => word && !/^[xyz]/.test(word));

/**
 * An algorithm from one of its brackets on, for a cube held as it always is. Null for the first bracket, and if by then
 * the cube is held with another side up.
 */
export function fromBracket(chunks: readonly Chunk[], at: number): string | null {
  if (at <= 0 || at >= chunks.length) return null;
  const text = (some: readonly Chunk[]) => some.map((chunk) => chunk.text).join(' ');
  return readAlg(text(chunks.slice(0, at)), SOLVING_HOLD).at(-1)!.hold.up === SOLVING_HOLD.up ? text(chunks.slice(at)) : null;
}

/** A turn that went wrong: how many came before it, what was due and what was done. */
export interface Slip { step?: number; due?: string; did?: string }

/** The bracket that went wrong at least twice, and how. */
export function habitIn(chunks: readonly Chunk[], slips: readonly Slip[]): { bracket: number; said: string } | null {
  const turns = chunks.flatMap(({ text }, bracket) => tokens(text).map((turn) => ({ turn, bracket })));
  // Where a turn runs on into the next bracket, the steps can't be told apart.
  if (tokens(readChunks(chunks.map(({ text }) => `[${text}]`).join(' ')).text).length !== turns.length) return null;
  const found = slips.flatMap((slip) => {
    const at = turns[slip.step ?? -1];
    return at && at.turn === slip.due ? [{ ...slip, bracket: at.bracket }] : [];
  });
  const count = (list: readonly unknown[], one: unknown) => list.filter((other) => other === one).length;
  const brackets = found.map(({ bracket }) => bracket);
  const worst = found.toSorted((a, b) => count(brackets, b.bracket) - count(brackets, a.bracket))[0];
  if (!worst || count(brackets, worst.bracket) < 2) return null;
  const { bracket } = worst;
  const same = found.filter((one) => one.bracket === bracket).map(({ due, did }) => `${due}, not ${did}`);
  const often = same.toSorted((a, b) => count(same, b) - count(same, a))[0];
  return { bracket, said: `In (${chunks[bracket].text}) it’s ${often}.` };
}
