import { NORMALS, applyTurn, toPieces, type Face, type Turn } from '../../cube/state';
import { OPPOSITE, SOLVING_HOLD, type Hold } from '../../cube/hold';
import { Renderer } from './renderer';
import { SceneData, about, compose, fromQuaternion, slotOf, type Turned } from './scene';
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

const TURN_MS = 110;
const GLIDE_MS = 45;

type Quaternion = [number, number, number, number];

const multiply = ([ax, ay, az, aw]: Quaternion, [bx, by, bz, bw]: Quaternion): Quaternion => [
  aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz,
];

/** The rotation that takes the held up face to the top and the front face towards you. */
export function holdRotation({ up, front }: Hold): Turned {
  const u = NORMALS[up];
  const f = NORMALS[front];
  const r: Triple = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
  return [[r[0], u[0], f[0]], [r[1], u[1], f[1]], [r[2], u[2], f[2]]];
}

function toQuaternion(m: Turned): Quaternion {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const q: Quaternion[] = [
    [1 + a - e - i, b + d, c + g, f - h], [b + d, 1 - a + e - i, f + h, g - c],
    [c + g, f + h, 1 - a - e + i, b - d], [f - h, g - c, b - d, 1 + a + e + i],
  ];
  const best = q.reduce((x, y, k) => (y[k] > x.value ? { value: y[k], y } : x), { value: -1, y: q[0] }).y;
  const l = Math.hypot(...best);
  return best.map((v) => v / l) as Quaternion;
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

interface Playing { face: Face; from: number; to: number; started: number | null }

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

  let pieces: ReadonlySet<string> | null = null;
  let held: Quaternion = toQuaternion(holdRotation(SOLVING_HOLD));
  let target = held;
  let playing: Playing[] = [];
  let waiting: Turn[] = [];
  let posed: { face: Face; quarters: number } | null = null;
  let request = 0;
  let last = 0;
  let frames = 0;
  let frameMs = 0;
  let lost = false;

  const ask = () => {
    if (!request && !lost) request = requestAnimationFrame(frame);
  };

  const recolour = () => {
    if (!pieces) scene.coloured = null;
    else {
      const keep = pieces;
      scene.coloured = new Set([...whoIsWhere(scene.state)].filter(([, name]) => keep.has(name)).map(([slot]) => slot));
    }
  };

  const commit = (face: Face, quarters: number) => {
    const q = ((quarters % 4) + 4) % 4;
    if (!q) return;
    scene.state = applyTurn(scene.state, { face, quarters: q as Turn['quarters'] });
    if (face === 'U') scene.markTurns = (scene.markTurns + q) % 4;
    recolour();
  };

  /** Moves turning layers on. Returns what to show, or null when all is still. */
  const advance = (now: number) => {
    const start = () => {
      while (waiting.length) {
        const { face, quarters } = waiting[0];
        const by = quarters === 3 ? -1 : quarters;
        const same = playing.find((p) => p.face === face);
        if (same) same.to += by;
        else if (playing.every((p) => OPPOSITE[p.face] === face)) playing.push({ face, from: 0, to: by, started: null });
        else return;
        waiting.shift();
      }
    };
    start();
    // Someone turning quickly shouldn't have to wait for the picture.
    const speed = 1 + waiting.length;
    const at = playing.map((p) => {
      p.started ??= now;
      const k = Math.min(1, ((now - p.started) * speed) / (TURN_MS * Math.max(1, Math.abs(p.to - p.from) * 0.75)));
      return { p, k, quarters: p.from + (p.to - p.from) * (1 - (1 - k) ** 2) };
    });
    for (const { p, k } of at) {
      if (k < 1) continue;
      commit(p.face, p.to);
      playing = playing.filter((q) => q !== p);
    }
    scene.turning = at.filter(({ k }) => k < 1).map(({ p, quarters }) => ({ face: p.face, quarters }));
    if (posed && !scene.turning.length) scene.turning = [posed];
    return playing.length > 0 || waiting.length > 0;
  };

  const glide = (elapsed: number) => {
    const d = held.reduce((sum, v, i) => sum + v * target[i], 0);
    if (Math.abs(d) > 0.9999995) { held = target; return false; }
    const k = 1 - Math.exp(-elapsed / GLIDE_MS);
    // Exactly half a turn away either way round is as short, and a sign of 0 would never arrive.
    const side = d < 0 ? -1 : 1;
    const mixed = held.map((v, i) => v + (side * target[i] - v) * k) as Quaternion;
    const l = Math.hypot(...mixed);
    held = mixed.map((v) => v / l) as Quaternion;
    return true;
  };

  function frame(now: number): void {
    request = 0;
    const began = performance.now();
    const elapsed = last ? Math.min(50, now - last) : 16;
    const turning = advance(now);
    const moving = glide(elapsed);
    const [x, y, z, w] = held;
    scene.hold = compose(view, fromQuaternion({ x, y, z, w }));
    scene.update(canvas.width, canvas.height);
    renderer.draw(scene, canvas.width, canvas.height);
    frames++;
    frameMs = performance.now() - began;
    last = now;
    if (turning || moving) request = requestAnimationFrame(frame);
    else last = 0;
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
    show(state) {
      playing = [];
      waiting = [];
      posed = null;
      scene.state = state;
      recolour();
      ask();
    },
    turn(turn) {
      posed = null;
      waiting.push(turn);
      ask();
    },
    setTurn(face, progress) {
      posed = progress ? { face, quarters: progress } : null;
      ask();
    },
    hold({ x, y, z, w }) {
      const l = Math.hypot(x, y, z, w);
      if (!l) return;
      target = [x / l, y / l, z / l, w / l];
      ask();
    },
    setHold(hold) {
      target = held = toQuaternion(holdRotation(hold));
      ask();
    },
    highlight(names) {
      pieces = names && new Set(names.map(byName));
      recolour();
      ask();
    },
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
