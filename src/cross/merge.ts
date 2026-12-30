import type { Face, Turn } from '../cube/state';
import { type Code, axisOf, codeOf, codesText } from './edges';

/** A turn as a person counts it, and the turns from the cube it's made of. */
export interface MergedTurn {
  code: Code;
  /** The first raw turn it's made of, and the one after the last. Turns of opposite sides can overlap. */
  from: number;
  to: number;
}

interface Part { face: Face; quarters: number; from: number; to: number }

/**
 * The cube reports quarter turns, so a half turn arrives as two, and turning
 * two opposite sides together arrives in any order. This puts them back
 * together: R L R becomes R2 L. Turns that undo each other disappear.
 */
export function mergeTurns(raw: readonly Turn[]): MergedTurn[] {
  const groups: { axis: number; parts: Part[] }[] = [];
  raw.forEach((turn, i) => {
    const axis = axisOf(codeOf(turn));
    if (groups.at(-1)?.axis !== axis) groups.push({ axis, parts: [] });
    const { parts } = groups.at(-1)!;
    const part = parts.find(({ face }) => face === turn.face);
    if (!part) {
      parts.push({ ...turn, from: i, to: i + 1 });
      return;
    }
    part.quarters = (part.quarters + turn.quarters) % 4;
    part.to = i + 1;
    if (part.quarters === 0) parts.splice(parts.indexOf(part), 1);
    if (!parts.length) groups.pop();
  });
  return groups.flatMap(({ parts }) => parts.map(({ face, quarters, from, to }) =>
    ({ code: codeOf({ face, quarters: quarters as Turn['quarters'] }), from, to })));
}

export const mergedText = (raw: readonly Turn[]): string => codesText(mergeTurns(raw).map(({ code }) => code));
