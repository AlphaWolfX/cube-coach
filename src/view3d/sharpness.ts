/**
 * Picks how many pixels to draw. It starts as sharp as the screen, up to a limit, and takes a step down
 * only if frames come too slowly while something moves. If that doesn't help, the pixels weren't the
 * problem (a phone in Low Power Mode draws 30 times a second however little there is to do), so it goes back.
 */
const STEPS = [3, 2, 1.5];
const SLOW_MS = 22;
const SAMPLE = 45;
/** Gaps longer than this are pauses, not slow frames. */
const PAUSE_MS = 120;

export class Sharpness {
  private gaps: number[] = [];
  private last = -Infinity;
  private before: { ratio: number; typical: number } | null = null;
  private decided = false;
  ratio: number;

  constructor(private readonly screen: number) { this.ratio = Math.min(screen, STEPS[0]); }

  /** Call for each frame. Returns whether the ratio changed. */
  frame(now: number): boolean {
    const gap = now - this.last;
    this.last = now;
    if (this.decided || gap > PAUSE_MS) return false;
    this.gaps.push(gap);
    if (this.gaps.length < SAMPLE) return false;
    const typical = this.gaps.sort((a, b) => a - b)[SAMPLE >> 1];
    this.gaps = [];
    if (this.before && typical > this.before.typical * 0.85) {
      this.ratio = this.before.ratio;
      this.decided = true;
      return true;
    }
    const lower = STEPS.find((step) => step < this.ratio);
    if (typical <= SLOW_MS || !lower) return false;
    this.before = { ratio: this.ratio, typical };
    this.ratio = lower;
    return true;
  }
}
