import { OPPOSITE, SOLVING_HOLD } from '../cube/hold';
import { FACES, type Turn, applyTurn } from '../cube/state';
import { crossDone } from '../f2l';
import { open } from './coaches';

type Quarters = Turn['quarters'];

const TOP = SOLVING_HOLD.up;
const ANY = FACES.flatMap((face) => ([1, 2, 3] as const).map((quarters): Turn => ({ face, quarters })));
const SIDES = ANY.filter(({ face, quarters }) => face !== TOP && face !== OPPOSITE[TOP] && quarters !== 2);

const top = (state: string, quarters: 0 | Quarters): string => (quarters ? applyTurn(state, { face: TOP, quarters }) : state);
const back = ({ face, quarters }: Turn): Turn => ({ face, quarters: (4 - quarters) as Quarters });

/** Two pairs at once would be luck. */
const fewest = (a: string, b: string) => open(b).length - open(a).length;

/**
 * How the cube can look once the step they're in is done, if that only takes moving hands: two more turns for the
 * cross, or putting in a pair that's joined already. That's when the eyes are free for the next one. Empty before that.
 * `left`: how many pairs were open the last time the cross was whole.
 */
export function soonDone(state: string, hadCross: boolean, left: number): string[] {
  if (!hadCross) {
    if (crossDone(state)) return [state];
    const once = ANY.map((turn) => applyTurn(state, turn));
    const done = once.find(crossDone) ?? once.flatMap((after) => ANY.map((turn) => applyTurn(after, turn))).find(crossDone);
    return done ? [done] : [];
  }
  const isIn = (after: string) => crossDone(after) && open(after).length < left;
  if (isIn(state)) return [state];
  const lined = ([0, 1, 2, 3] as const).map((up) => top(state, up));
  // In the middle of it, a side is out already.
  if (!crossDone(state)) return lined.flatMap((from) => SIDES.map((side) => applyTurn(from, side))).filter(isIn).sort(fewest);
  return lined.flatMap((from) => SIDES.flatMap((side) => {
    const out = applyTurn(from, side);
    return ([1, 2, 3] as const).map((up) => applyTurn(top(out, up), back(side)));
  })).filter(isIn).sort(fewest);
}
