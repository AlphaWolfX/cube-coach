import { type Hold, SOLVING_HOLD, cubeFace, rotateHold } from '../cube/hold';
import { FACELETS, type Face, NORMALS, SOLVED, type Turn, applyTurn } from '../cube/state';
import { TOP } from './turns';

/** Clockwise quarter turns of the top layer. 0 means none. */
export type Quarters = 0 | 1 | 2 | 3;
export type Side = 'F' | 'R' | 'B' | 'L';

/** Going round to the right, so one side's right end meets the next side's left end. */
export const SIDES: readonly Side[] = ['F', 'R', 'B', 'L'];
/** Corner i is between side i and the next one. */
export const CORNERS = ['front-right', 'back-right', 'back-left', 'front-left'] as const;
export const EDGES = ['front', 'right', 'back', 'left'] as const;

/** The four holds with yellow on top. Each is the one before it after a y turn of the whole cube. */
export const FRONTS: readonly Hold[] = [0, 1, 2, 3].map((q) => (q ? rotateHold(SOLVING_HOLD, 'y', q as 1) : SOLVING_HOLD));

/** The last layer is always yellow, so any hold without yellow on top is read as the usual one. */
export const yellowUp = (hold: Hold): Hold => (hold.up === TOP ? hold : SOLVING_HOLD);

export const run = (state: string, turns: readonly Turn[]): string => turns.reduce(applyTurn, state);

export const topTurn = (quarters: number): Turn[] =>
  (quarters % 4 ? [{ face: TOP, quarters: (quarters % 4) as Turn['quarters'] }] : []);

/** Which stickers make up the last layer: the top row by row from the back left, then each side from its left end. */
interface Stickers { top: number[]; sides: number[][] }

function findStickers(hold: Hold): Stickers {
  const at = (face: Face, ...towards: Face[]) => {
    const normal = NORMALS[cubeFace(hold, face)];
    const position = towards.reduce((p, side) => p.map((v, i) => v + NORMALS[cubeFace(hold, side)][i]), [...normal]);
    return FACELETS.findIndex((f) => f.position.every((v, i) => v === position[i]) && f.normal.every((v, i) => v === normal[i]));
  };
  const rows: Face[][] = [['B', 'L'], ['B'], ['B', 'R'], ['L'], [], ['R'], ['F', 'L'], ['F'], ['F', 'R']];
  return {
    top: rows.map((towards) => at('U', ...towards)),
    sides: SIDES.map((side, i) => [at(side, 'U', SIDES[(i + 3) % 4]), at(side, 'U'), at(side, 'U', SIDES[(i + 1) % 4])]),
  };
}

const STICKERS = new Map(FRONTS.map((hold) => [hold.front, findStickers(hold)]));
export const stickers = (hold: Hold): Stickers => STICKERS.get(yellowUp(hold).front)!;

const LAST_LAYER = new Set([...stickers(SOLVING_HOLD).top, ...stickers(SOLVING_HOLD).sides.flat()]);

/** The first two layers are done, whatever the last layer looks like. */
export const f2lSolved = (state: string): boolean => [...SOLVED].every((colour, i) => state[i] === colour || LAST_LAYER.has(i));

/** Yellow (Y) or not (.), for the nine top stickers and then three on each side: front, right, back, left. */
export function yellows(state: string, hold: Hold): string {
  const { top, sides } = stickers(hold);
  return [...top, ...sides.flat()].map((i) => (state[i] === TOP ? 'Y' : '.')).join('');
}

export const oriented = (state: string): boolean => stickers(SOLVING_HOLD).top.every((i) => state[i] === TOP);
export const edgesOriented = (state: string): boolean => [1, 3, 5, 7].every((i) => state[stickers(SOLVING_HOLD).top[i]] === TOP);

/** Side colours as the held side they belong to: 0 front, 1 right, 2 back, 3 left. Only for a yellow top. */
export function sideColours(state: string, hold: Hold): number[][] {
  const home = SIDES.map((side) => cubeFace(yellowUp(hold), side) as string);
  return stickers(hold).sides.map((side) => side.map((i) => home.indexOf(state[i])));
}
