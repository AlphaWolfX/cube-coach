import './List.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './Icon';
import { Speed, Spring, coast, reducedMotion, rubber } from './motion';
import { classes } from './reactive';

export interface RowProps {
  children: ComponentChildren;
  /** A drawing or picture in front, 24 to 56 wide. */
  before?: ComponentChildren;
  /** A quieter second line. */
  detail?: ComponentChildren;
  /** On the right: a number, or a control such as a Toggle. */
  after?: ComponentChildren;
  onPress?: () => void;
  /** Swiping left deletes it. Offer to undo it in a toast. If it rejects, the row comes back. */
  onDelete?: () => void | Promise<void>;
  /** Leads to another page. */
  chevron?: boolean;
  danger?: boolean;
  /** Said aloud instead of the text, also when deleting it. */
  label?: string;
}

const ACTION = 84;

/** While a row is open, touching anything else only closes it. */
function whenTouchedElsewhere(row: Element, close: () => void): AbortController {
  const open = new AbortController();
  const { signal } = open;
  const shut = () => { open.abort(); close(); };
  addEventListener('scroll', shut, { capture: true, signal });
  addEventListener('pointerdown', (event) => {
    if (row.contains(event.target as Node)) return;
    shut();
    const tap = new AbortController();
    const over = () => setTimeout(() => tap.abort());
    addEventListener('click', (click) => { click.preventDefault(); click.stopPropagation(); }, { capture: true, signal: tap.signal });
    addEventListener('pointerup', over, { signal: tap.signal });
    addEventListener('pointercancel', over, { signal: tap.signal });
  }, { capture: true, signal });
  return open;
}

/** One line of a List. */
export function Row({ children, before, detail, after, onPress, onDelete, chevron, danger, label }: RowProps) {
  const row = useRef<HTMLLIElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const spring = useRef<Spring>(null);
  const swipedAt = useRef(-1_000);
  const [leaving, setLeaving] = useState(false);
  const open = useRef<AbortController>(null);
  spring.current ??= new Spring(0, (x) => {
    if (!face.current) return;
    face.current.style.transform = x ? `translateX(${x}px)` : '';
    row.current!.style.setProperty('--open', `${Math.max(0, -x)}px`);
  });
  useEffect(() => () => { spring.current!.stop(); open.current?.abort(); }, []);

  const slide = (to: number, velocity?: number) => {
    open.current?.abort();
    open.current = to ? whenTouchedElsewhere(row.current!, () => slide(0)) : null;
    spring.current!.to(to, { velocity });
  };

  const remove = async () => {
    if (leaving) return;
    setLeaving(true);
    open.current?.abort();
    spring.current!.to(-row.current!.offsetWidth);
    if (!reducedMotion()) await new Promise((resolve) => { setTimeout(resolve, 300); });
    // From a keyboard, carry on at the row that takes its place.
    const next = row.current?.contains(document.activeElement) && (row.current.nextElementSibling ?? row.current.previousElementSibling);
    try {
      await onDelete!();
      if (next) next.querySelector('button')?.focus();
    } catch {
      setLeaving(false);
      slide(0);
    }
  };

  const press = (down: PointerEvent) => {
    const element = face.current!;
    const move = spring.current!;
    if (!onDelete || leaving || (down.pointerType === 'mouse' && down.button)) return;
    const speed = new Speed();
    const start = move.value;
    let dragging = false;
    const drag = (event: PointerEvent) => {
      const by = event.clientX - down.clientX;
      if (!dragging) {
        // There's nothing to the left of a closed row.
        if (start ? Math.abs(by) < 8 : by > -8) return;
        dragging = true;
        element.setPointerCapture(event.pointerId);
      }
      const x = start + by;
      speed.add(x);
      move.set(x > 0 ? rubber(x) : x);
    };
    const end = (event: PointerEvent) => {
      element.removeEventListener('pointermove', drag);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
      if (!dragging) {
        // A tap on an open row only closes it.
        if (move.value) { swipedAt.current = event.timeStamp; slide(0); }
        return;
      }
      swipedAt.current = event.timeStamp;
      const rest = coast(move.value, speed.now);
      if (rest < -element.offsetWidth * 0.6) void remove();
      else slide(rest < -ACTION / 2 ? -ACTION : 0, speed.now);
    };
    element.addEventListener('pointermove', drag);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
  };

  const content = (
    <>
      {before && <span class="row-before">{before}</span>}
      <span class="row-text"><span>{children}</span>{detail && <span class="small second">{detail}</span>}</span>
      {after && <span class="row-after">{after}</span>}
      {chevron && <span class="row-chevron"><Icon name="forward" size={18} /></span>}
    </>
  );
  const name = classes('row-face', danger && 'red');
  return (
    <li ref={row} class="row" data-leaving={leaving || undefined}>
      <div class="row-clip">
        <div ref={face} class="row-slide" onPointerDown={press}
          onClickCapture={(event) => { if (event.timeStamp - swipedAt.current < 100) event.stopPropagation(); }}>
          {onPress ? <button type="button" class={name} aria-label={label} onClick={onPress}>{content}</button>
            : <div class={name}>{content}</div>}
        </div>
        {onDelete && <button type="button" class="row-delete" aria-label={label && `Delete ${label}`} onClick={() => void remove()}
          onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) slide(-ACTION); }}
          onBlur={() => { if (!leaving) slide(0); }}>Delete</button>}
      </div>
    </li>
  );
}

/** Rows with thin lines between them and no box around them. */
export function List({ children, label }: { children: ComponentChildren; label?: string }) {
  return <ul class="list" aria-label={label}>{children}</ul>;
}

export interface LongListProps<T> {
  items: readonly T[];
  /** Give it a key, and one line of text at most. */
  row: (item: T) => ComponentChildren;
  label?: string;
}

/** How high a Row with one line of text is. */
const ROW = 56;
/** Rows drawn beyond each edge of the screen, and how many come and go at once. */
const [BEYOND, STEP] = [12, 8];

/** A list of thousands inside a page that scrolls. Only the rows near the screen exist. */
export function LongList<T>({ items, row, label }: LongListProps<T>) {
  const root = useRef<HTMLDivElement>(null);
  const [first, setFirst] = useState(0);
  const count = Math.ceil(innerHeight / ROW) + 2 * BEYOND + STEP;

  useLayoutEffect(() => {
    const look = () => {
      const passed = -root.current!.getBoundingClientRect().top / ROW - BEYOND;
      setFirst(Math.max(0, Math.floor(passed / STEP) * STEP));
    };
    look();
    addEventListener('scroll', look, { capture: true, passive: true });
    return () => removeEventListener('scroll', look, { capture: true });
  }, []);

  const start = Math.min(first, Math.max(0, items.length - count));
  const after = Math.max(0, items.length - start - count);
  return (
    <div ref={root} style={{ padding: `${start * ROW}px 0 ${after * ROW}px` }}>
      <List label={label}>{items.slice(start, start + count).map(row)}</List>
    </div>
  );
}
