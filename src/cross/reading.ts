import { type Code, type Cross, MOVES, SPOTS, faceOf, isSide, quartersOf, turnCross } from './edges';

/**
 * What each turn of a route is for.
 *
 * Turning white moves all four gaps, so until the last white turn only the
 * order of the edges matters, not whether they match their centres. A route is
 * therefore read against where the gaps really are: an edge's target is its
 * home, moved back by the white turns still to come.
 */
export interface Step {
  code: Code;
  /** Edges it moves. Edges here are 0 to 3, as in `CROSS_EDGES`. */
  moves: number[];
  /** The edge it drops in for good. A turn can only drop in one. */
  places: number | null;
  /** Edges that are one turn from dropping in from now on, and weren't before. */
  readies: number[];
  /** Edges that were one turn from dropping in, and no longer are. */
  unreadies: number[];
  /** Flipped edges it brings out to the side, which leaves them one side turn to go. */
  tipsOut: number[];
  /** Edges it takes out of the right place. */
  lifts: number[];
  /** An edge it puts on a side, and the later turn that carries it from there while dropping another in. */
  parks: { edge: number; carriedBy: number } | null;
}

export interface Reading {
  steps: Step[];
  /** The cross before each turn, and at the end. */
  crosses: Cross[];
  /** Quarter turns of white still to come before each turn, and at the end. */
  offsets: number[];
  /** The turn that drops each edge in, or -1 if it's in the right place from the start. */
  placedAt: number[];
}

const EDGES = [0, 1, 2, 3] as const;
const SLOTS_ON_WHITE = 4;
const SLOTS_ON_YELLOW = 8;

/** Whether one turn of a side takes an edge from one spot to another. */
const ONE_SIDE_TURN = new Uint8Array(SPOTS * SPOTS);
MOVES.forEach((to, code) => {
  if (isSide(code)) to.forEach((after, before) => { if (after !== before) ONE_SIDE_TURN[before * SPOTS + after] = 1; });
});

/** The side turns an edge needs on its own, with white turned to suit it: 0, 1 or 2. */
export function sideTurnsAlone(spot: number): 0 | 1 | 2 {
  const slot = spot >> 1;
  if (slot >= SLOTS_ON_YELLOW) return 1;
  if (spot % 2) return 2;
  return slot < SLOTS_ON_WHITE ? 0 : 1;
}

/** Where an edge belongs while `offset` quarter turns of white are still to come. Any whole number will do. */
export const targetOf = (edge: number, offset: number): number => ((((edge - offset) % 4) + 4) % 4) * 2;
export const isOneTurnAway = (spot: number, target: number): boolean => ONE_SIDE_TURN[spot * SPOTS + target] === 1;

/** Whether an edge is right around the others before turn i, whatever the centres say. */
export const isInPlace = ({ crosses, offsets }: Pick<Reading, 'crosses' | 'offsets'>, edge: number, i: number): boolean =>
  crosses[i][edge] === targetOf(edge, offsets[i]);

/** Reads a route that finishes the cross. */
export function readRoute(start: Cross, route: readonly Code[]): Reading {
  const crosses: Cross[] = [start];
  for (const code of route) crosses.push(turnCross(crosses.at(-1)!, code));
  const offsets = new Array<number>(route.length + 1).fill(0);
  for (let i = route.length - 1; i >= 0; i--) {
    offsets[i] = (offsets[i + 1] + (faceOf(route[i]) === 'U' ? quartersOf(route[i]) : 0)) % 4;
  }
  const moved = (edge: number, i: number) => crosses[i][edge] !== crosses[i + 1][edge];
  const placedAt = EDGES.map((edge) => route.findLastIndex((code, i) => isSide(code) && moved(edge, i)));
  const isIn = (edge: number, i: number) => isInPlace({ crosses, offsets }, edge, i);
  const isReady = (edge: number, i: number) => isOneTurnAway(crosses[i][edge], targetOf(edge, offsets[i]));

  /** From turn i on, the edge stays one turn away until it's dropped in. */
  const readyFrom = EDGES.map((edge) => {
    let from = placedAt[edge];
    while (from > 0 && isReady(edge, from - 1)) from--;
    return from;
  });

  const steps = route.map((code, i): Step => {
    const moves = EDGES.filter((edge) => moved(edge, i));
    const waiting = EDGES.filter((edge) => placedAt[edge] > i);
    let parks: Step['parks'] = null;
    for (const edge of moves) {
      if (parks || placedAt[edge] <= i) continue;
      const next = route.findIndex((_, k) => k > i && moved(edge, k));
      const wasThere = MOVES[route[next]][crosses[i][edge]] !== crosses[i][edge];
      if (!wasThere && EDGES.some((other) => placedAt[other] === next && other !== edge)
        && (readyFrom[edge] === next + 1 || tippedOut(crosses[next][edge], crosses[next + 1][edge]))) {
        parks = { edge, carriedBy: next };
      }
    }
    return {
      code,
      moves,
      places: EDGES.find((edge) => placedAt[edge] === i) ?? null,
      readies: waiting.filter((edge) => readyFrom[edge] === i + 1 && !isIn(edge, i)),
      unreadies: waiting.filter((edge) => isReady(edge, i) && !isReady(edge, i + 1)),
      tipsOut: waiting.filter((edge) => tippedOut(crosses[i][edge], crosses[i + 1][edge])),
      lifts: isSide(code) ? moves.filter((edge) => isIn(edge, i)) : [],
      parks,
    };
  });
  return { steps, crosses, offsets, placedAt };
}

const tippedOut = (before: number, after: number): boolean => sideTurnsAlone(before) === 2 && sideTurnsAlone(after) === 1;
