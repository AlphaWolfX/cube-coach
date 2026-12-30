import { FACES, SOLVED, type Turn, applyTurn, invertTurn, isSolved } from '../cube/state';

export interface Recovered { turns: Turn[]; times: number[]; /** How many turns were put back. */ added: number }

const QUARTERS: readonly Turn[] = FACES.flatMap((face) => ([1, 3] as const).map((quarters) => ({ face, quarters })));
/** Tried from both sides of the gap, so this finds up to twice as many turns lost in a row. */
const FROM_EACH_SIDE = 2;

/**
 * Bluetooth sometimes loses turns. If the cube ended up solved, the start plus the turns that
 * did arrive meet the finish worked backwards, except where some are missing. Finds up to
 * four quarter turns lost in one place; null if that doesn't explain it.
 */
export function recover(start: string, turns: readonly Turn[], times: readonly number[]): Recovered | null {
  const forwards = [start];
  for (const turn of turns) forwards.push(applyTurn(forwards[forwards.length - 1], turn));
  if (isSolved(forwards[turns.length])) return { turns: [...turns], times: [...times], added: 0 };
  const backwards = [SOLVED];
  for (let i = turns.length - 1; i >= 0; i--) backwards.unshift(applyTurn(backwards[0], invertTurn(turns[i])));

  // How long the cube was silent around each place where turns may be missing.
  const silence = forwards.map((_, i) => (times[i] ?? times[i - 1] ?? 0) - (times[i - 1] ?? 0));
  const after = forwards.map((state) => reach(state));
  const before = backwards.map((state) => reach(state));
  for (let count = 1; count <= 2 * FROM_EACH_SIDE; count++) {
    const [near, far] = [Math.ceil(count / 2), Math.floor(count / 2)];
    let best: { at: number; missing: Turn[] } | null = null;
    for (let at = 0; at <= turns.length; at++) {
      const missing = join(after[at](near), before[at](far));
      if (missing && (!best || silence[at] > silence[best.at])) best = { at, missing };
    }
    if (!best) continue;
    const { at, missing } = best;
    const from = times[at - 1] ?? 0;
    return {
      turns: [...turns.slice(0, at), ...missing, ...turns.slice(at)],
      times: [
        ...times.slice(0, at),
        ...missing.map((_, i) => Math.round(from + (silence[at] * (i + 1)) / (count + 1))),
        ...times.slice(at),
      ],
      added: count,
    };
  }
  return null;
}

type Ways = Map<string, Turn[]>;

/** Every state exactly so many quarter turns away, worked out when first needed. */
function reach(state: string): (distance: number) => Ways {
  const rings: Ways[] = [new Map([[state, []]])];
  return (distance) => {
    while (rings.length <= distance) {
      const next: Ways = new Map();
      for (const [from, way] of rings[rings.length - 1]) {
        for (const turn of QUARTERS) {
          const to = applyTurn(from, turn);
          if (!rings.some((ring) => ring.has(to))) next.set(to, [...way, turn]);
        }
      }
      rings.push(next);
    }
    return rings[distance];
  };
}

function join(ahead: Ways, behind: Ways): Turn[] | null {
  for (const [state, back] of behind) {
    const way = ahead.get(state);
    if (way) return [...way, ...[...back].reverse().map(invertTurn)];
  }
  return null;
}
