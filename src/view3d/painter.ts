import type { Turning } from './motion';
import type { Pose } from './pieces';
import type { Quat } from './quat';
import type { Band } from './look';

/** Everything there is to draw at one moment. */
export interface Picture {
  /** From the cube to the camera. */
  toCamera: Quat;
  /** The same for a small extra view in the top right corner, or null for none. */
  behind: Quat | null;
  /** In the order of PIECES, before the turning layer. */
  pieces: readonly Pose[];
  turning: Turning;
  /** Three for each piece, one per direction of its own: 1 in colour, 0 black. */
  lit: Float32Array;
  /** 1 when only some stickers are in colour. The plastic inside goes black too, so nothing distracts from them. */
  focus: number;
  /** How solid the black pieces are. */
  solid: number;
  /** The next turn, and how far its layer is turned already, for the arrow to go along with it. */
  arrow: { band: Band; wrong: boolean; lean: Quat } | null;
}

/** Something that can draw the cube. The rest of the view doesn't know which one it has. */
export interface Painter {
  /** In CSS pixels, and screen pixels for each of them. */
  resize(width: number, height: number, ratio: number): void;
  draw(picture: Picture): void;
  dispose(): void;
}
