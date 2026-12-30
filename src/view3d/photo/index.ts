/**
 * The cube with precomputed light: how light reaches every point, through the gaps, past a turning layer and from
 * neighbouring stickers, is worked out ahead of time, so the same soft light is there at every angle and moment.
 *
 * `create(canvas)` is all a page needs. Turns and pieces are in cube names: white is U, green F, red R.
 */
import type { Face, Turn } from '../../cube/state';
import type { Hold } from '../../cube/hold';
import { arrange, prepare } from './arrange';
import { loadLight, loadPieces } from './files';
import { type Quat, fromQuat, times } from './matrix';
import { Motion } from './motion';
import { Renderer } from './renderer';
import { VIEW } from './scene';
import { holdQuat, litStickers } from './pieces';

export interface CubeRenderer {
  /** Resolves once the cube is on screen. */
  readonly ready: Promise<void>;
  /** Jump to a state (54 letters). `markTurns` is how far the white centre has twisted, if known. */
  show(state: string, markTurns?: number): void;
  turn(turn: Turn): void;
  /** Hold a layer part-way, in clockwise quarter turns. 0 lets go. */
  setTurn(face: Face, progress: number): void;
  /** How the cube is held. No rotation is white up, green in front. */
  hold(orientation: Quat, atOnce?: boolean): void;
  setHold(hold: Hold, atOnce?: boolean): void;
  /** Pieces that keep their colour, by home faces such as UB, or single stickers, true for each to keep. null lights all. */
  highlight(what: readonly string[] | readonly boolean[] | null, atOnce?: boolean): void;
  resize(): void;
  dispose(): void;
  /** Frames drawn so far, and milliseconds of script in the last one. */
  stats(): { frames: number; script: number; width: number; height: number };
}

export interface Options {
  /** Pixels for each point of the page. The screen's own by default, up to 3. */
  density?: number;
  /** Display P3 colour where the screen has it. */
  wide?: boolean;
  /** Small flaws of a real cube, such as pieces that sit a hair off. On by default. */
  flaws?: boolean;
  /** Where pieces.bin and light.bin are. */
  files?: string;
}

/** Colours going out or coming back take this long. */
const FADE_MS = 160;

export function create(canvas: HTMLCanvasElement, options: Options = {}): CubeRenderer {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('No WebGL 2');
  const wide = (options.wide ?? matchMedia('(color-gamut: p3)').matches) && 'drawingBufferColorSpace' in gl;
  if (wide) gl.drawingBufferColorSpace = 'display-p3';
  const density = Math.min(3, options.density ?? devicePixelRatio);
  const files = options.files ?? `${import.meta.env.BASE_URL}photo/`;

  const motion = new Motion();
  let renderer: Renderer | null = null;
  let request = 0;
  let gone = false;
  let frames = 0;
  let script = 0;
  /** What was asked to stay lit, and how lit each sticker was when that changed. */
  let wanted: readonly string[] | readonly boolean[] | null = null;
  let before: Float32Array | null = null;
  let changed = -Infinity;

  const litNow = (state: string, now: number): Float32Array => {
    const lit = litStickers(state, wanted);
    const share = (now - changed) / FADE_MS;
    if (before && share < 1) for (let i = 0; i < 54; i++) lit[i] = before[i] + (lit[i] - before[i]) * share * share * (3 - 2 * share);
    return lit;
  };

  const frame = (now: number) => {
    request = 0;
    if (!renderer || gone) return;
    const started = performance.now();
    const moving = motion.advance(now);
    const pose = motion.pose(now);
    renderer.draw({
      state: pose.state, markTurns: pose.markTurns, arrangement: arrange(pose.face, pose.turned),
      held: times(VIEW, fromQuat(pose.held)), lit: litNow(pose.state, now), loose: options.flaws ?? true,
    }, { framebuffer: null, x: 0, y: 0, width: canvas.width, height: canvas.height });
    frames++;
    script = performance.now() - started;
    if (moving || now - changed < FADE_MS) wake();
  };
  // Nothing is drawn while nothing changes.
  const wake = () => { if (!request && !gone && renderer) request = requestAnimationFrame(frame); };

  const resize = () => {
    const width = Math.max(1, Math.round((canvas.clientWidth || canvas.width) * density));
    const height = Math.max(1, Math.round((canvas.clientHeight || canvas.height) * density));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    // A resized canvas is empty until it's drawn again, so don't wait for the next frame.
    if (renderer) { cancelAnimationFrame(request); frame(performance.now()); }
  };

  const loaded = Promise.all([loadPieces(`${files}pieces.bin`), loadLight(`${files}light.bin`)]);
  const start = async () => {
    const [pieces, light] = await loaded;
    if (gone) return;
    prepare();
    renderer = new Renderer(gl, pieces, light, wide);
    resize();
  };
  const ready = start();
  // The system can take the graphics card away, for example after a long time in the background.
  const lost = (event: Event) => { event.preventDefault(); renderer = null; };
  const back = () => void start();
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', back);

  return {
    ready,
    show(state, markTurns) { motion.show(state, markTurns); wake(); },
    turn(turn) { motion.turn(turn); wake(); },
    setTurn(face, progress) { motion.setTurn(face, progress); wake(); },
    hold(orientation, atOnce) { motion.hold(orientation, atOnce); wake(); },
    setHold(hold, atOnce) { motion.hold(holdQuat(hold), atOnce); wake(); },
    highlight(what, atOnce = false) {
      const now = performance.now();
      before = atOnce ? null : litNow(motion.pose(now).state, now);
      wanted = what;
      changed = atOnce ? -Infinity : now;
      wake();
    },
    resize,
    dispose() {
      gone = true;
      cancelAnimationFrame(request);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', back);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
    stats: () => ({ frames, script, width: canvas.width, height: canvas.height }),
  };
}
