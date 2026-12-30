/**
 * Where every piece goes and which stored light it uses. No drawing here, so it can be tested.
 *
 * Light is stored once for each kind of position, not for each of the 26 pieces: all corners at rest see the
 * same surroundings, just turned round. The same goes for a layer part-way through a turn, whichever layer it is.
 */
import { FACELETS, NORMALS, type Face } from '../../cube/state';
import { type Matrix, type Triple, IDENTITY, ROTATIONS, apply, dot, faceletAt, inverse, same, spin, times } from './matrix';

export type Kind = 'corner' | 'edge' | 'centre' | 'core';
export const KINDS: readonly Kind[] = ['corner', 'edge', 'centre', 'core'];

/** Stored positions in a quarter turn, counting the one at rest. */
export const STEPS = 8;
/** What a ray can hit besides the 54 stickers. The same numbers as in tools/photo/bake.py. */
export const INNER = 54;
export const CORE = 55;
export const SOURCES = 56;

interface Pattern { kind: Kind; slot: Triple }
/** The positions light is stored for, in the order of the file. While turning, U is the turning layer. */
const RESTING: readonly Pattern[] = [
  { kind: 'corner', slot: [1, 1, 1] }, { kind: 'edge', slot: [1, 0, 1] }, { kind: 'centre', slot: [0, 0, 1] }, { kind: 'core', slot: [0, 0, 1] },
];
export const TURNING: readonly Pattern[] = [
  { kind: 'corner', slot: [1, 1, 1] }, { kind: 'edge', slot: [0, 1, 1] }, { kind: 'centre', slot: [0, 1, 0] }, { kind: 'core', slot: [0, 1, 0] },
  { kind: 'edge', slot: [1, 0, 1] }, { kind: 'centre', slot: [0, 0, 1] }, { kind: 'core', slot: [0, 0, 1] },
  { kind: 'corner', slot: [1, -1, 1] }, { kind: 'edge', slot: [0, -1, 1] },
];

/** Each kind of piece as it's modelled, pointing outward along these axes. */
const MODELLED: Record<Kind, Triple> = { corner: [1, 1, 1], edge: [1, 0, 1], centre: [0, 0, 1], core: [0, 0, 1] };
/** The first rotation that points a modelled piece at a slot. The bake uses the same rule. */
const placed = ({ kind, slot }: Pattern): Matrix => ROTATIONS.find((r) => same(apply(r, MODELLED[kind]), slot))!;

/** One of the light tables, and which sticker each of its sources is in the present state. */
export interface Stored {
  /** Number of the table in the file. */
  table: number;
  sources: Uint8Array;
}

export interface Instance {
  kind: Kind;
  /** Where the piece is before the layer turns. */
  slot: Triple;
  /** From the piece's own axes to the cube's, before the layer turns. */
  rotation: Matrix;
  moving: boolean;
  /** The sticker along each of its own axes, before the layer turns, or -1. */
  stickers: Triple;
  /** The two stored positions on either side of this moment. */
  light: readonly [Stored, Stored];
}

export interface Arrangement {
  pieces: readonly Instance[];
  /** The turning layer, or null while everything is in place. */
  face: Face | null;
  /** How the turning layer lies. */
  spin: Matrix;
  /** How far this moment is from the first stored position to the second, 0 to 1. */
  between: number;
}

const SLOTS: readonly Pattern[] = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z): Pattern => {
  const n = Math.abs(x) + Math.abs(y) + Math.abs(z);
  return { kind: KINDS[3 - n], slot: [x, y, z] };
}))).filter(({ slot }) => slot.some((v) => v !== 0)).concat(Object.values(NORMALS).map((slot) => ({ kind: 'core', slot })));

/** For each source of a table laid onto the cube by `lay`, the sticker it is now. */
function sourcesOf(lay: Matrix, face: Face | null, finished: boolean): Uint8Array {
  const back = face && finished ? spin(face, -1) : IDENTITY;
  const out = new Uint8Array(SOURCES);
  FACELETS.forEach(({ position, normal }, i) => {
    let p = apply(lay, position);
    let n = apply(lay, normal);
    // At the end of a turn the layer has moved on by a quarter, so look up where its stickers came from.
    if (face && finished && dot(p, NORMALS[face]) > 0.5) { p = apply(back, p); n = apply(back, n); }
    out[i] = faceletAt(p, n);
  });
  out[INNER] = INNER;
  out[CORE] = CORE;
  return out;
}

function arrangeAt(face: Face | null, step: number): Instance[] {
  return SLOTS.map(({ kind, slot }): Instance => {
    const height = face ? dot(slot, NORMALS[face]) : 0;
    const moving = height > 0.5 && kind !== 'core';
    const rest = RESTING.findIndex((p) => p.kind === kind);
    let rotation = placed({ kind, slot });
    let turning = -1;
    let lay = IDENTITY;
    if (face) {
      turning = TURNING.findIndex((p) => p.kind === kind && p.slot[1] === height);
      // The far centre and the core behind it don't notice the turn.
      if (turning >= 0) {
        lay = ROTATIONS.find((r) => same(apply(r, [0, 1, 0]), NORMALS[face]) && same(apply(r, TURNING[turning].slot), slot))!;
        rotation = times(lay, placed(TURNING[turning]));
      }
    }
    const stored = (at: number): Stored => {
      if (turning >= 0 && at > 0 && at < STEPS) {
        return { table: RESTING.length + (at - 1) * TURNING.length + turning, sources: sourcesOf(lay, face, false) };
      }
      const finished = !!face && at === STEPS;
      const now = finished && moving ? times(spin(face, 1), rotation) : rotation;
      return { table: rest, sources: sourcesOf(times(now, inverse(placed(RESTING[rest]))), face, finished) };
    };
    const stickers = rotation.map((axis) => faceletAt(slot, axis)) as unknown as Triple;
    return { kind, slot, rotation, moving, stickers: kind === 'core' ? [-1, -1, -1] : stickers, light: [stored(step), stored(step + 1)] };
  });
}

const cache = new Map<string, readonly Instance[]>();

/** `turned` is how far the layer has gone, clockwise, from 0 up to but not including 1 quarter. */
export function arrange(face: Face | null, turned: number): Arrangement {
  const turning = face && turned > 0 ? face : null;
  const at = turning ? turned * STEPS : 0;
  const step = Math.min(Math.floor(at), STEPS - 1);
  const name = `${turning}${step}`;
  let pieces = cache.get(name);
  if (!pieces) cache.set(name, (pieces = arrangeAt(turning, step)));
  return { pieces, face: turning, spin: turning ? spin(turning, turned) : IDENTITY, between: at - step };
}

/** Works out every arrangement now, so that the first turn of each side doesn't have to. */
export function prepare(): void {
  arrange(null, 0);
  for (const face of Object.keys(NORMALS) as Face[]) for (let step = 0; step < STEPS; step++) arrange(face, (step + 0.5) / STEPS);
}

/** Tables in the light file, in order: which kind of piece each is for. */
export const TABLES: readonly Kind[] = [
  ...RESTING.map((p) => p.kind), ...Array.from({ length: STEPS - 1 }, () => TURNING.map((p) => p.kind)).flat(),
];
