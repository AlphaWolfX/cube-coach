import { type Hold, readAlg, rotateHold } from '../cube/hold';
import { type Turn, formatTurn } from '../cube/state';

const keyOf = ({ up, front }: Hold) => up + front;
export const sameHold = (a: Hold, b: Hold): boolean => a.up === b.up && a.front === b.front;

/** One way to name a move made from a certain hold, and how the cube is held after it. */
export interface Naming { text: string; after: Hold; kind: 'outer' | 'wide' | 'slice' | 'both' }

const AMOUNTS = ['', '2', "'"];
const turnsKey = (turns: readonly Turn[]) => turns.map(formatTurn).sort().join(' ');

/** Every named turn from one hold, by what the cube reports for it. */
const namesFrom = new Map<string, Map<string, Naming[]>>();

/**
 * All the ways to name what the cube reported: `R` or a wide `l`, `M` or two sides at once.
 * They differ in what the middle of the cube did, which only the gyro shows.
 */
export function namings(turns: readonly Turn[], hold: Hold): Naming[] {
  let names = namesFrom.get(keyOf(hold));
  if (!names) {
    names = new Map();
    for (const letter of 'RUFDLBrufdlbMES') {
      for (const amount of AMOUNTS) {
        const [step] = readAlg(letter + amount, hold);
        const kind = 'MES'.includes(letter) ? 'slice' : letter === letter.toUpperCase() ? 'outer' : 'wide';
        const key = turnsKey(step.turns);
        names.set(key, [...(names.get(key) ?? []), { text: step.text, after: step.hold, kind }]);
      }
    }
    namesFrom.set(keyOf(hold), names);
  }
  const found = names.get(turnsKey(turns)) ?? [];
  if (turns.length === 1) return found;
  const each = turns.map((turn) => names.get(turnsKey([turn]))!.find(({ kind }) => kind === 'outer')!.text);
  return [...found, { text: each.sort((a, b) => 'RUFLDB'.indexOf(a[0]) - 'RUFLDB'.indexOf(b[0])).join(' '), after: hold, kind: 'both' }];
}

/**
 * The likeliest name where no gyro says what the middle did: two opposite sides at once are a slice, except the top
 * with the bottom, which is how those two are often turned.
 */
export function likeliest(turns: readonly Turn[], hold: Hold): Naming {
  const all = namings(turns, hold);
  const order = turns.length > 1 ? (all.some(({ kind, text }) => kind === 'both' && /[UD]/.test(text)) ? ['both', 'slice'] : ['slice', 'both']) : ['outer'];
  return order.flatMap((kind) => all.filter((one) => one.kind === kind))[0] ?? all[0];
}

const TURNS_OF_CUBE = (['x', 'y', 'z'] as const).flatMap((axis) =>
  ([1, 2, 3] as const).map((quarters) => ({ text: axis + AMOUNTS[quarters - 1], turn: (hold: Hold) => rotateHold(hold, axis, quarters) })));

/** Turning the whole cube from one hold to another, such as `y'` or `x y2`. Empty if they're the same. */
export function rotationText(from: Hold, to: Hold): string {
  if (sameHold(from, to)) return '';
  const single = TURNS_OF_CUBE.find(({ turn }) => sameHold(turn(from), to));
  if (single) return single.text;
  for (const first of TURNS_OF_CUBE) {
    const second = TURNS_OF_CUBE.find(({ turn }) => sameHold(turn(first.turn(from)), to));
    if (second) return `${first.text} ${second.text}`;
  }
  throw new Error('Two rotations reach every hold');
}
