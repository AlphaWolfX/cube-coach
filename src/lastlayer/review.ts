import { type Turn, applyTurn, parseTurns } from '../cube/state';
import type { Alg } from './algs';
import { type CaseId, DOT_MOVE, LINE_MOVE, L_MOVE } from './cases';
import { matchAlg, recognise, wayTurns } from './recognise';
import { FRONTS, f2lSolved, oriented } from './top';
import { TOP, core, tidy } from './turns';
import type { EdgeShape } from './twolook';

/** The end of a solve, from the moment the first two layers are done. */
export interface LastLayerTurns {
  /** The cube before the first of these turns. */
  start: string;
  /** In cube names, as recorded. */
  turns: string | readonly Turn[];
  /** When each turn happened, in milliseconds. */
  times?: readonly number[];
  /** When the turn before these happened, so the first look can be timed too. */
  since?: number;
}

export interface LookTaken {
  /** The edge shape, if more was needed after it. Otherwise the case its algorithm is for. Null if the algorithm isn't a known one. */
  id: EdgeShape | CaseId | null;
  alg: Alg | null;
  /** The turns it took, as places in the list: up to but not including `to`. */
  from: number;
  to: number;
  turns: number;
  /** Milliseconds of looking, up to the first turn that isn't the top, and then of turning. Null without times. */
  looking: number | null;
  turning: number | null;
}

export interface StepReview {
  case: CaseId;
  looks: LookTaken[];
  /** All turns used in this step, with top turns. */
  turns: number;
  /** The first algorithm for this case, and the fewest turns it takes from the same position, top turns included. */
  best: { alg: Alg; turns: number };
  /** Whether a single look used the first algorithm, another one for the same case, or one that isn't known. Null for more looks. */
  used: 'first' | 'another' | 'unknown' | null;
}

export interface LastLayerReview {
  /** Null if the step was skipped or never reached. */
  oll: StepReview | null;
  pll: StepReview | null;
  solved: boolean;
}

const EDGE_LOOKS = new Map<CaseId, EdgeShape>([[LINE_MOVE, 'line'], [L_MOVE, 'L'], [DOT_MOVE, 'dot']]);
/** A stop this long in the middle of an algorithm means a second look. */
const STOP = 500;

const median = (list: readonly number[]) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0;

interface Solve { states: string[]; turns: readonly Turn[]; times?: readonly number[]; since?: number }

/** Splits one step wherever the first two layers were whole, into the fewest algorithms that explain it. */
function findLooks({ states, turns, times, since }: Solve, start: number, end: number): LookTaken[] {
  const stops = [start];
  for (let i = start + 1; i <= end; i++) {
    if (turns[i - 1].face !== TOP && f2lSolved(states[i]) && core(turns.slice(stops.at(-1), i)).length) stops.push(i);
  }
  // Top turns at the end belong to the last look.
  if (stops.length > 1 && !core(turns.slice(stops.at(-1), end)).length) stops.pop();
  stops.push(end);

  const gaps = times ? turns.slice(start + 1, end).map((_, i) => times[start + 1 + i] - times[start + i]) : [];
  const longStop = Math.max(STOP, 2 * median(gaps));
  // Halfway through some PLLs the first two layers are whole and the top isn't: whoever stops there has nothing new to see.
  const isPll = oriented(states[start]);
  const stoppedAt = (i: number) => Boolean(times && times[i] - times[i - 1] > longStop) && (!isPll || oriented(states[i]));

  /** The best way to explain everything up to each stop. */
  const best: { cost: number; from: number; match: ReturnType<typeof matchAlg> }[] = [{ cost: 0, from: 0, match: null }];
  for (let to = 1; to < stops.length; to++) {
    for (let from = 0; from < to; from++) {
      const match = matchAlg(turns.slice(stops[from], stops[to]));
      // Some algorithms are two shorter ones joined. With a stop at the join, that's two looks.
      const joined = stops.slice(from + 1, to).some(stoppedAt);
      const cost = best[from].cost + (match ? (joined ? 3 : 1) : 1 + 10 * (to - from));
      if (!best[to] || cost < best[to].cost) best[to] = { cost, from, match };
    }
  }

  const looks: LookTaken[] = [];
  for (let to = stops.length - 1; to > 0; to = best[to].from) {
    const { from, match } = best[to];
    const part = turns.slice(stops[from], stops[to]);
    const firstReal = stops[from] + Math.max(0, part.findIndex((turn) => turn.face !== TOP));
    const lookedFrom = stops[from] ? times?.[stops[from] - 1] : since;
    const edges = match && !oriented(states[stops[to]]) ? EDGE_LOOKS.get(match.case.id) : undefined;
    looks.unshift({
      id: match ? edges ?? match.case.id : null,
      alg: match?.alg ?? null,
      from: stops[from],
      to: stops[to],
      turns: tidy(part).length,
      looking: times && lookedFrom !== undefined ? times[firstReal] - lookedFrom : null,
      turning: times ? times[stops[to] - 1] - times[firstReal] : null,
    });
  }
  return looks;
}

/** Turning the whole cube costs no turns, so whichever side in front needs the fewest is what counts. */
const fewestTurns = (state: string): number => Math.min(...FRONTS.flatMap((hold) => {
  const reading = recognise(state, hold);
  return 'case' in reading ? [tidy(wayTurns(reading.ways[0], hold)).length] : [];
}));

function reviewStep(solve: Solve, start: number, end: number): StepReview | null {
  const reading = recognise(solve.states[start]);
  if (!('case' in reading) || start === end) return null;
  const looks = findLooks(solve, start, end);
  const [first] = reading.case.algs;
  const [only] = looks;
  return {
    case: reading.case.id,
    looks,
    turns: tidy(solve.turns.slice(start, end)).length,
    best: { alg: first, turns: fewestTurns(solve.states[start]) },
    used: looks.length > 1 ? null : only.alg === first ? 'first' : only.id === reading.case.id ? 'another' : 'unknown',
  };
}

/** What happened in the last layer: which cases came up, how many looks they took, and what one look would have taken. */
export function reviewLastLayer({ start, turns, times, since }: LastLayerTurns): LastLayerReview | null {
  if (!f2lSolved(start)) return null;
  const list = typeof turns === 'string' ? parseTurns(turns) : turns;
  const states = [start];
  for (const turn of list) states.push(applyTurn(states.at(-1)!, turn));
  const solve = { states, turns: list, times, since };
  const yellow = states.findIndex((state) => oriented(state) && f2lSolved(state));
  const ollEnd = yellow < 0 ? list.length : yellow;
  return {
    oll: reviewStep(solve, 0, ollEnd),
    pll: yellow < 0 ? null : reviewStep(solve, ollEnd, list.length),
    solved: recognise(states.at(-1)!).step === 'done',
  };
}
