/**
 * The realistic cube. Pages use only what's exported here; how it's drawn is private to this folder.
 *
 * Turns and sides are in cube names (white is U, green F, red R). Pieces are named by the sides they belong
 * to, wherever they are now: UB is the white-blue edge, U the white centre.
 */
export { CubeView, type CubeViewOptions } from './view';
export { still, type Still } from './stills';
export type { Highlight } from './director';
export { type Look, REACH, USUAL_LOOK } from './look';
export { ARROW_STYLES, type ArrowStyle } from './painter';
export type { Quat } from './quat';
