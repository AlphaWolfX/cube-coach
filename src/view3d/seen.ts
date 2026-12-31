/** What's on screen at one moment, for measuring it: whether a slice really shows as only the middle moving. */
import { turnedPose } from './motion';
import type { Picture } from './painter';
import { multiply } from './quat';

export interface Seen {
  /** In milliseconds, by the clock the pictures are drawn by. */
  at: number;
  /** How each piece is turned as the camera sees it, in the order of PIECES: x, y, z and w for each. */
  turned: number[];
  /** Where each is in the cube, before the layer that's turning: three numbers for each. */
  places: number[];
  /** An arrow asks for a turn. */
  arrow: boolean;
  /** And its layer leans to show the way, which isn't a turn. */
  leans: boolean;
}

export function seenIn({ toCamera, pieces, turning, arrow, leans = false }: Picture, at: number): Seen {
  const turned: number[] = [];
  const places: number[] = [];
  for (const pose of pieces) {
    const { x, y, z, w } = multiply(toCamera, turnedPose(pose, turning).turned);
    turned.push(x, y, z, w);
    places.push(...pose.at);
  }
  return { at, turned, places, arrow: !!arrow, leans };
}
