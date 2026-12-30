import { type Hold, SOLVING_HOLD } from '../cube/hold';
import { SOLVED } from '../cube/state';
import { type Alg, turnsOf } from './algs';
import { type CaseId, DOT_MOVE, LINE_MOVE, L_MOVE, caseOf, perCase } from './cases';
import { readyState } from './effects';
import { recognise } from './recognise';
import { type Hint, hintFor } from './say';
import { type Quarters, edgesOriented, oriented, run, sideColours, topTurn, yellowUp, yellows } from './top';

/** The ways the top edges can look before they're all yellow. */
export type EdgeShape = 'line' | 'L' | 'dot';

export interface Look {
  /** The edge shape, or the case. */
  id: EdgeShape | CaseId;
  hint: Hint;
  alg: Alg;
  before: Quarters;
  /** The state once this look is done. */
  then: string;
}

/** The case each edge shape is done with. The dot does the line's algorithm and then the L's. */
const EDGE_CASES: Record<EdgeShape, CaseId> = { line: LINE_MOVE, L: L_MOVE, dot: DOT_MOVE };
const moveFor = (id: EdgeShape) => caseOf(EDGE_CASES[id]).algs[0];
interface EdgeLook { name: string; alg: Alg; see: string; /** For whoever has to turn the top first. */ lineUp: string }
const EDGE_MOVES: Record<EdgeShape, EdgeLook> = {
  line: { name: 'Line', alg: moveFor('line'), see: 'Line, left to right.', lineUp: 'Line: turn it left to right.' },
  L: { name: 'L', alg: moveFor('L'), see: 'L, front and right.', lineUp: 'L: turn it to the front and right.' },
  dot: { name: 'Dot', alg: moveFor('dot'), see: 'Dot. Any side.', lineUp: '' },
};
/** What the first of two looks goes by. */
export const edgeLook = (id: EdgeShape): EdgeLook => EDGE_MOVES[id];
/** The edges that this case's algorithm is learned for, if it's one of those three. */
export const edgesFor = (id: CaseId): EdgeShape | null => (Object.keys(EDGE_CASES) as EdgeShape[]).find((shape) => EDGE_CASES[shape] === id) ?? null;

/** The case whose algorithm a look uses. */
export const lookCase = (id: EdgeShape | CaseId): CaseId => EDGE_CASES[id as EdgeShape] ?? id;

/** What to call a look on screen. */
export const nameOf = (id: EdgeShape | CaseId): string => (EDGE_MOVES[id as EdgeShape] ?? caseOf(id as CaseId)).name;

export function edgeShape(state: string): EdgeShape {
  const top = yellows(state, SOLVING_HOLD);
  const [back, left, right, front] = [1, 3, 5, 7].map((i) => top[i] === 'Y');
  if ((back && front) || (left && right)) return 'line';
  return back || front ? 'L' : 'dot';
}

/** Every top layer corner sits right next to its neighbours, wherever the edges are. */
export const cornersPlaced = (state: string): boolean =>
  sideColours(state, SOLVING_HOLD).every((side, i, all) => side[0] === side[2] && all[(i + 1) % 4][0] === (side[0] + 1) % 4);

const angles = (state: string, hold: Hold, alg: Alg, good: (after: string) => boolean) =>
  ([0, 1, 2, 3] as const).flatMap((before) => {
    const then = run(state, [...topTurn(before), ...turnsOf(alg, hold)]);
    return good(then) ? [{ before, then }] : [];
  });

const lookAt = (id: Look['id'], see: string, way: Pick<Look, 'alg' | 'before' | 'then'>): Look => ({ id, hint: hintFor(see, way), ...way });

/** Everything that would be the right first look: a line works from two sides, a dot from any. */
function firstLooks(state: string, hold: Hold): Look[] {
  if (!oriented(state)) {
    const id = edgeShape(state);
    const { alg, see } = EDGE_MOVES[id];
    return angles(state, hold, alg, edgesOriented).map((angle) => lookAt(id, see, { alg, ...angle }));
  }
  const [id, see] = sideColours(state, hold).some((side) => side[0] === side[2])
    ? ['T', 'Two matching corners on the left.'] as const
    : ['Y', 'No side has two matching corners.'] as const;
  const [alg] = caseOf(id).algs;
  return angles(state, hold, alg, cornersPlaced).map((angle) => lookAt(id, see, { alg, ...angle }));
}

const needsTwo = (state: string) => (oriented(state) ? !cornersPlaced(state) : !edgesOriented(state));

/** The 2-look way to finish the step the cube is in (OLL or PLL): one or two looks, or none if there's nothing to do. */
export function twoLook(state: string, held: Hold = SOLVING_HOLD): Look[] {
  const hold = yellowUp(held);
  const looks: Look[] = [];
  let now = state;
  const start = recognise(state, hold);
  if (start.step === 'f2l' || start.step === 'done') return [];
  if (needsTwo(state)) {
    const [first] = firstLooks(state, hold);
    looks.push(first);
    now = first.then;
  }
  const next = recognise(now, hold);
  if (next.step !== start.step) return looks;
  const [{ alg, before }] = next.ways;
  looks.push(lookAt(next.case.id, next.case.look, { alg, before, then: run(now, [...topTurn(before), ...turnsOf(alg, hold)]) }));
  return looks;
}

/** What a case costs in two looks, on average over the angles that work. Top turns aren't counted. */
export const twoLookCost = perCase((c): { moves: number; looks: number } => {
  const state = readyState(c);
  if (!needsTwo(state)) return { moves: c.algs[0].moves, looks: 1 };
  const costs = firstLooks(state, SOLVING_HOLD).map(({ alg, then }) => {
    const next = recognise(then);
    return next.step === c.step ? { moves: alg.moves + next.case.algs[0].moves, looks: 2 } : { moves: alg.moves, looks: 1 };
  });
  const average = (of: (cost: (typeof costs)[number]) => number) => costs.reduce((sum, cost) => sum + of(cost), 0) / costs.length;
  return { moves: average((cost) => cost.moves), looks: average((cost) => cost.looks) };
});
