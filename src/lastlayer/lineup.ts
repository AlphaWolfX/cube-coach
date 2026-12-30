import { type Hold, SOLVING_HOLD } from '../cube/hold';
import type { Case } from './cases';
import { CORNERS, EDGES, type Quarters, run, sideColours, topTurn, yellows } from './top';

const numbers = [0, 1, 2, 3] as const;
const WHERE = ['in front', 'on the right', 'at the back', 'on the left'];
const TO = ['to the front', 'to the right', 'to the back', 'to the left'];

/** What a PLL shows first, and where that is now. */
function mainThing(sides: readonly number[][]): string {
  const kinds = sides.map(([a, b, c]) => (a === c ? (a === b ? 'bar' : 'headlights') : a === b ? 'left' : b === c ? 'right' : ''));
  const all = (kind: string) => numbers.filter((i) => kinds[i] === kind);
  const [[bar], headlights, blocks] = [all('bar'), all('headlights'), numbers.filter((i) => kinds[i])];
  if (bar !== undefined) return `Bar ${WHERE[bar]}.`;
  if (headlights.length > 1) return 'Headlights all around.';
  if (headlights.length) return `Headlights ${WHERE[headlights[0]]}.`;
  if (!blocks.length) return 'Nothing matches.';
  if (blocks.length > 2) return 'A block on every side.';
  const meeting = numbers.find((i) => kinds[i] === 'right' && kinds[(i + 1) % 4] === 'left');
  return meeting === undefined ? `Two blocks, ${WHERE[blocks[0]]} and ${WHERE[blocks[1]]}.` : `Two blocks meet ${CORNERS[meeting]}.`;
}

function pllLine(state: string, top: Quarters, hold: Hold): string {
  const sides = sideColours(state, hold);
  const pattern = (list: readonly number[][]) => list.flat().map((colour) => (colour - list[0][0] + 4) % 4).join('');
  const isSameFromBehind = pattern(sides) === pattern([...sides.slice(2), ...sides.slice(0, 2)]);
  return `${mainThing(sides)} ${isSameFromBehind ? 'Top once.' : ['', 'Top to the left.', 'Top twice.', 'Top to the right.'][top]}`;
}

/** What's yellow after the top is turned, by place. */
interface View { corners: number[]; edges: number[]; sides: string[] }
function viewOf(state: string, hold: Hold): View {
  const seen = yellows(state, hold);
  const lit = (places: number[]) => numbers.filter((i) => seen[places[i]] === 'Y');
  return { corners: lit([8, 2, 0, 6]), edges: lit([7, 5, 1, 3]), sides: numbers.map((i) => seen.slice(9 + 3 * i, 12 + 3 * i)) };
}
const FRONT: Record<string, string> = {
  '...': 'is blank', 'Y..': 'shows one, on the left', '.Y.': 'shows only the middle', '..Y': 'shows one, on the right',
  'YY.': 'shows two, on the left', '.YY': 'shows two, on the right', 'Y.Y': 'shows headlights', YYY: 'shows a bar',
};
const untilFront = ({ sides }: View) => `turn until the front ${FRONT[sides[0]]}`;
/** Side i lies between the corner before it and its own. */
const isBeside = (corners: readonly number[], side: number) => corners.includes(side) && corners.includes((side + 3) % 4);

/** How to say where a shape belongs, the best way first. Not every one leaves a single place. */
function ollLines({ name, shape }: Case, view: View): string[] {
  const { corners, edges, sides } = view;
  const corner = `turn it to the ${CORNERS[corners[0]]}`;
  const both = numbers.find((side) => isBeside(corners, side))!;
  const square = `the ${CORNERS[corners.find((i) => edges.includes(i) && edges.includes((i + 1) % 4)) ?? 0]}`;
  const front = untilFront(view);
  const twoEdges = (list: readonly number[]) => ['front', 'back', 'left', 'right'].filter((edge) => list.some((i) => EDGES[i] === edge)).join(' and ');
  switch (shape) {
    case 'Cross':
      if (name === 'Headlights') {
        const lights = sides.indexOf('Y.Y');
        return [`Headlights: turn them ${lights ? TO[lights] : 'to face you'}`];
      }
      return corners.length === 1 ? [`One corner: ${corner}`] : !corners.length ? [`No corners: ${front}`]
        : both === undefined ? [`Two corners, across: ${front}`] : [`Two corners: turn them ${TO[both]}`];
    case 'Dot':
      return corners.length === 1 ? [`Dot, one corner: ${corner}`] : [...(both === undefined ? [] : [`Dot, two corners: turn them ${TO[both]}`]), `Dot: ${front}`, ...(sides[0] === sides[1] ? ['Dot: turn until the front and right show only the middle'] : [])];
    case 'Square': return [`Square: turn it to ${square}`];
    case 'P': case 'Fish': return [`${shape}: turn its square to ${square}`];
    case 'Small lightning': case 'Small fish': return [`${shape}: turn its corner to the ${CORNERS[corners[0]]}`];
    case 'Line and corner': return [`Line and corner: turn the corner to the ${CORNERS[corners[0]]}`];
    case 'T': return [`T: turn its stem ${TO[edges.find((i) => !corners.includes(i) && !corners.includes((i + 3) % 4))!]}`];
    case 'C': return [`C: turn its open side ${TO[both]}`];
    case 'Small L': case 'L and corners': return [`L: turn it to the ${twoEdges(edges)}`];
    case 'Line': return [`Line: turn it ${edges.includes(0) ? 'front to back' : 'left to right'}`, `Line: ${front}`];
    case 'Two edges': return [`All but two edges: turn those to the ${twoEdges(numbers.filter((i) => !edges.includes(i)))}`];
    default: return [`${shape}: ${front}`];
  }
}

/** What to look for before this turn of the top, and where it belongs: true for the cube as it is now. Empty if the top is right already. */
export function lineUp(c: Case, state: string, top: Quarters, hold: Hold = SOLVING_HOLD): string {
  if (!top) return '';
  if (c.step === 'pll') return pllLine(state, top, hold);
  const views = numbers.map((quarters) => viewOf(run(state, topTurn(quarters)), hold));
  const [ready, others] = [views[top], views.filter((view) => JSON.stringify(view) !== JSON.stringify(views[top]))];
  const [there, elsewhere] = [ollLines(c, ready), others.map((view) => ollLines(c, view))];
  return `${there.find((line) => !elsewhere.some((lines) => lines.includes(line))) ?? there.at(-1)}.`;
}
