/** A plain drawing of the cube, for when 3D graphics aren't available. Same places, same colours. */
import { type Vec } from '../cube/state';
import { DISTANCE, FIELD, type Band } from './look';
import { turnedPose } from './motion';
import { ARROW_COLOURS, type Painter, type Path, type Picture } from './painter';
import { pathPoints } from './points';
import { PIECES } from './pieces';
import { type Quat, cross, dot, multiply, rotate } from './quat';
import { GRAY } from './shader';
import { PLASTIC } from './studio';

const BLACK = '#1b1c1f';
const INSIDE = '#8f9194';
const HALF = 0.47;
/** A place that a piece goes to lies inside its side. */
const LINE = 0.33;

const add = (a: Vec, b: Vec, by = 1): Vec => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
const AXES: readonly Vec[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** To the middle of a drawing 200 wide. */
function onPaper([x, y, z]: Vec): string {
  const scale = 100 / Math.tan((FIELD * Math.PI) / 360) / (DISTANCE - z);
  return `${(x * scale).toFixed(1)} ${(-y * scale).toFixed(1)}`;
}

function side(toCamera: Quat, at: Vec, out: Vec, up: Vec, colour: string, line = ''): { depth: number; path: string } | null {
  const n = rotate(toCamera, out);
  const middle = rotate(toCamera, add(at, out, 0.5));
  if (dot(n, add([0, 0, DISTANCE], middle, -1)) <= 0) return null;
  const u = rotate(toCamera, up);
  const v = cross(n, u);
  const square = (half: number) => {
    const corner = (a: number, b: number) => onPaper(add(add(middle, u, a * half), v, b * half));
    return `M${corner(-1, -1)}L${corner(1, -1)}L${corner(1, 1)}L${corner(-1, 1)}Z`;
  };
  return {
    depth: middle[2],
    path: `<path d="${square(HALF)}" fill="${colour}" stroke="${colour}"/>${line && `<path d="${square(LINE)}" fill="${line}" fill-opacity=".3" stroke="${line}" stroke-width="2"/>`}`,
  };
}

function arrow(toCamera: Quat, { axis: side, from, to, half, middle, wide }: Band, colour: string): string {
  const axis: Vec = middle ? [0, 0, 0] : wide ? [side[0] / 2, side[1] / 2, side[2] / 2] : side;
  const at = (a: Vec, by: number, b: Vec, along: number) => onPaper(rotate(toCamera, add(add(axis, a, by), b, along)));
  const [out, tip] = [1.52, half ? -1.1 : 0];
  const start = half ? at(from, out, to, -1.1) : onPaper(rotate(toCamera, add(axis, from, out)));
  const head = (across: number) => onPaper(rotate(toCamera, add(add(add(axis, to, out), from, tip + 0.35), side, across)));
  const line = `M${start}L${at(from, out, to, out)}L${at(to, out, from, tip)}M${head(0.3)}L${at(to, out, from, tip)}L${head(-0.3)}`;
  return ['#000', colour].map((c, i) =>
    `<path d="${line}" fill="none" stroke="${c}" stroke-width="${i ? 3.5 : 6}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
}

/** The way of a piece, as a plain line with a head. */
function way(toCamera: Quat, path: Path): string {
  const points = pathPoints(path, 12).map((point) => onPaper(rotate(toCamera, point)));
  const [[x, y], [px, py]] = points.slice(-2).toReversed().map((point) => point.split(' ').map(Number));
  const angle = Math.atan2(y - py, x - px);
  const head = [2.5, -2.5].map((by) => `M${x} ${y}L${(x + 8 * Math.cos(angle + by)).toFixed(1)} ${(y + 8 * Math.sin(angle + by)).toFixed(1)}`).join('');
  return ['#000', PLASTIC[path.colour]].map((colour, i) =>
    `<path d="M${points.join('L')}${head}" fill="none" stroke="${colour}" stroke-width="${i ? 2.5 : 5}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
}

export function flatDrawing({ toCamera, pieces, turning, lit, focus, arrow: next, ghosts, paths }: Picture): string {
  const sides = PIECES.flatMap((piece, i) => {
    const { at, turned } = turnedPose(pieces[i], turning);
    const whole = multiply(turned, piece.placed);
    return AXES.flatMap((own, axis) => [1, -1].flatMap((sign) => {
      const colour = sign > 0 ? piece.sides[axis] : null;
      const out = rotate(whole, [own[0] * sign, own[1] * sign, own[2] * sign]);
      const fill = colour ? (lit[i * 3 + axis] > 0.5 ? PLASTIC[colour] : lit[i * 3 + axis] < -0.5 ? GRAY : BLACK) : focus > 0.5 ? BLACK : INSIDE;
      const ghost = sign > 0 && ghosts.find((one) => one.piece === i && one.axis === axis);
      return side(toCamera, at, out, rotate(whole, AXES[(axis + 1) % 3]), fill, ghost ? PLASTIC[ghost.colour] : '') ?? [];
    }));
  });
  sides.sort((a, b) => a.depth - b.depth);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200" width="100%" height="100%" stroke-width="1.5" stroke-linejoin="round">${sides.map(({ path }) => path).join('')}${next ? arrow(toCamera, next.band, ARROW_COLOURS[next.colour]) : ''}${paths.map((path) => way(toCamera, path)).join('')}</svg>`;
}

export class FlatPainter implements Painter {
  constructor(private readonly host: HTMLElement) {}
  resize(): void {}
  draw(picture: Picture): void { this.host.innerHTML = flatDrawing(picture); }
  dispose(): void { this.host.remove(); }
}
