import type { Face, Turn } from '../cube/state';

/** The last layer in cube names: the yellow side. */
export const TOP: Face = 'D';

const AXES: readonly (readonly [Face, Face])[] = [['U', 'D'], ['R', 'L'], ['F', 'B']];

/** Turns of two opposite sides. They don't affect each other, so their order means nothing. */
interface Pair { axis: number; quarters: [number, number] }

function pairs(turns: readonly Turn[]): Pair[] {
  const list: Pair[] = [];
  for (const { face, quarters } of turns) {
    const axis = AXES.findIndex((sides) => sides.includes(face));
    const side = AXES[axis].indexOf(face);
    let last = list.at(-1);
    if (last?.axis !== axis) list.push(last = { axis, quarters: [0, 0] });
    last.quarters[side] = (last.quarters[side] + quarters) % 4;
    if (last.quarters.every((q) => q === 0)) list.pop();
  }
  return list;
}

const flat = (list: readonly Pair[]): Turn[] => list.flatMap(({ axis, quarters }) =>
  AXES[axis].map((face, side) => ({ face, quarters: quarters[side] as Turn['quarters'] })).filter((turn) => turn.quarters > 0));

/**
 * The same turns with slips undone, quarters joined into halves, and opposite sides in a fixed order.
 * Its length is the number of turns used. A slice counts as two, because that's what the cube reports.
 */
export const tidy = (turns: readonly Turn[]): Turn[] => flat(pairs(turns));

/** How many of these a person would count: the two sides of a slice are one. */
export const handTurns = (turns: readonly Turn[]): number => pairs(turns).reduce((sum, { axis, quarters: [one, other] }) =>
  sum + (axis && one && other && one + other === 4 ? 1 : Number(one > 0) + Number(other > 0)), 0);

/** The tidied turns without top turns at either end: what makes an algorithm that algorithm. */
export function core(turns: readonly Turn[]): Turn[] {
  const list = pairs(turns);
  const top = AXES.findIndex((sides) => sides.includes(TOP));
  // A last top turn can land before the other half of its pair, so look inside the pair too.
  for (const end of [list[0], list.at(-1)]) if (end?.axis === top) end.quarters[AXES[top].indexOf(TOP)] = 0;
  return flat(list);
}

/** The same text for the same algorithm from the same hold, whatever slips and top turns came with it. */
export const signature = (turns: readonly Turn[]): string => core(turns).map(({ face, quarters }) => face + quarters).join('');
