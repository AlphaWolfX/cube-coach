import { Capacitor } from '@capacitor/core';
import type { Quaternion } from 'three';
import type { Hold } from '../cube/hold';
import type { Face, Turn } from '../cube/state';
import type { CubeView } from '../view3d';
import { DISTANCE, FIELD } from '../view3d/look';

/** What an entry may report about itself. All optional: the page measures web entries on its own. */
export interface EntryStats {
  /** Frames a second and the longest frame, over the last second or so. Needed from native entries. */
  fps?: number;
  worst?: number;
  /** Milliseconds the graphics chip spends on a frame. */
  ms?: number;
  width?: number;
  height?: number;
  [anything: string]: unknown;
}

/** What every cube in the contest can do. States, turns and pieces use cube names. */
export interface CubeEntry {
  /** Resolves once it can be seen, for entries that load files first. */
  ready?: Promise<void>;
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
  resize(): void;
  dispose(): void;
  stats(): EntryStats;
}

export type EntryName = 'A' | 'B' | 'C' | 'D';
export const ENTRY_NAMES: readonly EntryName[] = ['C', 'D'];
export const TITLES: Record<EntryName, string> = { A: 'Stored light', B: 'Ray tracing', C: 'three.js', D: 'Apple' };

type Module = Record<string, unknown>;
interface Options { files?: string; camera?: { distance: number; field: number } }
type Create = (canvas: HTMLCanvasElement, options?: Options) => CubeEntry | Promise<CubeEntry>;

/** Missing files are simply not in here, so the page builds and runs before the entries are finished. */
const FILES = import.meta.glob<Module>([
  '../view3d/index.ts', '../view3d/photo/index.ts', '../view3d/raytrace/index.ts', '../view3d/native/index.ts',
]);
const PATHS: Record<EntryName, string> = {
  A: '../view3d/photo/index.ts',
  B: '../view3d/raytrace/index.ts',
  C: '../view3d/index.ts',
  D: '../view3d/native/index.ts',
};

/** D is drawn by the phone itself, inside the page. */
export const isNative = (name: EntryName): boolean => name === 'D';
export const isAvailable = (name: EntryName): boolean => PATHS[name] in FILES && (!isNative(name) || Capacitor.isNativePlatform());

const OPTIONS: Partial<Record<EntryName, Options>> = {
  // The stored light sits beside the main page, one folder up from this one.
  A: { files: '../photo/' },
  // C's own camera, so that switching between the two moves nothing.
  D: { camera: { distance: DISTANCE, field: 2 * DISTANCE * Math.tan((FIELD * Math.PI) / 360) } },
};

export interface Loaded { entry: CubeEntry; canvas: HTMLCanvasElement; native: boolean }

/** Starts an entry in this box. */
export async function load(name: EntryName, box: HTMLElement): Promise<Loaded> {
  const module = await FILES[PATHS[name]]?.();
  if (name === 'C' && module) return startC(module as { CubeView: typeof CubeView }, box);
  const create = module?.create as Create | undefined;
  if (!create) throw new Error('it isn’t in this build');
  const canvas = document.createElement('canvas');
  box.append(canvas);
  const entry = await create(canvas, OPTIONS[name]);
  await entry.ready;
  return { entry: forgiving(entry), canvas, native: isNative(name) };
}

/** An unfinished entry may lack some of its functions. The rest should still work. */
function forgiving(entry: CubeEntry): CubeEntry {
  return new Proxy(entry, {
    get(target, key) {
      const value = Reflect.get(target, key) as unknown;
      if (typeof value === 'function') return value.bind(target);
      return value ?? (() => (key === 'stats' ? {} : undefined));
    },
  });
}

/** C is the app's own cube, which makes its canvas itself. Seen from the same side as the others. */
async function startC(module: { CubeView: typeof CubeView }, box: HTMLElement): Promise<Loaded> {
  const view = new module.CubeView(box, { drag: false });
  view.setLook({ turn: 40, height: 32 }, true);
  await view.ready;
  const canvas = box.querySelector('canvas');
  if (!canvas) throw new Error('this browser can’t draw it');
  const entry: CubeEntry = {
    show: (state) => view.show(state),
    turn: (turn) => view.turn(turn),
    setTurn: (face, progress) => view.setTurn(face, progress),
    hold: (orientation) => view.hold(orientation),
    setHold: (hold) => view.setHold(hold),
    highlight: (pieces) => view.highlight(pieces && { pieces }),
    resize() {},
    dispose: () => view.dispose(),
    stats: () => ({}),
  };
  return { entry, canvas, native: false };
}
