import type { Kind, Point } from './shape';

/** A finished piece: its mesh, and how much light reaches each point. */
export interface Piece {
  points: Point[];
  normals: Point[];
  /** Share of the light that gets in: as assembled, then with each of up to four neighbouring layers gone. */
  light: number[][];
  /** Which way the light comes in. */
  open: Point[];
  triangles: number[];
}

/** The same, ready for the graphics card. */
export interface PieceData {
  position: Int16Array; normal: Int16Array; light: Uint8Array; gaps: Uint8Array; open: Int8Array; index: Uint16Array;
}

export const KINDS: readonly Kind[] = ['corner', 'edge', 'centre'];
/** Positions are stored as whole numbers. One unit is this many. */
export const SCALE = 32_000;

const POINT_BYTES = 6 + 6 + 1 + 4 + 3;
const even = (n: number) => n + (n % 2);

export function write(pieces: Record<Kind, Piece>): Uint8Array {
  const sizes = KINDS.map((kind) => [pieces[kind].points.length, pieces[kind].triangles.length]);
  const bytes = sizes.reduce((sum, [points, corners]) => sum + even(points * POINT_BYTES) + corners * 2, 12);
  const out = new Uint8Array(bytes);
  new Uint16Array(out.buffer, 0, 6).set(sizes.flat());
  const data = read(out.buffer);
  for (const kind of KINDS) {
    const { points, normals, light, open, triangles } = pieces[kind];
    const to = data[kind];
    to.position.set(points.flat().map((v) => Math.round(v * SCALE)));
    to.normal.set(normals.flat().map((v) => Math.round(v * 32_767)));
    to.light.set(light.map((l) => Math.round(l[0] * 255)));
    to.gaps.set(light.flatMap((l) => l.slice(1).map((v) => Math.round(v * 255))));
    to.open.set(open.flat().map((v) => Math.round(v * 127)));
    to.index.set(triangles);
  }
  return out;
}

export function read(buffer: ArrayBufferLike): Record<Kind, PieceData> {
  const sizes = new Uint16Array(buffer, 0, 6);
  let at = 12;
  return Object.fromEntries(KINDS.map((kind, i) => {
    const [points, corners] = [sizes[i * 2], sizes[i * 2 + 1]];
    const start = at;
    const next = (length: number) => { at += length; return at - length; };
    const data: PieceData = {
      position: new Int16Array(buffer, next(points * 6), points * 3),
      normal: new Int16Array(buffer, next(points * 6), points * 3),
      light: new Uint8Array(buffer, next(points), points),
      gaps: new Uint8Array(buffer, next(points * 4), points * 4),
      open: new Int8Array(buffer, next(points * 3), points * 3),
      index: new Uint16Array(),
    };
    at = start + even(points * POINT_BYTES);
    data.index = new Uint16Array(buffer, next(corners * 2), corners);
    return [kind, data];
  })) as Record<Kind, PieceData>;
}
