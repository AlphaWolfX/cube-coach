import './CubeStage.css';
import { signal } from '@preact/signals';
import { type ComponentChildren, createContext } from 'preact';
import { useContext, useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { classes } from './reactive';

/**
 * There is one cube, and it never reloads. Pages only say where it goes, with a
 * `CubeStage`; the `CubeLayer` above them holds the picture and glides it from
 * one page's place to the next, together with the ring around it.
 */

/** What draws the cube. */
export interface StageCube {
  /** Called once, with a square element to fill. */
  attach(host: HTMLElement): void;
  /** Called with true when the cube can't be seen, so nothing needs drawing. */
  rest?(resting: boolean): void;
  /** How much of the square's width the cube takes up when held the usual way, from 0 to 1. */
  share: number;
  /** Where the middle of that cube is in the square, from 0 to 1. Halfway if left out. */
  middle?: { x: number; y: number };
}

interface Place { x: number; y: number; size: number }
interface Slot { ring: ComponentChildren; place: () => Place }

export class Stages {
  /** Where the cube can go, by page. */
  readonly slots = signal<ReadonlyMap<string, Slot>>(new Map());
  private blend: { from: string; to: string; progress: number; aside: number | null } = { from: '', to: '', progress: 1, aside: null };
  /** Where the cube was, and how visible, when it was sent elsewhere before it arrived. */
  private caught: { place: Place; opacity: number } | null = null;
  /** Set by the layer. */
  paint: () => void = () => {};

  put(page: string, slot: Slot | null): void {
    const slots = new Map(this.slots.peek());
    if (slot) slots.set(page, slot);
    else slots.delete(page);
    this.slots.value = slots;
  }

  /**
   * Between one page's place and another's: 0 is all the way at `from`, 1 at `to`.
   * When `to` slides over from the right, `aside` is how much of the width `from` moves away; null when they fade.
   */
  show(from: string, to: string, progress: number, aside: number | null = null): void {
    if (from !== this.blend.from || to !== this.blend.to) {
      const { place, opacity } = this.now;
      this.caught = aside === null && this.blend.progress < 1 && place ? { place, opacity } : null;
    }
    this.blend = { from, to, progress, aside };
    this.paint();
  }

  /**
   * Where the cube is now, and how much of each page's ring to show. `shift` is how far it has moved along
   * with a sliding page, and `cut` how much is hidden from the right by the page above, both in widths of the screen.
   */
  get now(): { place: Place | null; opacity: number; rings: Map<string, number>; shift: number; cut: number } {
    const { from, to, progress, aside } = this.blend;
    const { caught } = this;
    const slots = this.slots.peek();
    const p = Math.min(1, Math.max(0, progress));
    const a = p < 1 ? caught?.place ?? slots.get(from)?.place() : undefined;
    const b = slots.get(to)?.place();
    const rings = new Map([[from, a ? 1 - p : 0], [to, b ? p : 0]]);
    if (a && b) {
      const place = { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, size: a.size + (b.size - a.size) * p };
      const start = caught?.opacity ?? 1;
      return { place, opacity: start + (1 - start) * p, rings, shift: 0, cut: 0 };
    }
    if (aside !== null) {
      // Only one page has a cube, so it belongs to that page and moves with it.
      if (a) return { place: a, opacity: p < 1 ? 1 : 0, rings: rings.set(from, 1), shift: -p * aside, cut: p };
      if (b) return { place: b, opacity: p > 0 ? 1 : 0, rings: rings.set(to, 1), shift: 1 - p, cut: 0 };
    }
    // It's gone before the text arrives, and back after the text has left.
    if (a) return { place: a, opacity: (caught?.opacity ?? 1) * Math.max(0, 1 - p * 2), rings, shift: 0, cut: 0 };
    if (b) return { place: b, opacity: Math.max(0, p * 2 - 1), rings, shift: 0, cut: 0 };
    return { place: null, opacity: 0, rings, shift: 0, cut: 0 };
  }
}

export const StagesContext = createContext<Stages>(new Stages());
/** The page something is on. The router sets it. */
export const PageContext = createContext('');

export interface CubeStageProps {
  /** Goes around the cube and behind it, for example a StepRing. The cube stays the same size with or without. */
  ring?: ComponentChildren;
  /** Goes just under the cube, for example a StepBar. It takes no room, so nothing below it moves. */
  bar?: ComponentChildren;
  /** Tapping the cube. */
  onPress?: () => void;
  /** What the cube is showing, said aloud. */
  label?: string;
}

/** The place for the cube on a page: as wide as the screen allows, in the top half. One per page. */
export function CubeStage({ ring, bar, onPress, label = 'Cube' }: CubeStageProps) {
  const stages = useContext(StagesContext);
  const page = useContext(PageContext);
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = root.current!;
    // Measured against its page, because the page itself may be sliding.
    const frame = element.closest<HTMLElement>('[data-page]') ?? document.body;
    stages.put(page, {
      ring,
      place() {
        const outer = frame.getBoundingClientRect();
        const { left, top, width } = element.getBoundingClientRect();
        const scale = outer.width / (frame.offsetWidth || 1) || 1;
        return { x: (left - outer.left) / scale + width / scale / 2, y: (top - outer.top) / scale + width / scale / 2, size: width / scale };
      },
    });
  }, [page, ring]);

  useLayoutEffect(() => {
    const element = root.current!;
    const frame = element.closest<HTMLElement>('[data-page]') ?? document.body;
    const paint = () => stages.paint();
    const observer = new ResizeObserver(paint);
    observer.observe(element);
    observer.observe(frame);
    // The room it leaves for the clock can change without either of them changing size.
    if (element.parentElement) observer.observe(element.parentElement);
    frame.addEventListener('scroll', paint, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      frame.removeEventListener('scroll', paint, { capture: true });
      stages.put(page, null);
    };
  }, [page]);

  return (
    <div ref={root} class="cube-stage">
      {onPress ? <button type="button" class="cube-stage-press" aria-label={label} onClick={onPress} />
        : <div class="cube-stage-press" role="img" aria-label={label} />}
      {bar && <div class="cube-stage-bar">{bar}</div>}
    </div>
  );
}

/** The cube is drawn this wide compared with its stage, leaving the ring just outside its corners. */
const CUBE_WIDTH = 0.91;

/** Holds the one cube, above every page. Put it in the app once. */
export function CubeLayer({ cube, class: name }: { cube: StageCube; class?: string }) {
  const stages = useContext(StagesContext);
  const root = useRef<HTMLDivElement>(null);
  const rig = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const rings = useRef(new Map<string, HTMLElement>());
  const slots = stages.slots.value;

  useEffect(() => { cube.attach(host.current!); }, [cube]);

  useLayoutEffect(() => {
    let resting: boolean | null = null;
    stages.paint = () => {
      const { place, opacity, rings: shown, shift, cut } = stages.now;
      const element = rig.current!;
      const rest = !place || opacity === 0;
      if (rest !== resting) {
        resting = rest;
        element.style.visibility = rest ? 'hidden' : '';
        cube.rest?.(rest);
      }
      if (!place || rest) return;
      const scale = place.size / (element.offsetWidth || 1);
      const layer = root.current!;
      layer.style.clipPath = cut ? `inset(0 ${cut * 100}% 0 0)` : '';
      const move = `translate(${place.x + shift * layer.offsetWidth}px, ${place.y}px) translate(-50%, -50%)`;
      element.style.transform = Math.abs(scale - 1) < 0.002 ? move : `${move} scale(${scale})`;
      element.style.opacity = String(opacity);
      for (const [page, ring] of rings.current) {
        const seen = shown.get(page) ?? 0;
        ring.style.opacity = String(seen);
        ring.style.visibility = seen ? '' : 'hidden';
      }
    };
    stages.paint();
  }, [slots, cube]);

  return (
    <div ref={root} class={classes('cube-layer', name)}>
      <div ref={rig} class="cube-rig">
        {[...slots].map(([page, { ring }]) => ring && (
          <div key={page} class="cube-ring" ref={(element: HTMLElement | null) => {
            if (element) rings.current.set(page, element);
            else rings.current.delete(page);
          }}>{ring}</div>
        ))}
        <div key="" ref={host} class="cube-host" style={{ '--zoom': CUBE_WIDTH / cube.share, '--x': cube.middle?.x ?? 0.5, '--y': cube.middle?.y ?? 0.5 }} aria-hidden="true" />
      </div>
    </div>
  );
}
