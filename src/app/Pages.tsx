import './Pages.css';
import type { ComponentChildren } from 'preact';
import { useContext, useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { IconButton, PageContext, Speed, StagesContext, onFrame, reducedMotion } from '../ui';
import { useRouter } from './context';

/** How far a page moves aside for the one sliding over it. */
const ASIDE = 0.28;

/** Draws the open pages and moves them, taking the cube along. */
export function Pages() {
  const router = useRouter();
  const stages = useContext(StagesContext);
  const root = useRef<HTMLDivElement>(null);
  const stack = router.stack.value;
  const move = router.move.value;
  const top = stack[stack.length - 1];
  const shown = move && !stack.includes(move.from) ? [...stack, move.from] : stack;

  useLayoutEffect(() => {
    const pages = new Map([...root.current!.children].map((element) => [(element as HTMLElement).dataset.page!, element as HTMLElement]));
    const fade = move?.kind === 'swap' || reducedMotion();
    // The one on top while they move: the one arriving, or the one being closed.
    const over = move?.kind === 'back' ? move.from : move?.to;
    const under = move?.kind === 'back' ? move.to : move?.from;
    router.painted = (p) => {
      for (const [id, element] of pages) {
        const { style } = element;
        if (!move) {
          style.transform = style.opacity = style.zIndex = '';
          style.visibility = id === top.id ? '' : 'hidden';
          continue;
        }
        const isOver = id === over!.id;
        style.visibility = isOver || id === under!.id ? '' : 'hidden';
        style.zIndex = isOver ? '2' : '1';
        if (fade) style.opacity = String(isOver ? p : 1 - p);
        else style.transform = `translateX(${(isOver ? 1 - p : -p * ASIDE) * 100}%)`;
      }
      if (move) stages.show(under!.id, over!.id, p, fade ? null : ASIDE);
      else stages.show(top.id, top.id, 1);
    };
    router.painted(router.progress.value);
  }, [stack, move]);

  // So a screen reader starts at the new page.
  useEffect(() => {
    if (move || router.stack.peek().length + router.scrolled.size === 1) return;
    (root.current!.querySelector(`[data-page="${top.id}"]`) as HTMLElement).focus({ preventScroll: true });
  }, [top.id, move]);

  return (
    <>
      <div ref={root} class="pages">
        {shown.map((entry) => (
          <div key={entry.id} class="page-frame" data-page={entry.id} tabIndex={-1} inert={entry !== top}>
            <PageContext.Provider value={entry.id}><entry.route.page params={entry.params} /></PageContext.Provider>
          </div>
        ))}
      </div>
      {stack.length > 1 && !router.immersive.value && <BackEdge />}
    </>
  );
}

/** Swiping in from the left edge pulls the page away. */
function BackEdge() {
  const router = useRouter();
  const edge = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = edge.current!;
    let speed = new Speed();
    let started = false;
    const width = () => element.parentElement!.offsetWidth;
    // Stops the browser's own swipe, which would move the page a second time.
    const start = (event: TouchEvent) => event.preventDefault();
    const down = (event: PointerEvent) => {
      element.setPointerCapture(event.pointerId);
      speed = new Speed();
      started = false;
    };
    const drag = (event: PointerEvent) => {
      if (!element.hasPointerCapture(event.pointerId) || (!started && event.clientX < 12)) return;
      started = true;
      const left = 1 - event.clientX / width();
      speed.add(left);
      router.drag(left);
    };
    const up = () => {
      if (!started) return;
      started = false;
      if (router.progress.value + speed.now * 0.2 < 0.5) router.back(speed.now);
      else router.release(speed.now);
    };
    const cancel = () => { if (started) { started = false; router.release(0); } };
    element.addEventListener('touchstart', start, { passive: false });
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', drag);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', cancel);
  }, []);
  return <div ref={edge} class="back-edge" />;
}

export interface PageLayoutProps {
  children: ComponentChildren;
  /** Shows the back button, in the top left corner. */
  back?: boolean;
  /** In the top right corner. */
  corner?: ComponentChildren;
  /** For lists. Without it the page is exactly as tall as the screen and shares out the space. */
  scroll?: boolean;
  /** Stays at the bottom, within reach of a thumb: the one main button. */
  action?: ComponentChildren;
  /** Leaves room for the tabs. */
  tabs?: boolean;
}

/** The bones every page shares: margins, corners, and one action at the bottom. */
export function Page({ children, back, corner, scroll, action, tabs }: PageLayoutProps) {
  const router = useRouter();
  const id = useContext(PageContext);
  const root = useRef<HTMLDivElement>(null);
  const path = router.stack.peek().find((entry) => entry.id === id)?.path ?? '';

  useLayoutEffect(() => {
    const saved = router.scrolled.get(path);
    if (!scroll || !saved) return;
    // Long lists draw in parts, so it can take a few frames before there's enough to scroll.
    let tries = 20;
    const stop = onFrame(() => {
      root.current?.scrollTo(0, saved);
      if (!root.current || Math.abs(root.current.scrollTop - saved) < 2 || --tries === 0) stop();
    });
    return stop;
  }, []);

  return (
    <div class="page" data-tabs={tabs || undefined} data-scroll={scroll || undefined}>
      <div ref={root} class="page-body" onScroll={scroll ? (event) => router.scrolled.set(path, event.currentTarget.scrollTop) : undefined}>
        {children}
      </div>
      {action && <div class="page-action">{action}</div>}
      {back && <div class="page-back"><IconButton icon="back" label="Back" onPress={() => router.back()} /></div>}
      {corner && <div class="page-corner">{corner}</div>}
    </div>
  );
}
