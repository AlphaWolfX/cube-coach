/** What's on screen at one moment, as numbers for the graphics card. No WebGL here, so it can be tested. */
import { NORMALS, type Face } from '../../cube/state';
import { type Arrangement, CORE, INNER } from './arrange';
import { type Matrix, type Triple, IDENTITY, about, apply, cross, inverse, plus, scale, times } from './matrix';
import { COLOUR_OF, STUDIO, linear } from './studio';
import { PIECE_TEXELS } from './shaders';

export interface Moment {
  /** The cube's state before the layer turns. */
  state: string;
  arrangement: Arrangement;
  /** From the cube to the studio. */
  held: Matrix;
  /** How much each of the 54 stickers keeps its colour: 1 in colour, 0 black. */
  lit: ArrayLike<number>;
  /** Clockwise quarter turns of the white centre so far, which its mark shows. */
  markTurns: number;
  /** No two pieces of a real cube sit quite straight. Left out when comparing with Blender. */
  loose?: boolean;
}

const { colours, inner, core, black, yaw, camera } = STUDIO;
const STICKER: Record<string, Triple> = Object.fromEntries(Object.entries(COLOUR_OF).map(([letter, c]) => [letter, linear(colours[c])]));
const BLACK = linear(black.colour);
const BLACK_INNER = linear(black.inner);
const CORE_COLOUR = linear(core.colour);
const mix = (a: Triple, b: Triple, t: number): Triple => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** What the inside passes on: one colour for the whole cube, so tinted with the average sticker. */
const INNER_COLOUR = mix(linear(inner.colour), Object.values(STICKER).reduce((sum, c) => plus(sum, scale(c, 1 / 6)), [0, 0, 0]), inner.tint);

/** The three-quarter view everything starts from: the held front turned a little to the left. */
export const VIEW: Matrix = about([0, 1, 0], (yaw * Math.PI) / 180);

/** The mark's top points at blue in a solved cube. */
const MARK_UP: Triple = [0, 0, -1];

/** The most a piece can lean, in radians, and stand off its place. The gaps between pieces are 0.011 wide. */
const LEAN = 0.005;
const OFF = 0.0035;

/** How a piece sits: always the same for one piece, wherever it goes. Given in the axes it's modelled in. */
function seat(letters: readonly string[]): { lean: Matrix; off: Triple } {
  const [x, y, z] = letters.map((l) => (l ? NORMALS[l as Face] : null));
  const seed = letters.reduce((sum, l) => sum + (l ? 1 << (l.charCodeAt(0) % 11) : 0), 0);
  const pick = (k: number) => { const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  // A centre doesn't say how it's twisted, so it can only stand a little high or low.
  if (!x || !z) return { lean: IDENTITY, off: [0, 0, pick(0) * OFF] };
  const home: Matrix = [x, y ?? cross(z, x), z];
  const own = (k: number, size: number) => scale(apply(inverse(home), [pick(k), pick(k + 1), pick(k + 2)]), size);
  const axis = own(0, 1);
  return { lean: about(axis, LEAN * Math.hypot(...axis) / Math.sqrt(3)), off: own(3, OFF) };
}

/** Fills one row of texels for each piece. See CUBE_VERTEX for the order. */
export function writePieces(out: Float32Array, { state, arrangement, held, lit, markTurns, loose }: Moment, start: (table: number) => number): void {
  arrangement.pieces.forEach(({ kind, slot, rotation, moving, stickers, light }, i) => {
    const row = i * PIECE_TEXELS * 4;
    const whole = moving ? times(held, arrangement.spin) : held;
    let turned = times(whole, rotation);
    let at: Triple = kind === 'core' ? [0, 0, 0] : apply(whole, slot);
    if (loose && kind !== 'core') {
      const { lean, off } = seat(stickers.map((s) => (s < 0 ? '' : state[s])));
      at = plus(at, apply(turned, off));
      turned = times(turned, lean);
    }
    turned.forEach((axis, k) => out.set([...axis, at[k]], row + k * 4));
    let marked: readonly number[] = [0, 0, 0, 0];
    stickers.forEach((s, k) => {
      const colour = s < 0 ? BLACK : STICKER[state[s]];
      out.set([...colour, s < 0 ? 0 : lit[s]], row + (3 + k) * 4);
      if (kind === 'centre' && s >= 0 && state[s] === 'U') {
        // The white centre never leaves U, so its twist is a turn about y.
        const up = apply(about([0, 1, 0], -markTurns * Math.PI / 2), MARK_UP);
        const flat = (v: Triple) => [rotation[0][0] * v[0] + rotation[0][1] * v[1] + rotation[0][2] * v[2],
          rotation[1][0] * v[0] + rotation[1][1] * v[1] + rotation[1][2] * v[2]];
        const [ux, uy] = flat(up);
        marked = [uy, -ux, ux, uy];
      }
    });
    out.set([start(light[0].table), start(light[1].table), ['corner', 'edge', 'centre', 'core'].indexOf(kind), moving ? 1 : 0], row + 24);
    out.set(marked, row + 28);
  });
}

/** Each sticker's colour now, then the inner plastic and the core, for the light they pass on to each other. */
export function presentColours(state: string, lit: ArrayLike<number>): Triple[] {
  const out = [...state].map((letter, i) => mix(BLACK, STICKER[letter], lit[i]));
  let share = 0;
  for (let i = 0; i < 54; i++) share += lit[i] / 54;
  out[INNER] = mix(BLACK_INNER, INNER_COLOUR, share);
  out[CORE] = CORE_COLOUR;
  return out;
}

/** Half the width of the cube, and how far from the middle the two sides of a cut are. */
const HALF = 1.4945;
const CUT = [0.4945, 0.5055] as const;

/** Opposite corners of the still part of the cube and of the turning layer, for `neighbour` in gloss.ts. */
export function blocksOf(face: Face): Float32Array {
  const normal = NORMALS[face];
  const corner = (sign: number, end: number): Triple => normal.map((v) => (v === sign ? sign * end : sign * HALF)) as unknown as Triple;
  const positive = normal.includes(1);
  const still = positive ? [corner(-1, HALF), corner(1, CUT[0])] : [corner(-1, CUT[0]), corner(1, HALF)];
  const layer = positive ? [normal.map((v) => (v ? CUT[1] : -HALF)), corner(1, HALF)] : [corner(-1, HALF), normal.map((v) => (v ? -CUT[1] : HALF))];
  return new Float32Array([...still, ...layer].flat());
}

/** Column by column, for a square view: the fixed camera of the studio. */
export function cameraMatrix(aspect = 1): { toScreen: Float32Array; eye: Triple } {
  const e = (camera.elevation * Math.PI) / 180;
  const back: Triple = [0, Math.sin(e), Math.cos(e)];
  const up: Triple = [0, Math.cos(e), -Math.sin(e)];
  const d = camera.distance;
  const zoom = (2 * d) / camera.field;
  // The picture's shorter side shows the whole field.
  const [sx, sy] = aspect > 1 ? [zoom / aspect, zoom] : [zoom, zoom * aspect];
  const near = d - 4;
  const far = d + 4;
  const a = (near + far) / (near - far);
  const b = (2 * near * far) / (near - far);
  const m = new Float32Array(16);
  for (let i = 0; i < 3; i++) {
    m[i * 4] = i === 0 ? sx : 0;
    m[i * 4 + 1] = up[i] * sy;
    m[i * 4 + 2] = back[i] * a;
    m[i * 4 + 3] = -back[i];
  }
  m.set([0, 0, -d * a + b, d], 12);
  return { toScreen: m, eye: [0, back[1] * d, back[2] * d] };
}

export const ALL_LIT = new Float32Array(54).fill(1);
export const PIECE_COUNT = 32;

