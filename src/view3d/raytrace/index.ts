import { NORMALS, toPieces, type Face, type Turn } from '../../cube/state';
import type { Hold } from '../../cube/hold';
import { Motion } from './motion';
import { Renderer } from './renderer';
import { SceneData, about, compose, fromQuaternion, slotOf } from './scene';
import type { Fineness } from './shaders';
import { STUDIO, type Studio, type Triple } from './studio';

export { STUDIO, type Studio } from './studio';

/**
 * How finely light is worked out. Chosen once, before the first picture, and
 * never changed while the cube is on screen: any change would be visible.
 */
export type Quality = 'full' | 'light';
export const QUALITY: Record<Quality, Fineness & { density: number }> = {
  full: { texels: 24, bounceTexels: 16, parts: 4, rays: 16, density: 3 },
  light: { texels: 16, bounceTexels: 10, parts: 4, rays: 12, density: 2 },
};

export interface Options {
  quality?: Quality;
  studio?: Studio;
  /** Display P3 colour. On by default where the screen has it. */
  wide?: boolean;
}

export interface CubeRenderer {
  /** Jump straight to a state (54 letters, cube names). The mark on the white centre stays as turned as it was. */
  show(state: string): void;
  /** Play a turn (cube names). */
  turn(turn: Turn): void;
  /** Hold a layer part-way: 1 is a clockwise quarter turn. 0 puts it back. */
  setTurn(face: Face, progress: number): void;
  /** How the cube is held, from its gyro. The view glides there. */
  hold(rotation: { x: number; y: number; z: number; w: number }): void;
  setHold(hold: Hold): void;
  /** Pieces that keep their colour, by home faces ("UF", "UFR", "U"); all others go black. */
  highlight(pieces: readonly string[] | null): void;
  resize(): void;
  dispose(): void;
  stats(): { frameMs: number; frames: number; quality: Quality };
}

const byName = (name: string) => [...name].sort().join('');
/** Home faces of the piece now in each slot. */
export function whoIsWhere(state: string): Map<number, string> {
  const at = new Map<number, string>();
  const { cp, ep } = toPieces(state);
  const CORNERS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
  const EDGES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
  const slot = (name: string) => slotOf([...name].reduce<Triple>((p, f) =>
    [p[0] + NORMALS[f as Face][0], p[1] + NORMALS[f as Face][1], p[2] + NORMALS[f as Face][2]], [0, 0, 0]));
  CORNERS.forEach((name, i) => at.set(slot(name), byName(CORNERS[cp[i]])));
  EDGES.forEach((name, i) => at.set(slot(name), byName(EDGES[ep[i]])));
  for (const f of 'URFDLB') at.set(slot(f), f);
  return at;
}

export function create(canvas: HTMLCanvasElement, options: Options = {}): CubeRenderer {
  const quality = options.quality ?? 'full';
  const { density, ...fineness } = QUALITY[quality];
  const studio = options.studio ?? STUDIO;
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('No WebGL 2');
  const wide = options.wide ?? (typeof matchMedia === 'function' && matchMedia('(color-gamut: p3)').matches);
  const canBeWide = wide && 'drawingBufferColorSpace' in gl;
  if (canBeWide) gl.drawingBufferColorSpace = 'display-p3';

  let renderer = new Renderer(gl, fineness, canBeWide);
  const scene = new SceneData(fineness.parts, studio);
  const view = about([0, 1, 0], (studio.yaw * Math.PI) / 180);

  const motion = new Motion();
  let pieces: ReadonlySet<string> | null = null;
  let request = 0;
  let last = 0;
  let frames = 0;
  let frameMs = 0;
  let lost = false;

  const ask = () => {
    if (!request && !lost) request = requestAnimationFrame(frame);
  };

  const recolour = () => {
    if (!pieces) return null;
    const keep = pieces;
    return new Set([...whoIsWhere(scene.state)].filter(([, name]) => keep.has(name)).map(([slot]) => slot));
  };

  function frame(now: number): void {
    request = 0;
    const began = performance.now();
    const moving = motion.step(last ? Math.min(50, now - last) : 16);
    const [x, y, z, w] = motion.held;
    scene.hold = compose(view, fromQuaternion({ x, y, z, w }));
    scene.state = motion.state;
    scene.markTurns = motion.markTurns;
    scene.turning = motion.turning;
    scene.coloured = recolour();
    scene.update(canvas.width, canvas.height);
    renderer.draw(scene, canvas.width, canvas.height);
    frames++;
    frameMs = performance.now() - began;
    last = moving ? now : 0;
    if (moving) request = requestAnimationFrame(frame);
  }

  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    cancelAnimationFrame(request);
    request = 0;
  };
  const onRestored = () => {
    lost = false;
    renderer = new Renderer(gl, fineness, canBeWide);
    ask();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  const api: CubeRenderer = {
    show(state) { motion.show(state); ask(); },
    turn(turn) { motion.turn(turn); ask(); },
    setTurn(face, progress) { motion.setTurn(face, progress); ask(); },
    hold({ x, y, z, w }) { motion.hold([x, y, z, w]); ask(); },
    setHold(hold) { motion.jumpTo(hold); ask(); },
    highlight(names) { pieces = names && new Set(names.map(byName)); ask(); },
    resize() {
      const scale = Math.min(devicePixelRatio || 1, density);
      const width = Math.max(1, Math.round(canvas.clientWidth * scale));
      const height = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      ask();
    },
    dispose() {
      cancelAnimationFrame(request);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      renderer.dispose();
      lost = true;
    },
    stats: () => ({ frameMs, frames, quality }),
  };
  api.resize();
  ask();
  return api;
}
