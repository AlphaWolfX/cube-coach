import { Capacitor } from '@capacitor/core';
import { Quaternion, Vector3 } from 'three';
import { FACES, type Turn } from '../cube/state';
import type { EntryStats, Loaded } from './entries';
import { type Pace, cost, paceOf } from './meter';

const TURN_EVERY_MS = 150;
const COST_MS = 3_000;
const EDGE_MS = 10_000;

export interface StressResult {
  start: Pace;
  end: Pace;
  worst: number;
  /** Milliseconds to draw one frame, before and after. */
  cool: number | null;
  warm: number | null;
  /** The picture's size at first, and the smallest it got, in case an entry lowers its resolution. */
  size: string;
  smallest: string;
  stats: EntryStats;
}

export const sizeOf = ({ entry, canvas }: Loaded): string => {
  const { width = canvas.width, height = canvas.height } = entry.stats();
  return `${Math.round(width)} × ${Math.round(height)}`;
};

/** Turns layers and the whole cube without a pause. The same turns every time, so entries can be compared. */
export async function stress(
  loaded: Loaded, turn: (move: Turn) => void, seconds: number, progress: (left: number) => void, stop: AbortSignal,
): Promise<StressResult | null> {
  const { entry, native } = loaded;
  const page: { at: number; gap: number }[] = [];
  const own: { at: number; pace: Pace }[] = [];
  const axis = new Vector3(0.35, 1, 0.1).normalize();
  const angle = new Quaternion();
  const turns = sameTurns();
  const size = sizeOf(loaded);
  let smallest = size;
  let last = 0;
  let nextTurn = 0;
  let counting = 0;
  let running = true;

  const frame = (time: number) => {
    if (!running) return;
    requestAnimationFrame(frame);
    if (time >= nextTurn) { turn(turns()); nextTurn = time + TURN_EVERY_MS; }
    entry.hold(angle.setFromAxisAngle(axis, time / 1400));
    if (counting && last) page.push({ at: time - counting, gap: time - last });
    last = time;
  };
  requestAnimationFrame(frame);

  try {
    progress(seconds);
    const cool = await cost(loaded, COST_MS);
    counting = performance.now();
    last = 0;
    for (let left = seconds; left > 0 && !stop.aborted; left--) {
      progress(left);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const { fps, worst } = entry.stats();
      if (native && fps) own.push({ at: performance.now() - counting, pace: { fps, worst: worst ?? 0 } });
      const now = sizeOf(loaded);
      if (parseInt(now) < parseInt(smallest)) smallest = now;
    }
    const length = performance.now() - counting;
    counting = 0;
    const warm = stop.aborted ? null : await cost(loaded, COST_MS);
    if (stop.aborted || (native ? own : page).length < 3) return null;

    const edge = Math.min(EDGE_MS, length / 3);
    const part = (keep: (at: number) => boolean): Pace => {
      if (!native) return paceOf(page.filter(({ at }) => keep(at)).map(({ gap }) => gap));
      const paces = own.filter(({ at }) => keep(at)).map(({ pace }) => pace);
      return { fps: paces.reduce((sum, { fps }) => sum + fps, 0) / paces.length, worst: Math.max(...paces.map(({ worst }) => worst)) };
    };
    return {
      cool, warm, size, smallest,
      start: part((at) => at <= edge),
      end: part((at) => at >= length - edge),
      worst: part(() => true).worst,
      stats: entry.stats(),
    };
  } finally {
    running = false;
  }
}

/** Pretend random, but identical on every run. Never the same face twice in a row. */
function sameTurns(): () => Turn {
  let seed = 7;
  let last = -1;
  const next = (below: number) => { seed = (seed * 48271) % 2147483647; return seed % below; };
  return () => {
    let face = next(6);
    if (face === last) face = (face + 1) % 6;
    last = face;
    return { face: FACES[face], quarters: next(2) ? 1 : 3 };
  };
}

const whole = (value: number): string => value.toFixed(0);

export function describe(title: string, { start, end, worst, cool, warm, size, smallest, stats }: StressResult): string {
  const slower = end.fps < start.fps * 0.95;
  const lines = [
    `${title}: ${slower ? `slowed from ${whole(start.fps)} to ${whole(end.fps)}` : `steady at ${whole(end.fps)}`} a second`,
    `Longest frame ${whole(worst)} ms`,
    cool === null || warm === null ? 'Drawing time unknown' : `Drawing ${cool.toFixed(1)} ms cool, ${warm.toFixed(1)} ms warm`,
    smallest === size ? size : `${size}, dropped to ${smallest}`,
  ];
  const extra = JSON.stringify(stats);
  if (extra !== '{}') lines.push(extra);
  return lines.join('\n');
}

/** The phone, for the copied results. */
export async function describeDevice(): Promise<string> {
  const { gpu } = navigator as { gpu?: { requestAdapter(): Promise<unknown> } };
  const adapter = await gpu?.requestAdapter().catch(() => null);
  const yes = (value: unknown) => (value ? 'yes' : 'no');
  return [
    `${Capacitor.isNativePlatform() ? 'Installed app' : 'Browser'}, ${screen.width} × ${screen.height} at ${devicePixelRatio}×, `
      + `window ${innerWidth} × ${innerHeight}`,
    `WebGPU ${yes(adapter)}, wide colour ${yes(matchMedia('(color-gamut: p3)').matches)}, `
      + `HDR ${yes(matchMedia('(dynamic-range: high)').matches)}`,
    navigator.userAgent,
  ].join('\n');
}
