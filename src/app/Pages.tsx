import './Pages.css';
import type { ComponentChildren } from 'preact';
import { useContext, useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { COLOUR } from '../cube/hold';
import { IconButton, PageContext, Speed, StagesContext, reducedMotion, toast } from '../ui';
import { useApp, useRouter } from './context';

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
  const shown = move ? [...new Set([...stack, move.from, ...move.leaving?.keys() ?? []])] : stack;

  useLayoutEffect(() => {
    const pages = new Map([...root.current!.children].map((element) => [(element as HTMLElement).dataset.page!, element as HTMLElement]));
    const fade = move?.kind === 'swap' || reducedMotion();
    // The one on top while they move: the one arriving, or the one being closed.
    const over = move?.kind === 'back' ? move.from : move?.to;
    const under = move?.kind === 'back' ? move.to : move?.from;
    /** How visible each page going away was. */
    const leaving = new Map([...move?.leaving ?? []].map(([entry, seen]) => [entry.id, seen]));
    router.painted = (p) => {
      for (const [id, element] of pages) {
        const { style } = element;
        if (!move) {
          style.transform = style.opacity = style.zIndex = '';
          style.visibility = id === top.id ? '' : 'hidden';
          continue;
        }
        const isOver = id === over!.id;
        style.visibility = isOver || id === under!.id || leaving.has(id) ? '' : 'hidden';
        style.zIndex = isOver ? '2' : '1';
        if (fade) style.opacity = String(isOver ? p : (leaving.get(id) ?? 1) * (1 - p));
        else style.transform = `translateX(${(isOver ? 1 - p : -p * ASIDE) * 100}%)`;
      }
      if (move) stages.show(under!.id, over!.id, p, fade ? null : ASIDE);
      else stages.show(top.id, top.id, 1);
    };
    router.painted(router.progress.value);
  }, [stack, move]);

  useEffect(() => { document.title = `${top.route.name} – Cube Coach`; }, [top]);

  // So a screen reader starts at the new page, also on the way back. Not when the app has only just opened.
  const begun = useRef<typeof top | null>(top);
  useEffect(() => {
    if (move || begun.current === top) return;
    begun.current = null;
    (root.current!.querySelector(`[data-page="${top.id}"]`) as HTMLElement).focus({ preventScroll: true });
  }, [top.id, move]);

  return (
    <>
      <div ref={root} class="pages">
        {shown.map((entry) => (
          <div key={entry.id} class="page-frame" data-page={entry.id} role="main" aria-label={entry.route.name} tabIndex={-1} inert={entry !== top}>
            <PageContext.Provider value={entry.id}><entry.route.page params={entry.params} /></PageContext.Provider>
          </div>
        ))}
      </div>
      {stack.length > 1 && !router.immersive.value && <BackEdge />}
    </>
  );
}

/** Swiping in from the left edge pulls the page away. It lies over the page, so it passes taps on to what's beside it. */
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
    const up = ({ clientY }: PointerEvent) => {
      if (!started) {
        const beside = document.elementFromPoint(element.getBoundingClientRect().right + 1, clientY);
        beside?.closest<HTMLElement>('button, a')?.click();
        return;
      }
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
  /** Small buttons beside the reset, top left, where the ring leaves room. */
  beside?: ComponentChildren;
  /** In the top right corner. */
  corner?: ComponentChildren;
  /** For lists. Without it the page is exactly as tall as the screen and shares out the space. */
  scroll?: boolean;
  /** Stays at the bottom, within reach of a thumb: the one main button. */
  action?: ComponentChildren;
  /** Leaves room for the tabs. */
  tabs?: boolean;
}

/** Wherever the cube is seen, it can be put straight again when it's shown another way than it's held. */
function Straighten() {
  const { link } = useApp();
  if (link.status.value !== 'on') return null;
  return (
    <IconButton icon="recentre" label="Reset how the cube is held" onPress={() => {
      const { up, front } = link.straighten();
      toast(`Reset: ${COLOUR[up]} up, ${COLOUR[front]} facing you`);
    }} />
  );
}

/** The bones every page shares: margins, corners, and one action at the bottom. */
export function Page({ children, back, beside, corner, scroll, action, tabs }: PageLayoutProps) {
  const router = useRouter();
  const id = useContext(PageContext);
  const root = useRef<HTMLDivElement>(null);
  const path = router.stack.peek().find((entry) => entry.id === id)?.path ?? '';
  const hasCube = useContext(StagesContext).slots.value.has(id);

  useLayoutEffect(() => {
    const saved = router.scrolled.get(path);
    if (!scroll || !saved) return;
    root.current!.scrollTo(0, saved);
  }, []);

  return (
    <div class="page" data-tabs={tabs || undefined} data-scroll={scroll || undefined}>
      <div class="page-back">
        {back && <IconButton icon="back" label="Back" onPress={() => router.back()} />}
        {hasCube && <Straighten />}
        {beside}
      </div>
      {corner && <div class="page-corner">{corner}</div>}
      <div ref={root} class="page-body" onScroll={scroll ? (event) => router.scrolled.set(path, event.currentTarget.scrollTop) : undefined}>
        {children}
      </div>
      {action && <div class="page-action">{action}</div>}
    </div>
  );
}
