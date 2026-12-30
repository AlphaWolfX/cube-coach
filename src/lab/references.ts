import { Matrix4, Quaternion, Vector3 } from 'three';
import { type Hold, cubeFace } from '../cube/hold';
import { FACELETS, NORMALS, SOLVED, type Face, applyTurns, parseTurns } from '../cube/state';
import shots from './references/shots.json';

/** One test picture as the Blender scripts describe it. Turns are in cube names, angles in degrees. */
interface Shot {
  hold: [Face, Face];
  turns?: string;
  /** A layer caught part-way, clockwise. */
  turn?: [Face, number];
  /** Rotations of the whole cube as seen from the camera, one after another. */
  tilt?: [[number, number, number], number][];
  /** Slots that keep their colour, and pieces that do wherever they are. */
  lit?: [number, number, number][];
  litPieces?: string[];
}

/** Everything the cube can be told to show. */
export interface Pose {
  state: string;
  angle: Quaternion;
  /** A layer held part of the way round, in clockwise quarter turns. */
  turn?: { face: Face; progress: number };
  /** The pieces in colour while the rest are black. Null for all of them. */
  lit: readonly string[] | null;
  /** Clockwise quarter turns of the white centre, which its mark shows. */
  spin: number;
}

const DEGREE = Math.PI / 180;
/** Every entry shows the cube turned this far, so that three sides are seen. */
export const YAW = 40 * DEGREE;
const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -YAW);

export function poseOf({ hold: [up, front], turns = '', turn, tilt = [], lit, litPieces }: Shot): Pose {
  const state = applyTurns(SOLVED, turns);
  const held: Hold = { up, front };
  const axes = [cubeFace(held, 'R'), up, front].map((face) => new Vector3(...NORMALS[face]));
  const seen = yaw.clone()
    .multiply(new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(axes[0], axes[1], axes[2]).transpose()));
  for (const [axis, degrees] of tilt) {
    seen.premultiply(new Quaternion().setFromAxisAngle(new Vector3(...axis), degrees * DEGREE));
  }
  const pieceAt = (slot: number[]) => FACELETS.map(({ position }, i) => (position.join() === slot.join() ? state[i] : '')).join('');
  return {
    state,
    angle: yaw.clone().invert().multiply(seen),
    turn: turn && { face: turn[0], progress: turn[1] / 90 },
    lit: lit || litPieces ? [...(lit ?? []).map(pieceAt), ...(litPieces ?? [])] : null,
    spin: parseTurns(turns).reduce((sum, { face, quarters }) => sum + (face === 'U' ? quarters : 0), 0) % 4,
  };
}

const FILES = import.meta.glob<string>('./references/*.webp', { eager: true, query: '?url', import: 'default' });
export const SHOTS = shots as unknown as Record<string, Shot>;

/** Pictures calculated in Blender, for the poses that have one. */
export const REFERENCES = Object.entries(SHOTS)
  .map(([name, shot]) => ({ url: FILES[`./references/${name}.webp`], pose: poseOf(shot) }))
  .filter(({ url }) => url);
