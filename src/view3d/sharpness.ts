/**
 * Picks how many pixels to draw, once for the whole app, so that every cube looks the same.
 *
 * It starts as sharp as the screen, up to a limit, and takes a step down only if drawing is what makes
 * frames slow. Slow frames alone don't prove that: in Low Power Mode a phone shows 30 a second however
 * little there is to do. So when the cube has come to rest, a few empty frames are timed too, and if those
 * are just as slow it stays sharp. A step shows from the next movement on, never on a cube at rest.
 */
const STEPS = [3, 2, 1.5];
const SLOW_MS = 22;
/** Empty frames have to be this much quicker before the drawing is to blame. */
const QUICKER = 0.7;
const SAMPLE = 45;
const EMPTY_SAMPLE = 9;
/** Gaps longer than this are pauses, not slow frames. */
const PAUSE_MS = 120;

const typical = (gaps: number[]) => gaps.sort((a, b) => a - b)[gaps.length >> 1];

export class Sharpness {
  private limit = STEPS[0];
  private drawn: number[] = [];
  private empty: number[] = [];
  private last = -Infinity;
  private resting = false;
  /** How long frames took while drawing, if that was too long. */
  private slow: number | null = null;

  constructor(private readonly screen: () => number) {}

  /** Screen pixels for each CSS pixel. */
  get ratio(): number { return Math.min(this.screen(), this.limit); }

  /** Whether it needs to see a few empty frames. */
  get unsure(): boolean { return this.slow !== null; }

  /** Call for each frame with something drawn in it, with the frame's own time. Several cubes may share a frame. */
  frame(now: number): void {
    const gap = now - this.last;
    this.last = now;
    this.resting = false;
    this.empty = [];
    if (gap <= 0 || gap > PAUSE_MS) return;
    this.drawn.push(gap);
    if (this.drawn.length < SAMPLE) return;
    const took = typical(this.drawn);
    this.drawn = [];
    this.slow = took > SLOW_MS && this.lower ? took : null;
  }

  /** Call for each frame with nothing drawn, for as long as it's unsure. */
  rest(now: number): void {
    const gap = now - this.last;
    this.last = now;
    // The first gap still has the last drawing in it.
    if (this.resting && gap > 0) this.empty.push(gap);
    this.resting = true;
    if (this.slow === null || this.empty.length < EMPTY_SAMPLE) return;
    if (this.lower && typical(this.empty) < this.slow * QUICKER) this.limit = this.lower;
    this.slow = null;
    this.empty = [];
  }

  private get lower(): number | undefined { return STEPS.find((step) => step < this.ratio); }
}

/** The one that every cube on the page uses. */
export const sharpness = new Sharpness(() => globalThis.devicePixelRatio ?? 1);
