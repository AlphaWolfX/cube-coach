import { Capacitor } from '@capacitor/core';
import { MeshStandardMaterial, type Quaternion } from 'three';
import type { Hold } from '../cube/hold';
import { CORNER_SLOTS, EDGE_SLOTS, SOLVED, type Face, type Turn, applyTurn } from '../cube/state';
import { CubeView } from '../cube/view';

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
export const ENTRY_NAMES: readonly EntryName[] = ['A', 'B', 'C', 'D'];

type Module = Record<string, unknown>;
type Create = (canvas: HTMLCanvasElement) => CubeEntry | Promise<CubeEntry>;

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

/** D is drawn by the phone itself, behind the page. */
export const isNative = (name: EntryName): boolean => name === 'D';
export const isBuilt = (name: EntryName): boolean => PATHS[name] in FILES;
export const isAvailable = (name: EntryName): boolean => !isNative(name) || (Capacitor.isNativePlatform() && isBuilt(name));

export interface Loaded { entry: CubeEntry; canvas: HTMLCanvasElement; native: boolean; standIn: boolean }

/** Starts an entry in this box, or today's cube if the entry isn't there yet. */
export async function load(name: EntryName, box: HTMLElement): Promise<Loaded> {
  const native = isNative(name);
  const module = await FILES[PATHS[name]]?.();
  const create = module?.create as Create | undefined;
  if (!create) {
    if (native) throw new Error('it isn’t in this build');
    const entry = standIn(box);
    return { entry, canvas: box.querySelector('canvas')!, native, standIn: true };
  }
  const canvas = document.createElement('canvas');
  box.append(canvas);
  return { entry: forgiving(await create(canvas)), canvas, native, standIn: false };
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

/** The same piece whatever order its letters come in. */
const pieceKey = (faces: string): string => faces.split('').sort().join('');

/** For each of the 54 places, the piece that's there now. */
function piecesIn(state: string): string[] {
  return state.split('').map((colour, i) => {
    const slot = [...CORNER_SLOTS, ...EDGE_SLOTS].find((facelets) => facelets.includes(i));
    return slot ? pieceKey(slot.map((facelet) => state[facelet]).join('')) : colour;
  });
}

/** Today's cube, behind the same functions. It can't hold a half-turned layer. */
function standIn(box: HTMLElement): CubeEntry {
  const view = new CubeView(box);
  const renderer = view['renderer'];
  const black = new MeshStandardMaterial({ color: '#17181a', roughness: 0.6 });
  let state = SOLVED;
  let lit: Set<string> | null = null;

  const paint = () => {
    const pieces = piecesIn(state);
    view.show(state);
    view['stickers'].forEach((sticker, i) => { if (lit && !lit.has(pieces[i])) sticker.material = black; });
  };
  return {
    show(next) { state = next; paint(); },
    turn(turn) { state = applyTurn(state, turn); view.turn(turn); },
    setTurn() {},
    hold: (orientation) => view.hold(orientation),
    setHold() {},
    highlight(pieces) { lit = pieces && new Set(pieces.map(pieceKey)); paint(); },
    resize: () => view['resize'](),
    dispose() {
      renderer.setAnimationLoop(null);
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
    stats: () => ({}),
  };
}
