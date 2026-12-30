/**
 * The 26 pieces: their names, where they are in a state, and how they are turned.
 *
 * A piece is named by the sides it belongs to: UB is the white-blue edge, wherever it is now, and U the
 * white centre. The order of the letters doesn't matter.
 */
import { CORNER_SLOTS, EDGE_SLOTS, FACELETS, FACES, type Face, NORMALS, type Vec, toPieces } from '../cube/state';
import { type Quat, STILL, cross, dot, fromAxes, multiply, rotate } from './quat';
import type { Kind } from './model/shape';

export interface Pose { at: Vec; turned: Quat }

export interface PieceInfo {
  name: string;
  kind: Kind;
  /** Its solved place. */
  home: Vec;
  /** From the modelled piece to the solved cube. */
  placed: Quat;
  /** Which side each of its own directions (+x, +y, +z) is coloured for, if any. */
  sides: readonly (Face | null)[];
}

const normalOf = (facelet: number): Vec => FACELETS[facelet].normal;
const faceOf = (facelet: number): Face => FACES[Math.floor(facelet / 9)];
const sum = (normals: Vec[]): Vec => normals.reduce<Vec>((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], [0, 0, 0]);
const minus = (v: Vec): Vec => [-v[0], -v[1], -v[2]];

function corner(slot: number[]): PieceInfo {
  let faces = slot.map(faceOf);
  let [x, y, z] = slot.map(normalOf);
  if (dot(cross(x, y), z) < 0) { [x, y] = [y, x]; faces = [faces[1], faces[0], faces[2]]; }
  return { name: faces.join(''), kind: 'corner', home: sum([x, y, z]), placed: fromAxes(x, y, z), sides: faces };
}

function edge(slot: number[]): PieceInfo {
  const [x, z] = slot.map(normalOf);
  const [first, second] = slot.map(faceOf);
  return { name: first + second, kind: 'edge', home: sum([x, z]), placed: fromAxes(x, cross(z, x), z), sides: [first, null, second] };
}

function centre(face: Face): PieceInfo {
  const z = NORMALS[face];
  // The logo on white stands upright when white is up and green is in front.
  const y: Vec = face === 'U' ? NORMALS.B : face === 'D' ? NORMALS.F : NORMALS.U;
  return { name: face, kind: 'centre', home: z, placed: fromAxes(cross(y, z), y, z), sides: [null, null, face] };
}

export const PIECES: readonly PieceInfo[] = [...CORNER_SLOTS.map(corner), ...EDGE_SLOTS.map(edge), ...FACES.map(centre)];

const sorted = (name: string) => [...name.toUpperCase()].sort().join('');
const BY_NAME = new Map(PIECES.map(({ name }, i) => [sorted(name), i]));

/** A piece's place in PIECES, from its name. */
export function pieceIndex(name: string): number {
  const index = BY_NAME.get(sorted(name));
  if (index === undefined) throw new Error(`No such piece: "${name}"`);
  return index;
}

/** How a piece turned, from where its stickers were and are. */
function turnedFrom(before: Vec[], after: Vec[]): Quat {
  const third = (v: Vec[]) => cross(v[0], v[1]);
  const [a, b, c] = [before[0], before[1], third(before)];
  const [p, q, r] = [after[0], after[1], third(after)];
  const column = (k: number): Vec => [0, 1, 2].map((i) => p[i] * a[k] + q[i] * b[k] + r[i] * c[k]) as unknown as Vec;
  return fromAxes(column(0), column(1), column(2));
}

/** Where every piece is, in the order of PIECES. Centres are upright: the cube can't report their angle. */
export function posesOf(state: string): Pose[] {
  const poses: Pose[] = PIECES.map(({ home }) => ({ at: home, turned: STILL }));
  const { cp, co, ep, eo } = toPieces(state);
  const fill = (slots: number[][], who: number[], twist: number[], first: number) => slots.forEach((slot, s) => {
    const home = slots[who[s]].map(normalOf);
    const now = home.map((_, k) => normalOf(slot[(k + twist[s]) % slot.length]));
    poses[first + who[s]] = { at: sum(now), turned: turnedFrom(home, now) };
  });
  fill(CORNER_SLOTS, cp, co, 0);
  fill(EDGE_SLOTS, ep, eo, CORNER_SLOTS.length);
  return poses;
}

export interface Sticker {
  /** The side whose colour it has. */
  colour: Face;
  piece: number;
  /** Which of the piece's own directions it faces: 0 for x, 1 for y, 2 for z. */
  axis: number;
  /** Which way it points on the cube. */
  normal: Vec;
}

/** Every sticker and which way it points now. */
export function stickersOf(poses: readonly Pose[]): Sticker[] {
  return poses.flatMap(({ turned }, piece) => PIECES[piece].sides.flatMap((colour, axis) =>
    (colour ? [{ colour, piece, axis, normal: rotate(turned, NORMALS[colour]) }] : [])));
}

/**
 * The layers a kind of piece touches, as directions from it: the same four, in the same order, as the
 * light stored with each piece.
 */
export const PIECE_GAPS: Record<Kind, readonly Vec[]> = {
  corner: [[-1, 0, 0], [0, -1, 0], [0, 0, -1]],
  edge: [[-1, 0, 0], [0, 0, -1], [0, 1, 0], [0, -1, 0]],
  centre: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]],
};

/** From the modelled piece to where it is on the cube. */
export const modelTurn = (piece: number, pose: Pose): Quat => multiply(pose.turned, PIECES[piece].placed);

export const opposite = minus;
