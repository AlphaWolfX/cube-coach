import type { Face, Vec } from '../cube/state';
import type { Turning } from './motion';
import type { Pose } from './pieces';
import type { Quat } from './quat';
import type { Band } from './look';

/** White clockwise, violet the other way as `--prime` in tokens.css, and red only for undoing a mistake. */
export const ARROW_COLOURS = { regular: '#ffffff', prime: '#b794ff', wrong: '#ff453a' } as const;

export interface Arrow {
  band: Band;
  colour: keyof typeof ARROW_COLOURS;
  /** How far its layer is turned already: it goes along with it. */
  lean: Quat;
}

export interface Ghost { piece: number; axis: number; colour: Face; strength: number }

export interface Path {
  /** The middles of the two stickers it goes between, on the cube. */
  from: Vec;
  to: Vec;
  /** From one side to the opposite one, it goes this way round. */
  over: Vec;
  colour: Face;
  strength: number;
  /** How much of it is there yet. */
  reach: number;
}

/** Everything there is to draw at one moment. */
export interface Picture {
  /** From the cube to the camera. */
  toCamera: Quat;
  /** The same for a small extra view in the top right corner, or null for none. */
  behind: Quat | null;
  /** In the order of PIECES, before the turning layer. */
  pieces: readonly Pose[];
  turning: Turning;
  /** Three for each piece, one per direction of its own: 1 in colour, 0 black, -1 gray. */
  lit: Float32Array;
  /** 1 when only some stickers are in colour. The plastic inside goes black too, so nothing distracts from them. */
  focus: number;
  /** How solid the black pieces are. */
  solid: number;
  /** The next turn. */
  arrow: Arrow | null;
  /** Its layer leans to show the way, which isn't a turn. Nothing is drawn differently for it. */
  leans?: boolean;
  /** The places that pieces go to, a sticker at a time: by the piece that's there now, and that one's own direction. In the colour that belongs there. */
  ghosts: readonly Ghost[];
  /** The ways of those pieces. */
  paths: readonly Path[];
}

/** Something that can draw the cube. The rest of the view doesn't know which one it has. */
export interface Painter {
  /** In CSS pixels, and screen pixels for each of them. */
  resize(width: number, height: number, ratio: number): void;
  draw(picture: Picture): void;
  dispose(): void;
}
