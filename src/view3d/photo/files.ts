/** Reads the pieces and their stored light. The layout is written down in tools/photo/FORMAT.md. */
import { KINDS, type Kind, TABLES } from './arrange';

export interface Model {
  points: number;
  /** For each point: x, y, z, 0, and the way it faces, x, y, z, 0. */
  vertices: Int16Array;
  triangles: Uint16Array;
}
export interface Pieces { scale: number; models: Record<Kind, Model> }

/** Bytes in one record of stored light. */
export const RECORD = 128;
export interface Light {
  /** Where each table starts, in records. */
  starts: readonly number[];
  records: Uint8Array;
}

async function open(url: string): Promise<{ about: any; data: ArrayBuffer }> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Couldn't load ${url}`);
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const length = new Uint32Array(bytes, 0, 1)[0];
  return { about: JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, length))), data: bytes.slice(4 + length) };
}

export async function loadPieces(url: string): Promise<Pieces> {
  const { about, data } = await open(url);
  const models = Object.fromEntries(KINDS.map((kind) => {
    const { points, triangles, pointsAt, trianglesAt } = about.kinds[kind];
    return [kind, {
      points,
      vertices: new Int16Array(data, pointsAt, points * 8),
      triangles: new Uint16Array(data, trianglesAt, triangles * 3),
    }];
  })) as Record<Kind, Model>;
  return { scale: about.scale, models };
}

export async function loadLight(url: string): Promise<Light> {
  const { about, data } = await open(url);
  const counts = about.points as number[];
  if (counts.length !== TABLES.length) throw new Error('The stored light is from another version');
  const starts = counts.map((_, i) => counts.slice(0, i).reduce((a, b) => a + b, 0));
  return { starts, records: upright(new Uint8Array(data), counts.reduce((a, b) => a + b, 0)) };
}

/** The file keeps the same byte of every record together, because that packs better. */
function upright(rows: Uint8Array, count: number): Uint8Array {
  const out = new Uint8Array(count * RECORD);
  for (let b = 0; b < RECORD; b++) {
    const row = b * count;
    for (let i = 0; i < count; i++) out[i * RECORD + b] = rows[row + i];
  }
  return out;
}
