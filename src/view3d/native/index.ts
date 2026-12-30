/**
 * The cube drawn by the iPhone itself, for the installed app only (ios/App/App/Cube).
 *
 * The canvas only marks the place. Over it lies an empty scrolling box, which iOS shows as a scroll view of its own
 * inside the page, and the app puts the cube into that. So whatever the page does to that part of itself (scroll it,
 * move it, fade it, cover it, draw behind it) happens to the cube too.
 */
import { registerPlugin } from '@capacitor/core';
import type { Hold } from '../../cube/hold';
import type { Face, Turn } from '../../cube/state';

interface Quaternion { x: number; y: number; z: number; w: number }

type Step =
  | ['show', string] | ['turn', Face, number] | ['setTurn', Face, number] | ['hold', number, number, number, number]
  | ['setHold', Face, Face] | ['highlight', readonly string[] | null] | ['camera', number, number];

export interface Stats {
  /** Over the last second: frames shown, the longest time between two of them, and average milliseconds of graphics work. */
  fps: number;
  worst: number;
  ms: number;
  worstMs: number;
  width: number;
  height: number;
  thermalState: 'nominal' | 'fair' | 'serious' | 'critical' | '';
}

interface CubePlugin {
  /** Puts a cube into the box of this size whose contents stick out this far. Fails if there's no such box. */
  place(box: { page: number; id: number; across: number; down: number; width: number; height: number }): Promise<void>;
  send(steps: { page: number; id: number; steps: Step[] }): Promise<void>;
  remove(cube: { page: number; id: number }): Promise<void>;
  stats(cube: { page: number; id: number }): Promise<Stats>;
  picture(picture: { steps: Step[]; size: number }): Promise<{ data: string }>;
}

const plugin = registerPlugin<CubePlugin>('Cube');

/** Where the cube is seen from. The picture is as tall as it is wide. */
export interface Camera {
  /** How far away, in pieces. */
  distance: number;
  /** How much fits across the picture at the cube's centre, in pieces. */
  field: number;
}

export interface Cube {
  /** Jump to a state. */
  show(state: string): void;
  turn(turn: Turn): void;
  /** Hold one layer part of the way round, in clockwise quarter turns. 0 lets go. */
  setTurn(face: Face, progress: number): void;
  /** How the cube is held. No rotation is white up, green in front. */
  hold(orientation: Quaternion): void;
  setHold(hold: Hold): void;
  /** Pieces by their home faces, such as UB or F. Everything else goes black; null brings all colours back. */
  highlight(pieces: readonly string[] | null): void;
  /** Nothing to do: the cube follows its canvas on its own. */
  resize(): void;
  dispose(): void;
  /** The newest numbers at hand. Asking also fetches newer ones. */
  stats(): Stats;
}

/** How far a box's contents stick out tells the app which box is whose. No real scroller is this wide. */
const DOWN = 2000;
const across = (id: number) => 2000 + id * 10;
let made = 0;
/** Tells the app when a new page has started, so that it lets go of the last page's cubes even if that page crashed. */
const page = performance.timeOrigin;

/** An empty box right over the canvas, which stays there without any script. */
function boxOver(canvas: HTMLCanvasElement, id: number): HTMLElement {
  const name = `--cube-${id}`;
  canvas.style.setProperty('anchor-name', name);
  // Scrolling between the box and the page would otherwise leave it a frame behind.
  const parent = canvas.parentElement!;
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = `position: absolute; position-anchor: ${name}; top: anchor(top); left: anchor(left);
    width: anchor-size(width); height: anchor-size(height); overflow: scroll; scrollbar-width: none; pointer-events: none; transition: visibility 1ms`;
  const contents = document.createElement('div');
  contents.style.cssText = `width: calc(100% + ${across(id)}px); height: calc(100% + ${DOWN}px)`;
  box.append(contents);
  canvas.after(box);
  return box;
}

/** Fails if the app can't draw the cube, so that the page can fall back to another one. */
export async function create(canvas: HTMLCanvasElement, { camera }: { camera?: Camera } = {}): Promise<Cube> {
  if (!CSS.supports('anchor-name', '--cube')) throw new Error('The native cube needs iOS 26 or later');
  const id = ++made;
  const box = boxOver(canvas, id);
  const place = () => plugin.place({ page, id, across: across(id), down: DOWN, width: box.offsetWidth, height: box.offsetHeight });

  let steps: Step[] = [];
  let isGone = false;
  const send = (step: Step) => {
    if (isGone) return;
    // Everything asked for in one go shows in the same frame.
    if (steps.push(step) > 1) return;
    queueMicrotask(() => {
      if (!isGone) void plugin.send({ page, id, steps });
      steps = [];
    });
  };
  const isShown = () => box.offsetWidth > 0 && getComputedStyle(box).visibility === 'visible';
  // A page that's hidden and shown again gets a new box from iOS. A new size has to be passed on.
  const placeAgain = () => { if (!isGone && isShown()) place().catch(console.error); };
  const seen = new ResizeObserver(placeAgain);
  // The box has a very short transition, only to hear when something around it is made visible.
  box.addEventListener('transitionend', placeAgain);
  const dispose = () => {
    if (isGone) return;
    isGone = true;
    removeEventListener('pagehide', dispose);
    seen.disconnect();
    box.remove();
    canvas.style.removeProperty('anchor-name');
    void plugin.remove({ page, id });
  };
  addEventListener('pagehide', dispose);

  if (camera) send(['camera', camera.distance, camera.field]);

  let stats: Stats = { fps: 0, worst: 0, ms: 0, worstMs: 0, width: 0, height: 0, thermalState: '' };
  // On a hidden page it's placed once the page is shown.
  if (isShown()) {
    // iOS only makes the box when the page is next drawn.
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    await place().catch((error: unknown) => {
      dispose();
      throw error;
    });
    stats = await plugin.stats({ page, id });
  }
  seen.observe(box);
  let asking = false;
  return {
    show: (state) => send(['show', state]),
    turn: ({ face, quarters }) => send(['turn', face, quarters]),
    setTurn: (face, progress) => send(['setTurn', face, progress]),
    hold: ({ x, y, z, w }) => send(['hold', x, y, z, w]),
    setHold: ({ up, front }) => send(['setHold', up, front]),
    highlight: (pieces) => send(['highlight', pieces]),
    resize() {},
    dispose,
    stats() {
      if (!asking && !isGone) {
        asking = true;
        plugin.stats({ page, id }).then((newest) => { stats = newest; }, console.error).finally(() => { asking = false; });
      }
      return stats;
    },
  };
}

export interface Still {
  state: string;
  hold?: Hold;
  /** Pieces that keep their colours; the rest go black. */
  highlight?: readonly string[] | null;
  /** A layer caught part of the way round, in clockwise quarter turns. */
  turn?: { face: Face; progress: number };
  /** Width and height in CSS pixels. */
  size?: number;
  camera?: Camera;
}

/** The oldest pictures are let go beyond this many. */
const KEEP = 300;
const stills = new Map<string, Promise<string>>();

/** The address of a picture for an <img>, drawn just like the live cube. The same picture is only drawn once. */
export function still({ state, hold, highlight, turn, size = 96, camera }: Still): Promise<string> {
  const steps: Step[] = [['show', state]];
  if (hold) steps.push(['setHold', hold.up, hold.front]);
  if (highlight) steps.push(['highlight', highlight]);
  if (turn) steps.push(['setTurn', turn.face, turn.progress]);
  if (camera) steps.push(['camera', camera.distance, camera.field]);
  const pixels = Math.round(size * devicePixelRatio);
  const key = JSON.stringify([steps, pixels]);
  const picture = stills.get(key) ?? plugin.picture({ steps, size: pixels }).then(({ data }) => `data:image/png;base64,${data}`);
  // Moved to the end, so that it's kept longest.
  stills.delete(key);
  stills.set(key, picture);
  picture.catch(() => stills.delete(key));
  if (stills.size > KEEP) stills.delete(stills.keys().next().value!);
  return picture;
}
