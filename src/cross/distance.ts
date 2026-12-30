import { type Cross, MOVES, SOLVED_CROSS, SPOTS, readCross } from './edges';

/** Every cross there is: 12 × 11 × 10 × 9 ways to place four edges, each flipped or not. */
export const CROSS_COUNT = 190_080;
const UNSEEN = 255;
const TWO_SPOTS = SPOTS ** 2;

/** Turns between one cross and all the others, a half turn counting as one. */
export interface Distances {
  /** From this cross. 8 at most. */
  of(cross: Cross): number;
  /** Every cross in order of distance, from 0 up to `CROSS_COUNT`. */
  nth(index: number): Cross;
  /** The first cross in that order which is this many turns away, and the one after the last. */
  ring(turns: number): readonly [from: number, to: number];
}

const keyOf = (c: Cross): number => ((c[0] * SPOTS + c[1]) * SPOTS + c[2]) * SPOTS + c[3];
const crossOf = (key: number): Cross =>
  [Math.floor(key / TWO_SPOTS / SPOTS), Math.floor(key / TWO_SPOTS) % SPOTS, Math.floor(key / SPOTS) % SPOTS, key % SPOTS];

/** Floods outwards from one cross, one turn at a time. Takes about 20 ms on a laptop. */
export function distancesFrom(goal: Cross): Distances {
  const turns = new Uint8Array(TWO_SPOTS ** 2).fill(UNSEEN);
  const order = new Int32Array(CROSS_COUNT);
  const rings = [0];
  let found = 1;
  order[0] = keyOf(goal);
  turns[order[0]] = 0;
  // Two edges at a time: where each turn takes every pair of spots.
  const moves = MOVES.map((to) =>
    Int32Array.from({ length: TWO_SPOTS }, (_, two) => to[Math.floor(two / SPOTS)] * SPOTS + to[two % SPOTS]));
  for (let next = 0, ring = 1; next < found; ring++) {
    const end = found;
    rings.push(end);
    for (; next < end; next++) {
      const firstTwo = Math.floor(order[next] / TWO_SPOTS);
      const lastTwo = order[next] % TWO_SPOTS;
      for (const to of moves) {
        const after = to[firstTwo] * TWO_SPOTS + to[lastTwo];
        if (turns[after] !== UNSEEN) continue;
        turns[after] = ring;
        order[found++] = after;
      }
    }
  }
  return {
    of: (cross) => turns[keyOf(cross)],
    nth: (index) => crossOf(order[index]),
    ring: (n) => [rings[n] ?? found, rings[n + 1] ?? found],
  };
}

let toSolved: Distances | null = null;
/** Distances to the solved cross, built the first time they're needed. */
export const solvedDistances = (): Distances => (toSolved ??= distancesFrom(SOLVED_CROSS));

/** Builds the table now, so the first question is answered at once. Good to call when idle or in a worker. */
export const prepareCross = (): void => void solvedDistances();

/** The fewest turns that finish this cross. */
export const crossDistance = (cross: Cross): number => solvedDistances().of(cross);

/** The fewest turns that finish the white cross on this cube, 0 when it's done. Cheap enough for every turn. */
export const crossTurnsLeft = (state: string): number => crossDistance(readCross(state));
