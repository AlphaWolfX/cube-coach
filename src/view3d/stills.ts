/**
 * Still pictures of the cube, for lists and case pages. They come from the same renderer as the live cube,
 * so they look the same, but all of them share one: a phone only allows a few at once.
 */
import type { Hold } from '../cube/hold';
import type { Turn } from '../cube/state';
import { Director, type Highlight } from './director';
import { flatDrawing } from './flat';
import type { Look } from './look';
import type { Picture } from './painter';
import type { Stage } from './stage';

export interface Still {
  state: string;
  hold?: Hold;
  look?: Look;
  highlight?: Highlight;
  /** An arrow for this turn, in cube names. */
  next?: Turn;
  /** Width and height in CSS pixels. */
  size?: number;
}

const DEFAULT_SIZE = 96;
const SHARPEST = 3;
/** The oldest pictures are let go beyond this many. */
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

export function pictureOf({ state, hold, look, highlight, next }: Still): Picture {
  const director = new Director({ hold, look, calm: true });
  director.show(state);
  director.highlight(highlight ?? null, -1_000);
  if (next) director.showNext(next, 0);
  return director.picture(0);
}

async function draw(still: Still): Promise<string | null> {
  const picture = pictureOf(still);
  const size = still.size ?? DEFAULT_SIZE;
  // A second try with a new renderer, in case the browser had taken the first one's graphics card away.
  for (let tries = 0; tries < 2; tries++) {
    const open = await openStage();
    open.resize(size, size, Math.min(devicePixelRatio, SHARPEST));
    open.draw(picture);
    const blob = await new Promise<Blob | null>((ok) => open.canvas.toBlob(ok));
    if (blob && !open.lost) return URL.createObjectURL(blob);
    closeStage();
  }
  return null;
}

/** The address of a picture, for an <img>. The same picture is only drawn once. */
export function still(options: Still): Promise<string> {
  const key = JSON.stringify([options.state, options.hold, options.look, options.highlight, options.next, options.size]);
  const known = done.get(key);
  if (known) {
    // Moved to the end, so that it's kept longest.
    done.delete(key);
    done.set(key, known);
    return known;
  }
  // One at a time: they share a canvas.
  const picture = queue.then(() => draw(options)).catch((error) => {
    console.warn('Drawing a plain cube:', error);
    return null;
  }).then((address) => {
    if (address) return address;
    // Not kept, so that the next time gets another chance.
    done.delete(key);
    return `data:image/svg+xml,${encodeURIComponent(flatDrawing(pictureOf(options)))}`;
  });
  queue = picture;
  done.set(key, picture);
  if (done.size > KEEP) {
    const [oldest, address] = done.entries().next().value!;
    done.delete(oldest);
    void address.then((url) => URL.revokeObjectURL(url));
  }
  return picture;
}
