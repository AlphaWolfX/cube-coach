/** The cube on a page. It shows what it's told; the true state lives in the session. */
import { COLOUR, type Hold } from '../cube/hold';
import type { Face, NextTurn, Turn } from '../cube/state';
import { Director, type DirectorOptions, type Highlight, type Unshown } from './director';
import { FlatPainter } from './flat';
import type { Look } from './look';
import type { Painter } from './painter';
import type { Quat } from './quat';
import { type Seen, seenIn } from './seen';
import { sharpness } from './sharpness';

export interface CubeViewOptions extends DirectorOptions {
  /** Whether a finger can turn the cube to look around it. It springs back when let go. On by default. */
  drag?: boolean;
}

/** Dragging across the whole view turns the cube this far, in degrees. */
const DRAG = 200;

const loadPainter = async (canvas: HTMLCanvasElement): Promise<Painter> => {
  const { Stage, loadModel } = await import('./stage');
  return new Stage(canvas, await loadModel());
};

export class CubeView {
  /** Resolves once the cube can be seen. */
  readonly ready: Promise<void>;
  private readonly director: Director;
  private readonly canvas = document.createElement('canvas');
  private readonly stop = new AbortController();
  private readonly observers: { disconnect(): void }[] = [];
  private painter: Painter | null = null;
  private frameId = 0;
  private ratio = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private onScreen = true;
  private readonly seen = new IntersectionObserver(([entry]) => { this.onScreen = entry.isIntersecting; this.wake(); });
  private resting = false;
  private label = '';
  /** Hears of every picture that's drawn. For measuring what's really on screen. */
  onFrame: ((seen: Seen) => void) | null = null;

  constructor(private readonly host: HTMLElement, { drag = true, ...options }: CubeViewOptions = {}) {
    this.director = new Director({ calm: matchMedia('(prefers-reduced-motion: reduce)').matches, ...options });
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;opacity:0;transition:opacity .15s';
    host.append(this.canvas);
    if (!host.hasAttribute('role')) host.setAttribute('role', 'img');
    this.describe();
    if (drag) this.followFinger();

    const resize = new ResizeObserver(() => this.resize());
    resize.observe(host);
    this.seen.observe(host);
    this.observers.push(resize, this.seen);
    document.addEventListener('visibilitychange', () => this.wake(), { signal: this.stop.signal });
    // The browser can take the graphics card away, for example after a long time in the background.
    this.canvas.addEventListener('webglcontextlost', (event) => event.preventDefault(), { signal: this.stop.signal });
    this.canvas.addEventListener('webglcontextrestored', () => this.wake(), { signal: this.stop.signal });
    this.ready = this.start();
  }

  /** Jumps straight to a state. */
  show(state: string): void { this.after(this.director.show(state)); }

  /** Turns a layer, in cube names. Turns made close together catch up by themselves. */
  turn(turn: Turn, ms?: number): void { this.after(this.director.turn(turn, performance.now(), ms)); }

  /** Holds a layer part of the way through a turn: 1 is a clockwise quarter. 0, show and turn put it back. */
  setTurn(face: Face, progress: number): void { this.after(this.director.setTurn(face, progress, performance.now())); }

  /** Follows the gyro: how the cube is tilted, starting from white up and green in front. */
  hold(orientation: Quat): void {
    if (this.director.hold(orientation, performance.now())) this.after(true);
  }

  /** Turns the whole cube so these sides are up and in front. Made together with turns, it moves as one with them. */
  setHold(hold: Hold, atOnce?: boolean): void { this.after(this.director.setHold(hold, atOnce)); }

  /** Moves the camera, in degrees to the right of the front and above it. */
  setLook(look: Look, atOnce?: boolean): void { this.after(this.director.setLook(look, performance.now(), atOnce)); }

  /** Keeps some stickers in colour and turns the rest black. null lights everything. */
  highlight(highlight: Highlight | null): void { this.after(this.director.highlight(highlight, performance.now())); }

  /** Shows the turn to make next, in cube names. A real turn clears it. Primes have their own colour, and wrong makes the arrow red, for undoing a mistake. */
  showNext(turn: NextTurn | null, { wrong = false, unshown = {} as Unshown } = {}): void {
    this.after(this.director.showNext(turn, performance.now(), wrong, unshown));
  }

  /** Looks from whichever side shows these pieces better. Returns false if some stay hidden: then use peek. */
  bringIntoView(pieces: readonly string[], colour?: Face): boolean {
    const all = this.director.bringIntoView(pieces, performance.now(), colour);
    this.after(true);
    return all;
  }

  /** Keeps what's marked in view by itself, from further round or from below if it has to, until it's told where to look again. */
  keepInView(pieces: readonly string[], colour?: Face): void {
    this.director.keepInView(pieces, performance.now(), colour);
    this.after(true);
  }

  /** Swings round briefly to show hidden pieces, or the whole far side. Resolves when it swings back, or is cut short. */
  peek(pieces: readonly string[] | null = null): Promise<void> {
    if (this.stop.signal.aborted) return Promise.resolve();
    return new Promise((done) => {
      this.director.peek(pieces, performance.now(), done);
      this.after(true);
    });
  }

  /** A small second cube in the corner, seen from behind. */
  setRearView(on: boolean): void { this.after(this.director.setRearView(on)); }

  /**
   * Draws nothing while the page knows the cube can't be seen. From the first call on, only the page decides:
   * the browser may not notice that a cube it saw outside the screen has slid in.
   */
  rest(resting: boolean): void {
    this.seen.disconnect();
    this.onScreen = true;
    this.resting = resting;
    this.wake();
  }

  dispose(): void {
    this.stop.abort();
    this.observers.forEach((observer) => observer.disconnect());
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.timer);
    this.painter?.dispose();
    this.painter = null;
    this.canvas.remove();
    this.director.stop();
  }

  private async start(): Promise<void> {
    let painter: Painter;
    let shown: HTMLElement = this.canvas;
    try {
      painter = await loadPainter(this.canvas);
    } catch (error) {
      console.warn('Showing a plain cube:', error);
      shown = document.createElement('div');
      shown.style.cssText = this.canvas.style.cssText;
      this.canvas.replaceWith(shown);
      painter = new FlatPainter(shown);
    }
    if (this.stop.signal.aborted) { painter.dispose(); return; }
    this.painter = painter;
    this.resize();
    shown.style.opacity = '1';
  }

  private after(changed: boolean): void {
    if (!changed) return;
    this.describe();
    this.wake();
  }

  private get awake(): boolean { return !!this.painter && this.onScreen && !this.resting && !document.hidden; }

  /** Asks for one frame. Nothing is drawn while nothing changes, or while the cube can't be seen. */
  private wake(): void {
    clearTimeout(this.timer);
    if (!this.frameId && this.awake) this.frameId = requestAnimationFrame((time) => this.frame(time));
  }

  private frame(time: number): void {
    this.frameId = 0;
    if (!this.awake) return;
    if (this.ratio !== sharpness.ratio) this.fit();
    this.paint();
    sharpness.frame(time);
    const wait = this.director.wakeIn;
    if (wait === 0) { this.wake(); return; }
    if (wait !== null) this.timer = setTimeout(() => this.wake(), wait);
    if (sharpness.unsure) this.timeEmpty();
  }

  /** Lets a few frames pass without drawing, to see how quick those are. */
  private timeEmpty(): void {
    requestAnimationFrame((time) => {
      if (this.frameId || !this.awake) return;
      sharpness.rest(time);
      if (sharpness.unsure) this.timeEmpty();
    });
  }

  private paint(): void {
    const now = performance.now();
    const picture = this.director.picture(now);
    this.painter!.draw(picture);
    this.onFrame?.(seenIn(picture, now));
  }

  private fit(): boolean {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height || !this.painter) return false;
    this.ratio = sharpness.ratio;
    this.painter.resize(width, height, this.ratio);
    return true;
  }

  private resize(): void {
    // Drawn at once: a resized canvas is empty until the next frame.
    if (this.fit()) this.paint();
    this.wake();
  }

  private describe(): void {
    const { up, front } = this.director.heldAs;
    const label = `Your cube, ${COLOUR[up]} up, ${COLOUR[front]} in front`;
    if (label !== this.label) this.host.setAttribute('aria-label', (this.label = label));
  }

  /** Sideways drags turn the cube. Up-and-down ones are left to scroll the page. */
  private followFinger(): void {
    this.host.style.touchAction = 'pan-y';
    const { signal } = this.stop;
    let from: PointerEvent | null = null;
    this.host.addEventListener('pointerdown', (event) => {
      if (from || !event.isPrimary) return;
      from = event;
      this.host.setPointerCapture(event.pointerId);
    }, { signal });
    this.host.addEventListener('pointermove', (event) => {
      if (event.pointerId !== from?.pointerId) return;
      const degrees = DRAG / Math.min(this.host.clientWidth, this.host.clientHeight);
      this.after(this.director.drag((from.clientX - event.clientX) * degrees, (event.clientY - from.clientY) * degrees, performance.now()));
      from = event;
    }, { signal });
    for (const end of ['pointerup', 'pointercancel'] as const) {
      this.host.addEventListener(end, (event) => {
        if (event.pointerId !== from?.pointerId) return;
        from = null;
        this.after(this.director.release(performance.now()));
      }, { signal });
    }
  }
}

