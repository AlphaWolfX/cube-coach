/**
 * Still pictures of the cube, for lists and case pages. They come from the same renderer as the live cube,
 * so they look the same, but all of them share one: a phone only allows a few at once.
 */
import type { Hold } from '../cube/hold';
import { NORMALS, type Turn } from '../cube/state';
import { Director, type Highlight } from './director';
import { flatDrawing } from './flat';
import type { Look } from './look';
import type { Picture } from './painter';
import { PIECES } from './pieces';
import { dot, multiply, rotate } from './quat';
import type { Stage } from './stage';

export interface Still {
  state: string;
  hold?: Hold;
  look?: Look;
  highlight?: Highlight;
  /** Shows what isn't in colour on top in gray, so that a pattern there can be read at a glance. */
  plate?: boolean;
  /** An arrow for this turn, in cube names. */
  next?: Turn;
  /** Width and height in CSS pixels. */
  size?: number;
}

const DEFAULT_SIZE = 96;
const SHARPEST = 3;
/** The oldest pictures are forgotten beyond this many. */
const KEEP = 300;
/** The shared renderer is given back when no picture has been needed for this long. */
const IDLE_MS = 8_000;

const done = new Map<string, Promise<string>>();
let stage: Promise<Stage> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let idle: ReturnType<typeof setTimeout> | undefined;

function closeStage(): void {
  void stage?.then((open) => open.dispose(), () => {});
  stage = null;
}

function openStage(): Promise<Stage> {
  stage ??= import('./stage').then(async ({ Stage, loadModel }) => new Stage(document.createElement('canvas'), await loadModel()));
  stage.catch(() => { stage = null; });
  clearTimeout(idle);
  idle = setTimeout(closeStage, IDLE_MS);
  return stage;
}

const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const;

export function pictureOf({ state, hold, look, highlight, plate, next }: Still): Picture {
  const director = new Director({ hold, look, calm: true });
  director.show(state);
  director.highlight(highlight ?? null, -1_000);
  // Seen from the same side as on the big cube.
  if (highlight?.stickers) director.bringIntoView([], -1_000);
  if (next) director.showNext(next, 0);
  const picture = director.picture(0);
  if (!plate) return picture;
  const up = NORMALS[hold?.up ?? 'U'];
  const lit = picture.lit.slice();
  PIECES.forEach(({ sides, placed }, i) => sides.forEach((side, axis) => {
    const at = i * 3 + axis;
    if (side && !lit[at] && dot(rotate(multiply(picture.pieces[i].turned, placed), AXES[axis]), up) > 0.9) lit[at] = -1;
  }));
  return { ...picture, lit };
}

async function draw(picture: Picture, size: number): Promise<string | null> {
  // A second try with a new renderer, in case the browser had taken the first one's graphics card away.
  for (let tries = 0; tries < 2; tries++) {
    const open = await openStage();
    open.resize(size, size, Math.min(devicePixelRatio, SHARPEST));
    open.draw(picture);
    // The picture itself, not an address that would stop working once it's forgotten here.
    const image = open.canvas.toDataURL();
    if (!open.lost) {
      // Lets the page draw a frame between two pictures.
      await new Promise((ok) => setTimeout(ok));
      return image;
    }
    closeStage();
  }
  return null;
}

/** A picture for the src of an <img>. The same one is only drawn once. It never expires. */
export async function still(options: Still): Promise<string> {
  const key = JSON.stringify([options.state, options.hold, options.look, options.highlight, options.plate, options.next, options.size]);
  const known = done.get(key);
  if (known) {
    // Moved to the end, so that it's kept longest.
    done.delete(key);
    done.set(key, known);
    return known;
  }
  const picture = pictureOf(options);
  // One at a time: they share a canvas.
  const image = queue.then(() => draw(picture, options.size ?? DEFAULT_SIZE)).catch((error) => {
    console.warn('Drawing a plain cube:', error);
    return null;
  }).then((drawn) => {
    if (drawn) return drawn;
    // Not kept, so that the next time gets another chance.
    done.delete(key);
    return `data:image/svg+xml,${encodeURIComponent(flatDrawing(picture))}`;
  });
  queue = image;
  done.set(key, image);
  if (done.size > KEEP) done.delete(done.keys().next().value!);
  return image;
}
