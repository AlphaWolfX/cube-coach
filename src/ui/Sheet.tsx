import './Sheet.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Speed, Spring, coast, reducedMotion, rubber } from './motion';

export interface SheetProps {
  open: boolean;
  /** Called once the sheet should be gone: swiped down, tapped outside, or Escape. */
  onClose: () => void;
  /** Said aloud when it opens. */
  label: string;
  children: ComponentChildren;
}

/**
 * Slides up from the bottom, only as tall as what's in it, so the cube stays in
 * view. It can be dragged, thrown and caught again at any point.
 */
export function Sheet({ open, onClose, label, children }: SheetProps) {
  const [shown, setShown] = useState(open);
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const spring = useRef<Spring>(null);
  const close = useRef(onClose);
  close.current = onClose;

  // Points below fully open.
  spring.current ??= new Spring(0, (y) => {
    if (!panel.current) return;
    const height = panel.current.offsetHeight || 1;
    // Past the top it stretches instead of leaving a gap at the bottom.
    panel.current.style.transform = reducedMotion() ? '' : `translateY(${Math.max(0, y)}px)`;
    panel.current.style.setProperty('--stretch', `${Math.max(0, -y)}px`);
    shade.current!.style.opacity = String(Math.min(1, Math.max(0, 1 - y / height)));
  });

  if (open && !shown) setShown(true);

  useLayoutEffect(() => {
    if (!shown || !dialog.current) return;
    const move = spring.current!;
    if (open) {
      if (!dialog.current.open) {
        dialog.current.showModal();
        // Opening shouldn't bring up the keyboard or outline the first button.
        panel.current!.focus({ preventScroll: true });
        move.set(panel.current!.offsetHeight);
      }
      move.to(0);
    } else {
      const velocity = move.velocity;
      move.to(panel.current!.offsetHeight + 20, { velocity, rested: () => { dialog.current?.close(); setShown(false); } });
    }
  }, [open, shown]);

  useEffect(() => () => spring.current!.stop(), []);

  // The keyboard covers the bottom of the page without resizing it.
  useEffect(() => {
    const view = window.visualViewport;
    if (!shown || !view) return;
    const fit = () => {
      const keyboard = Math.max(0, innerHeight - view.height - view.offsetTop);
      dialog.current?.style.setProperty('--keyboard', `${keyboard}px`);
      dialog.current?.toggleAttribute('data-keyboard', keyboard > 0);
    };
    fit();
    // iPhone also moves the page to show the field, and says so separately.
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => { view.removeEventListener('resize', fit); view.removeEventListener('scroll', fit); };
  }, [shown]);

  // Touch events rather than pointer events: the browser lets go of those as soon as it starts scrolling.
  useEffect(() => {
    const element = panel.current;
    if (!shown || !element) return;
    let from = 0;
    let fromX = 0;
    let base = 0;
    let dragging = false;
    let speed = new Speed();
    const move = spring.current!;
    const start = ({ clientX, clientY }: Touch | MouseEvent) => { fromX = clientX; from = clientY; dragging = false; speed = new Speed(); };
    const drag = ({ clientX, clientY: y }: Touch | MouseEvent, event: Event, scrolls: boolean) => {
      if (!dragging) {
        const by = y - from;
        // Sideways is for whatever the finger is on.
        if (Math.abs(clientX - fromX) > Math.max(6, Math.abs(by))) { from = NaN; return; }
        if (Math.abs(by) < 6 || (scrolls && (by < 0 || body.current!.scrollTop > 0))) return;
        dragging = true;
        from = y;
        base = move.value;
        move.stop();
      }
      event.preventDefault();
      const to = base + y - from;
      speed.add(to);
      move.set(to < 0 ? -rubber(-to) : to);
    };
    const end = () => {
      if (!dragging) return;
      dragging = false;
      const velocity = speed.now;
      if (coast(move.value, velocity) > element.offsetHeight * 0.4) { move.velocity = velocity; close.current(); } else move.to(0, { velocity });
    };
    const scrolls = (target: EventTarget | null) => body.current!.contains(target as Node)
      && body.current!.scrollHeight > body.current!.clientHeight + 1;
    let canScroll = false;
    const touchStart = (event: TouchEvent) => {
      canScroll = scrolls(event.target);
      if (event.touches.length === 1 && !(event.target as Element).closest('[role=slider]')) start(event.touches[0]);
      else from = NaN;
    };
    const touchMove = (event: TouchEvent) => { if (!Number.isNaN(from)) drag(event.touches[0], event, canScroll); };
    const mouseDown = (event: MouseEvent) => {
      if (!(event.target as Element).closest('.sheet-grabber')) return;
      start(event);
      const mouseMove = (e: MouseEvent) => { if (!Number.isNaN(from)) drag(e, e, false); };
      addEventListener('mousemove', mouseMove);
      addEventListener('mouseup', () => { removeEventListener('mousemove', mouseMove); end(); }, { once: true });
    };
    element.addEventListener('touchstart', touchStart, { passive: true });
    element.addEventListener('touchmove', touchMove, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    element.addEventListener('mousedown', mouseDown);
    return () => {
      element.removeEventListener('touchstart', touchStart);
      element.removeEventListener('touchmove', touchMove);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
      element.removeEventListener('mousedown', mouseDown);
    };
  }, [shown]);

  if (!shown) return null;
  return (
    <dialog ref={dialog} class="sheet" data-open={open} aria-label={label} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div ref={shade} class="sheet-shade" onClick={onClose} />
      <div ref={panel} class="sheet-panel" tabIndex={-1}>
        <button type="button" class="sheet-grabber" aria-label="Close" onClick={onClose} />
        <div ref={body} class="sheet-body">{children}</div>
      </div>
    </dialog>
  );
}
