/** Where the cube is seen from, and what can be seen from there. */
import { cubeFace, type Hold } from '../cube/hold';
import { FACES, type Face, NORMALS, type NextTurn, type Turn, type Vec } from '../cube/state';
import { PIECES, type Sticker } from './pieces';
import { axisOf } from './motion';
import { DEGREE, type Quat, angleBetween, around, cross, dot, fromAxes, invert, multiply, rotate } from './quat';

/** Degrees to the right of the front, and above it. */
export interface Look { turn: number; height: number }

/** Shows the front, the top and the right side. */
export const USUAL_LOOK: Look = { turn: 30, height: 24 };
/** Degrees from top to bottom of the picture, and how far away the camera is, in pieces. The cube fits at any tilt. */
export const FIELD = 30;
export const DISTANCE = 10.1;

export const lookTurn = ({ turn, height }: Look): Quat =>
  multiply(around([1, 0, 0], height * DEGREE), around([0, 1, 0], -turn * DEGREE));

/** Turns the cube so that a hold's sides are up and in front. */
export const holdTurn = (hold: Hold): Quat =>
  invert(fromAxes(NORMALS[cubeFace(hold, 'R')], NORMALS[hold.up], NORMALS[hold.front]));

/** The hold nearest to a tilt. */
export function nearestHold(orientation: Quat): Hold {
  const towards = (direction: Vec, not?: Face): Face => {
    const score = (face: Face) => (not && Math.abs(dot(NORMALS[face], NORMALS[not])) > 0.5 ? -9 : dot(rotate(orientation, NORMALS[face]), direction));
    return FACES.reduce((best, face) => (score(face) > score(best) ? face : best));
  };
  const up = towards([0, 1, 0]);
  return { up, front: towards([0, 0, 1], up) };
}

/** How squarely a sticker faces the camera: 1 is straight on, 0 or less is hidden. */
export function facing(sticker: Sticker, at: Vec, toCamera: Quat): number {
  const normal = rotate(toCamera, sticker.normal);
  const centre = rotate(toCamera, [0, 1, 2].map((k) => at[k] + sticker.normal[k] / 2) as unknown as Vec);
  const ray: Vec = [-centre[0], -centre[1], DISTANCE - centre[2]];
  return dot(normal, ray) / Math.hypot(...ray);
}

/** A sticker seen flatter than this is hard to read. */
export const READABLE = 0.2;

export interface Placed { sticker: Sticker; at: Vec }

export const readable = (placed: readonly Placed[], toCamera: Quat): Placed[] =>
  placed.filter(({ sticker, at }) => facing(sticker, at, toCamera) > READABLE);

/** From the right or the left: whichever shows more of the given stickers. */
export function clearerSide(placed: readonly Placed[], orientation: Quat, look = USUAL_LOOK): Look {
  const right = { turn: Math.abs(look.turn), height: look.height };
  const left = { turn: -Math.abs(look.turn), height: look.height };
  const count = (from: Look) => readable(placed, multiply(lookTurn(from), orientation)).length;
  return count(left) > count(right) ? left : right;
}

/** The smallest swing that shows all the given stickers' pieces, or else as many as possible. */
export function peekLook(placed: readonly Placed[], orientation: Quat, from: Look): Look {
  let best = from;
  let bestScore = -Infinity;
  for (const by of [0, -90, 90, 180]) {
    for (const height of [from.height, -from.height]) {
      const look = { turn: from.turn + by, height };
      const toCamera = multiply(lookTurn(look), orientation);
      const seen = readable(placed, toCamera).length;
      // More stickers always win. Between equals, the shorter way.
      const score = seen * 1000 - Math.abs(by) - Math.abs(height - from.height);
      if (score > bestScore) { bestScore = score; best = look; }
    }
  }
  return best;
}

/**
 * Where the two usual sides don't reach: from below, from further round, and from both. The back and the underside
 * each show from some of them, and none is more than a quarter turn and a tip away, so it never spins.
 */
export const furtherLooks = ({ turn, height }: Look): Look[] => {
  const side = Math.abs(turn);
  return [1, -1].flatMap((to) => [{ turn: to * side, height: -height }, { turn: to * (side + 90), height }, { turn: to * (side + 90), height: -height }]);
};

/** How far the camera goes from one look to another, as an angle. */
export const lookAngle = (a: Look, b: Look): number => angleBetween(lookTurn(a), lookTurn(b));

/** How many of these marks show. One readable sticker of a piece or of a place is enough to find it. */
export const marksSeen = (marks: readonly (readonly Placed[])[], toCamera: Quat, least = READABLE): number =>
  marks.filter((mark) => mark.some(({ sticker, at }) => facing(sticker, at, toCamera) > least)).length;

/** The view from exactly the other side: it shows every sticker the first one hides. */
export const fromBehind = ({ turn, height }: Look): Look => ({ turn: turn + 180, height: -height });

/**
 * How wide the small view from behind is, in the top right corner. At the usual looks it stays clear of the
 * cube, and it grows where a tall or wide picture leaves more room.
 */
export function rearSize(width: number, height: number): number {
  const short = Math.min(width, height);
  return Math.min(short * 0.3, short * 0.22 + Math.max((height - width) * 0.35, (width - height) * 0.15));
}

/** The way an arrow lies on a layer: along two neighbouring sides, over the edge they share. */
export interface Band { axis: Vec; from: Vec; to: Vec; half: boolean; /** On the middle layer. */ middle?: boolean; /** Across this side's layer and the middle one. */ wide?: boolean }

/** Keep the arrow where it is unless another edge faces the camera clearly more. */
const STAY = 0.35;

/**
 * Lays an arrow for a turn over the edge of its layer nearest the camera. It runs from the middle of one
 * side to the middle of the next, which is exactly how far a quarter turn carries a sticker.
 */
export function arrowBand({ face, quarters, middle, wide }: NextTurn, toCamera: Quat, before?: Band | null): Band {
  const axis = NORMALS[face];
  const camera = rotate(invert(toCamera), [0, 0, 1]);
  const sides = FACES.map((f) => NORMALS[f]).filter((_, i) => axisOf(FACES[i]) !== axisOf(face));
  let best: Band | null = null;
  let bestScore = -Infinity;
  for (const from of sides) {
    // Clockwise, looking at the face from outside.
    const next = cross(from, axis);
    const to = quarters === 3 ? cross(axis, from) : next;
    let score = dot(camera, from) + dot(camera, to);
    if (before && before.axis === axis && dot(before.from, from) > 0.5 && dot(before.to, to) > 0.5) score += STAY;
    if (score > bestScore) { bestScore = score; best = { axis, from, to, half: quarters === 2, ...(middle && { middle }), ...(wide && { wide }) }; }
  }
  return best!;
}

export const placedStickers = (stickers: readonly Sticker[], places: readonly { at: Vec }[], wanted: (sticker: Sticker) => boolean): Placed[] =>
  stickers.filter(wanted).map((sticker) => ({ sticker, at: places[sticker.piece].at }));

/** The cube seen from anywhere stays inside this share of half the canvas, so a ring can be drawn around it. */
export const REACH = Math.tan(Math.asin(Math.hypot(...PIECES[0].home) * 1.4945 / DISTANCE)) / Math.tan((FIELD / 2) * DEGREE);
