/**
 * Measures drawing from outside, the same way for every web entry.
 *
 * Frame times alone can't separate two entries that both keep up with the screen, so `cost`
 * also waits for the graphics chip after each drawing and times how long that took.
 */
import type { Loaded } from './entries';

export interface Pace { fps: number; worst: number }

const KEEP_MS = 3_000;
const ASK_MS = 500;
const nativeFrame = window.requestAnimationFrame.bind(window);
let probe: { canvas: HTMLCanvasElement; spent: number; overhead: number; frames: Set<number> } | null = null;

// Before any entry starts, so that all their drawing passes through here.
window.requestAnimationFrame = (callback) => nativeFrame((time) => {
  if (!probe) { callback(time); return; }
  const { canvas } = probe;
  const start = performance.now();
  callback(time);
  if (!probe || !waitForDrawing(canvas)) return;
  const done = performance.now();
  waitForDrawing(canvas);
  probe.spent += done - start;
  probe.overhead += performance.now() - done;
  probe.frames.add(time);
});

/** Reading a pixel back only returns once everything before it is drawn. */
function waitForDrawing(canvas: HTMLCanvasElement): boolean {
  const gl = canvas.getContext('webgl2');
  if (!gl || gl.isContextLost()) return false;
  const target = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  const buffer = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
  return true;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Average milliseconds to draw one frame, waiting for the graphics chip. Null if this entry can't be timed. */
export async function cost({ entry, canvas, native }: Loaded, ms: number): Promise<number | null> {
  if (native) {
    // The page can't time what the phone draws itself, so ask. An answer is from the time before,
    // and about the second before that: the first few still include what came earlier.
    const times: number[] = [];
    for (let passed = ASK_MS; passed <= ms; passed += ASK_MS) {
      await wait(ASK_MS);
      const { ms: spent } = entry.stats();
      if (spent && passed >= 1000 + ASK_MS) times.push(spent);
    }
    return times.length ? times.reduce((sum, one) => sum + one, 0) / times.length : null;
  }
  const mine = { canvas, spent: 0, overhead: 0, frames: new Set<number>() };
  probe = mine;
  await wait(ms);
  probe = null;
  return mine.frames.size ? Math.max(0, (mine.spent - mine.overhead) / mine.frames.size) : null;
}

/** How often the page gets to draw when there's nothing to do: 60, or 120 where that's switched on. */
export async function pageRate(): Promise<number> {
  const times: number[] = [];
  while (times.length < 60) times.push(await new Promise<number>((resolve) => nativeFrame(resolve)));
  return Math.round((59 * 1000) / (times[59] - times[0]));
}

/** Frames a second and the longest gap between two frames, over the last few seconds. */
export class Meter {
  private frames: { at: number; gap: number }[] = [];
  private last = 0;

  tick(time: number): void {
    if (this.last) this.frames.push({ at: time, gap: time - this.last });
    this.last = time;
    while (this.frames.length && this.frames[0].at < time - KEEP_MS) this.frames.shift();
  }

  reset(): void { this.frames = []; this.last = 0; }

  read(): Pace | null {
    return this.frames.length < 5 ? null : paceOf(this.frames.map((frame) => frame.gap));
  }
}

export function paceOf(gaps: readonly number[]): Pace {
  const total = gaps.reduce((sum, gap) => sum + gap, 0);
  return { fps: (gaps.length * 1000) / total, worst: Math.max(...gaps) };
}
